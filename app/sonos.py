"""Lokal Sonos-styring via SoCo.

Sonos kører UPnP/SOAP direkte på LAN'et, så der er ingen Sonos-konto,
cloud-API eller token involveret. Alle netværkskald køres i en thread, så et
langsomt svar fra en højtaler aldrig blokerer FastAPI's event loop.
"""
from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.parse import urlparse

from .db import Database

logger = logging.getLogger("family-dashboard")

try:
    from soco import SoCo, discover
    from soco.data_structures import to_didl_string
except ImportError:  # pragma: no cover - kun hvis afhængigheden mangler
    SoCo = None  # type: ignore[assignment]
    discover = None  # type: ignore[assignment]
    to_didl_string = None  # type: ignore[assignment]


class SonosError(Exception):
    """Fejl, der kan vises direkte til brugeren i en toast."""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex[:10]


def clamp_int(value: Any, low: int = 0, high: int = 100) -> int:
    try:
        return max(low, min(high, int(value)))
    except (TypeError, ValueError) as exc:
        raise SonosError("Angiv et gyldigt tal") from exc


def normalize_speaker_host(value: str) -> str:
    """Giv SoCo en ren IPv4-adresse. SoCo accepterer ikke hostnavne."""
    raw = (value or "").strip()
    if "://" in raw:
        parsed = urlparse(raw)
        if parsed.scheme not in {"http", "https"}:
            raise ValueError("Brug http://, eller lad protokollen stå tom")
        if parsed.username or parsed.password:
            raise ValueError("Brugernavn og adgangskode må ikke stå i adressen")
        raw = parsed.hostname or ""
    raw = raw.strip().strip("[]").rstrip(".")
    if ":" in raw:
        host, _, port = raw.rpartition(":")
        if port.isdigit():
            if int(port) != 1400:
                raise ValueError("Sonos bruger port 1400 – angiv kun IP-adressen")
            raw = host.strip("[]")
    try:
        return str(ipaddress.IPv4Address(raw))
    except ipaddress.AddressValueError as exc:
        raise ValueError("Angiv en gyldig IPv4-adresse, fx 192.168.1.42") from exc


def friendly_error(exc: BaseException) -> str:
    """Oversæt netværksstøj til noget, der kan stå på skærmen."""
    if isinstance(exc, (ConnectionError, TimeoutError, OSError)):
        return "Kunne ikke kontakte højtaleren. Tjek IP-adressen, og at den er på samme netværk."
    text = " ".join(str(exc).split())
    return (text or exc.__class__.__name__)[:300]


class SonosController:
    """Samler højtalere, favoritter, grupper og scener i ét cachet overview."""

    def __init__(self, database: Database) -> None:
        self.database = database
        self._cache: dict[str, dict[str, Any]] = {}
        self._favorites: list[dict[str, Any]] = []

    # ---------------------------------------------------------------- settings

    def _setting(self, key: str, default: str = "") -> str:
        return str(self.database.get_setting(key, default) or default)

    def _set_setting(self, key: str, value: str) -> None:
        self.database.update_settings({key: value})

    def enabled(self) -> bool:
        return self._setting("sonos_enabled", "false").lower() == "true"

    def poll_interval(self) -> int:
        try:
            return max(2, min(60, int(self._setting("sonos_poll_seconds", "5"))))
        except (TypeError, ValueError):
            return 5

    def _json_list(self, key: str) -> list[dict[str, Any]]:
        try:
            parsed = json.loads(self._setting(key, "[]"))
        except (json.JSONDecodeError, TypeError):
            return []
        if not isinstance(parsed, list):
            return []
        return [item for item in parsed if isinstance(item, dict)]

    def _save_list(self, key: str, items: list[dict[str, Any]]) -> None:
        payload = json.dumps(items, separators=(",", ":"), ensure_ascii=False)
        self._set_setting(key, payload)

    # --------------------------------------------------------------- højtalere

    def speakers(self) -> list[dict[str, Any]]:
        return self._json_list("sonos_speakers")

    def quick_favorites(self) -> list[dict[str, Any]]:
        return self._json_list("sonos_favorites")

    def scenes(self) -> list[dict[str, Any]]:
        return self._json_list("sonos_scenes")

    def _find_speaker(self, speaker_id: str) -> Optional[dict[str, Any]]:
        return next(
            (s for s in self.speakers() if str(s.get("id")) == str(speaker_id)), None
        )

    def add_speaker(self, name: str, host: str) -> dict[str, Any]:
        clean_host = normalize_speaker_host(host)
        speakers = self.speakers()
        if any(s.get("host") == clean_host for s in speakers):
            raise SonosError("Der er allerede en højtaler med den IP-adresse")
        speaker = {
            "id": new_id(),
            "name": (name or "").strip()[:120] or f"Sonos {clean_host}",
            "host": clean_host,
            "uid": "",
        }
        self._save_list("sonos_speakers", speakers + [speaker])
        return speaker

    def update_speaker(
        self, speaker_id: str, name: Optional[str] = None, host: Optional[str] = None
    ) -> dict[str, Any]:
        speakers = self.speakers()
        speaker = self._find_speaker(speaker_id)
        if not speaker:
            raise SonosError("Højtaleren findes ikke")
        if host is not None:
            clean_host = normalize_speaker_host(host)
            if any(s.get("host") == clean_host and s.get("id") != speaker["id"] for s in speakers):
                raise SonosError("Der er allerede en højtaler med den IP-adresse")
            speaker["host"] = clean_host
        if name is not None:
            clean_name = name.strip()[:120]
            if clean_name:
                speaker["name"] = clean_name
        self._save_list("sonos_speakers", speakers)
        self._cache.pop(str(speaker["id"]), None)
        return speaker

    def delete_speaker(self, speaker_id: str) -> bool:
        speakers = self.speakers()
        remaining = [s for s in speakers if str(s.get("id")) != str(speaker_id)]
        if len(remaining) == len(speakers):
            raise SonosError("Højtaleren findes ikke")
        self._save_list("sonos_speakers", remaining)
        self._cache.pop(str(speaker_id), None)
        # Scener må ikke pege på en højtaler, der ikke længere findes.
        cleaned = []
        for scene in self.scenes():
            targets = [t for t in scene.get("targets", []) if str(t.get("speaker_id")) != str(speaker_id)]
            groups = []
            for group in scene.get("groups", []):
                members = [
                    m for m in group.get("member_ids", []) if str(m) != str(speaker_id)
                ]
                if str(group.get("coordinator_id")) == str(speaker_id):
                    if not members:
                        continue
                    group = dict(group, coordinator_id=members[0])
                    members = [m for m in members if str(m) != str(members[0])]
                groups.append(dict(group, member_ids=members))
            cleaned.append(dict(scene, targets=targets, groups=groups))
        self._save_list("sonos_scenes", cleaned)
        return True

    # ------------------------------------------------------------ aflæsning

    def _read_device(self, speaker: dict[str, Any], names: dict[str, str]) -> dict[str, Any]:
        device = SoCo(speaker["host"])
        transport = device.get_current_transport_info() or {}
        state = str(transport.get("current_transport_state") or "").upper()
        info = device.get_current_track_info() or {}
        group = device.group
        coordinator_ip = str(group.coordinator.ip_address)
        members = sorted({str(member.ip_address) for member in group.members})
        try:
            source = str(device.music_source or "")
        except Exception:
            source = ""
        try:
            volume = clamp_int(device.volume)
        except SonosError:
            volume = 0
        try:
            mute = bool(device.mute)
        except Exception:
            mute = False
        art = str(info.get("artwork_uri") or "")
        return {
            "online": True,
            "error": "",
            "state": state,
            "volume": volume,
            "mute": mute,
            "source": source,
            "track": {
                "title": str(info.get("title") or ""),
                "artist": str(info.get("artist") or ""),
                "album": str(info.get("album") or ""),
                "art": art if art.startswith("http") else "",
                "position": str(info.get("position") or ""),
                "duration": str(info.get("duration") or ""),
            },
            "coordinator": coordinator_ip,
            "coordinator_name": names.get(coordinator_ip) or coordinator_ip,
            "group_label": str(getattr(group, "label", "") or ""),
            "members": members,
        }

    def _safe_read(self, speaker: dict[str, Any], names: dict[str, str]) -> dict[str, Any]:
        offline = {
            "online": False,
            "state": "",
            "volume": 0,
            "mute": False,
            "source": "",
            "track": {},
            "coordinator": "",
            "coordinator_name": "",
            "group_label": "",
            "members": [],
        }
        if SoCo is None:
            return dict(offline, error="SoCo-biblioteket er ikke installeret")
        try:
            return self._read_device(speaker, names)
        except Exception as exc:
            return dict(offline, error=friendly_error(exc))

    def _read_favorites(self, host: str) -> list[dict[str, Any]]:
        device = SoCo(host)
        result = device.music_library.get_sonos_favorites(max_items=200) or []
        favorites = []
        for index, favorite in enumerate(result):
            title = str(getattr(favorite, "title", "") or f"Favorit {index + 1}")
            uri, meta, art = "", "", ""
            try:
                reference = favorite.reference
                uri = str(getattr(reference, "uri", "") or "")
                art = str(getattr(reference, "album_art_uri", "") or "")
                if to_didl_string is not None:
                    meta = to_didl_string(reference)
            except Exception:
                for getter in ("get_uri",):
                    try:
                        uri = str(getattr(favorite, getter)() or "")
                    except Exception:
                        pass
                if not uri:
                    uri = str(getattr(favorite, "uri", "") or "")
            if not uri:
                continue
            favorites.append(
                {
                    "id": uuid.uuid5(uuid.NAMESPACE_URL, uri).hex[:12],
                    "title": title[:120],
                    "uri": uri[:2000],
                    "meta": meta[:8000],
                    "art": art if art.startswith("http") else "",
                }
            )
        return favorites

    async def _refresh_favorites(self, speakers: list[dict[str, Any]]) -> None:
        if SoCo is None or not speakers:
            self._favorites = []
            return
        for speaker in speakers:
            state = self._cache.get(str(speaker.get("id")), {})
            if not state.get("online"):
                continue
            try:
                self._favorites = await asyncio.to_thread(
                    self._read_favorites, speaker["host"]
                )
                return
            except Exception as exc:
                logger.debug("Kunne ikke hente favoritter fra %s: %s", speaker["host"], exc)
        self._favorites = []

    async def poll(self) -> dict[str, Any]:
        """Opdater cache'en. Kaldes både af background-loop og manuelt."""
        speakers = self.speakers()
        if not self.enabled() or not speakers:
            self._cache = {}
            self._favorites = []
            self._set_setting("sonos_last_sync", utc_now())
            self._set_setting("sonos_last_error", "")
            return self.overview()
        names = {s["host"]: str(s.get("name") or s["host"]) for s in speakers}
        results = await asyncio.gather(
            *[asyncio.to_thread(self._safe_read, s, names) for s in speakers]
        )
        cache: dict[str, dict[str, Any]] = {}
        errors = []
        for speaker, result in zip(speakers, results):
            cache[str(speaker["id"])] = result
            if not result.get("online") and result.get("error"):
                errors.append(f"{speaker.get('name')}: {result['error']}")
        self._cache = cache
        self._set_setting("sonos_last_sync", utc_now())
        self._set_setting("sonos_last_error", " | ".join(errors[:3]))
        await self._refresh_favorites(speakers)
        return self.overview()

    async def run(self, stop_event: asyncio.Event) -> None:
        while not stop_event.is_set():
            try:
                await self.poll()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # integrationen må aldrig dræbe appen
                logger.warning("Sonos-poll fejlede: %s", exc)
                self._set_setting("sonos_last_error", friendly_error(exc))
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=self.poll_interval())
            except asyncio.TimeoutError:
                pass

    def overview(self) -> dict[str, Any]:
        quick_ids = {str(f.get("id")) for f in self.quick_favorites()}
        favorites = [
            dict(favorite, quick=str(favorite.get("id")) in quick_ids)
            for favorite in self._favorites
        ]
        speakers = []
        for speaker in self.speakers():
            state = self._cache.get(str(speaker["id"]), {})
            speakers.append(
                {
                    "id": str(speaker["id"]),
                    "name": str(speaker.get("name") or speaker["host"]),
                    "host": speaker["host"],
                    "uid": str(speaker.get("uid") or ""),
                    **state,
                }
            )
        return {
            "enabled": self.enabled(),
            "speakers": speakers,
            "favorites": favorites,
            "quick_favorites": self.quick_favorites(),
            "scenes": self.scenes(),
            "poll_seconds": self.poll_interval(),
            "last_sync": self._setting("sonos_last_sync"),
            "last_error": self._setting("sonos_last_error"),
            "last_discovery": self._setting("sonos_last_discovery"),
            "discovery_available": discover is not None,
        }

    # ------------------------------------------------------------- favoritter

    def add_quick_favorite(self, favorite_id: str) -> list[dict[str, Any]]:
        favorite = next(
            (f for f in self._favorites if str(f.get("id")) == str(favorite_id)), None
        )
        if not favorite:
            raise SonosError("Favoritten blev ikke fundet – prøv at opdatere siden")
        quick = self.quick_favorites()
        if not any(str(f.get("id")) == favorite["id"] for f in quick):
            quick.append(favorite)
            self._save_list("sonos_favorites", quick)
        return quick

    def remove_quick_favorite(self, favorite_id: str) -> list[dict[str, Any]]:
        quick = [
            f for f in self.quick_favorites() if str(f.get("id")) != str(favorite_id)
        ]
        self._save_list("sonos_favorites", quick)
        return quick

    # ------------------------------------------------------------------ scener

    def save_scene(
        self,
        name: str,
        targets: list[dict[str, Any]],
        groups: list[dict[str, Any]],
        favorite_id: str = "",
    ) -> dict[str, Any]:
        clean_targets = [
            {
                "speaker_id": str(t.get("speaker_id") or ""),
                "volume": clamp_int(t.get("volume", 0)),
                "mute": bool(t.get("mute", False)),
            }
            for t in targets
            if t.get("speaker_id")
        ][:40]
        clean_groups = [
            {
                "coordinator_id": str(g.get("coordinator_id") or ""),
                "member_ids": [str(m) for m in g.get("member_ids", [])][:40],
            }
            for g in groups
            if g.get("coordinator_id")
        ][:20]
        scene = {
            "id": new_id(),
            "name": (name or "").strip()[:120] or "Scene",
            "targets": clean_targets,
            "groups": clean_groups,
            "favorite_id": str(favorite_id or ""),
        }
        scenes = self.scenes() + [scene]
        self._save_list("sonos_scenes", scenes[-30:])
        return scene

    def delete_scene(self, scene_id: str) -> bool:
        scenes = self.scenes()
        remaining = [s for s in scenes if str(s.get("id")) != str(scene_id)]
        if len(remaining) == len(scenes):
            raise SonosError("Scenen findes ikke")
        self._save_list("sonos_scenes", remaining)
        return True

    async def apply_scene(self, scene_id: str) -> dict[str, Any]:
        scene = next((s for s in self.scenes() if str(s.get("id")) == str(scene_id)), None)
        if not scene:
            raise SonosError("Scenen findes ikke")
        if SoCo is None:
            raise SonosError("SoCo-biblioteket er ikke installeret")

        def work() -> None:
            speakers = {str(s["id"]): s for s in self.speakers()}
            devices = {sid: SoCo(s["host"]) for sid, s in speakers.items()}
            grouped: set[str] = set()
            for group in scene.get("groups", []):
                coordinator_id = str(group.get("coordinator_id") or "")
                if coordinator_id not in devices:
                    continue
                for member_id in group.get("member_ids", []):
                    if str(member_id) in devices and str(member_id) != coordinator_id:
                        devices[str(member_id)].join(devices[coordinator_id])
                        grouped.add(str(member_id))
                grouped.add(coordinator_id)
            for speaker_id, device in devices.items():
                if speaker_id not in grouped:
                    device.unjoin()
            for target in scene.get("targets", []):
                device = devices.get(str(target.get("speaker_id") or ""))
                if device:
                    device.volume = clamp_int(target.get("volume", 0))
                    device.mute = bool(target.get("mute", False))
            favorite_id = str(scene.get("favorite_id") or "")
            if favorite_id and speakers:
                favorite = next(
                    (
                        f
                        for f in self.quick_favorites() + self._favorites
                        if str(f.get("id")) == favorite_id
                    ),
                    None,
                )
                if favorite:
                    play_host = ""
                    for group in scene.get("groups", []):
                        coordinator_id = str(group.get("coordinator_id") or "")
                        if coordinator_id in speakers:
                            play_host = speakers[coordinator_id]["host"]
                            break
                    if not play_host:
                        play_host = next(iter(speakers.values()))["host"]
                    SoCo(play_host).play_uri(
                        favorite["uri"],
                        meta=favorite.get("meta", ""),
                        title=favorite.get("title", ""),
                    )

        try:
            await asyncio.to_thread(work)
        except Exception as exc:
            raise SonosError(friendly_error(exc)) from exc
        await self.poll()
        return {"ok": True, "message": f"Scenen “{scene['name']}” er aktiveret"}

    # -------------------------------------------------------------- kommandoer

    async def command(self, payload: dict[str, Any]) -> dict[str, Any]:
        action = str(payload.get("action") or "").strip()
        messages = {
            "play": "Afspiller",
            "pause": "Sat på pause",
            "stop": "Stoppet",
            "next": "Næste nummer",
            "previous": "Forrige nummer",
            "volume": "Lydstyrke ændret",
            "volume_relative": "Lydstyrke ændret",
            "group_volume": "Gruppelydstyrke ændret",
            "mute": "Lyd slået fra/ti",
            "line_in": "Line-in valgt",
            "join": "Højtaleren er samlet i gruppen",
            "unjoin": "Højtaleren har forladt gruppen",
            "party": "Party-lyd startet",
            "play_favorite": "Favoritten afspilles",
        }
        speakers = self.speakers()
        if action == "unjoin_all":
            if so_co_missing():
                raise SonosError("SoCo-biblioteket er ikke installeret")
            if not speakers:
                raise SonosError("Ingen højtalere er tilføjet")

            def split() -> None:
                for speaker in speakers:
                    try:
                        SoCo(speaker["host"]).unjoin()
                    except Exception as exc:
                        logger.debug("Kunne ikke adskille %s: %s", speaker["host"], exc)

            await asyncio.to_thread(split)
            await self.poll()
            return {"ok": True, "message": "Grupperne er opløst"}

        speaker = self._find_speaker(str(payload.get("speaker_id") or ""))
        if not speaker:
            raise SonosError("Højtaleren findes ikke")
        if SoCo is None:
            raise SonosError("SoCo-biblioteket er ikke installeret")
        favorite_id = str(payload.get("favorite_id") or "")
        target_id = str(payload.get("target_id") or "")

        def work() -> None:
            device = SoCo(speaker["host"])
            if action in {"play", "pause", "stop", "next", "previous", "unjoin", "party"}:
                getattr(device, action)()
            elif action == "volume":
                device.volume = clamp_int(payload.get("value"))
            elif action == "volume_relative":
                device.set_relative_volume(clamp_int(payload.get("value"), -100, 100))
            elif action == "group_volume":
                device.group.volume = clamp_int(payload.get("value"))
            elif action == "mute":
                device.mute = not bool(device.mute)
            elif action == "line_in":
                device.switch_to_line_in()
            elif action == "join":
                target = self._find_speaker(target_id)
                if not target:
                    raise SonosError("Vælg en højtaler at slutte sig til")
                device.join(SoCo(target["host"]))
            elif action == "play_favorite":
                favorite = next(
                    (
                        f
                        for f in self.quick_favorites() + self._favorites
                        if str(f.get("id")) == favorite_id
                    ),
                    None,
                )
                if not favorite:
                    raise SonosError("Vælg en favorit først")
                device.play_uri(
                    favorite["uri"],
                    meta=favorite.get("meta", ""),
                    title=favorite.get("title", ""),
                )
            else:
                raise SonosError("Ukendt kommando")

        try:
            await asyncio.to_thread(work)
        except SonosError:
            raise
        except Exception as exc:
            raise SonosError(friendly_error(exc)) from exc
        await self.poll()
        return {"ok": True, "message": messages.get(action, "Kommando udført")}

    # ------------------------------------------------------------------- test

    async def test(self, speaker_id: str) -> dict[str, Any]:
        speaker = self._find_speaker(speaker_id)
        if not speaker:
            raise SonosError("Højtaleren findes ikke")
        if SoCo is None:
            return {"ok": False, "message": "SoCo-biblioteket er ikke installeret"}

        def work() -> dict[str, Any]:
            device = SoCo(speaker["host"])
            name = device.player_name
            volume = clamp_int(device.volume)
            state = str(
                (device.get_current_transport_info() or {}).get("current_transport_state")
                or "UKENDT"
            )
            return {
                "ok": True,
                "message": f"{name} svarer · lydstyrke {volume} · {state}",
            }

        try:
            return await asyncio.to_thread(work)
        except Exception as exc:
            return {"ok": False, "message": friendly_error(exc)}

    # -------------------------------------------------------------- opdagelse

    async def discover(self) -> dict[str, Any]:
        if discover is None:
            raise SonosError(
                "Automatisk opdagelse er ikke tilgængelig. Tilføj højtalerens IP-adresse manuelt."
            )
        try:
            devices = await asyncio.to_thread(lambda: list(discover(timeout=5)))
        except Exception as exc:
            raise SonosError(friendly_error(exc)) from exc
        found = []
        for device in devices:
            try:
                host = str(device.ip_address)
                uid = str(device.uid or "")
                name = str(device.player_name or "")
            except Exception:
                continue  # bridges/boosts har ikke en player_name
            if host:
                found.append(
                    {"host": host, "uid": uid, "name": name or f"Sonos {host}"}
                )
        existing = self.speakers()
        known = {s.get("host") for s in existing}
        added = []
        for item in found:
            if item["host"] in known:
                continue
            added.append(
                {
                    "id": new_id(),
                    "name": item["name"],
                    "host": item["host"],
                    "uid": item["uid"],
                }
            )
        if added:
            self._save_list("sonos_speakers", existing + added)
        self._set_setting("sonos_last_discovery", utc_now())
        if added or existing:
            await self.poll()
        if not found:
            message = "Ingen Sonos-højtalere fundet. Tjek netværket, eller tilføj IP-adressen manuelt."
        elif added:
            message = f"Fandt {len(found)} højtalere – tilføjede {len(added)} nye."
        else:
            message = f"Fandt {len(found)} højtalere. Alle var allerede tilføjet."
        return {"found": found, "added": added, "message": message}


def so_co_missing() -> bool:
    """Lille hjælper, så tests kan slå opdagelse fra uden at importere soco."""
    return SoCo is None
