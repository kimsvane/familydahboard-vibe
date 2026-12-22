"""Lokal styring af Home Assistant-enheder via REST-API'et.

Tokenet ligger kun i databasen på serveren og sendes som Authorization-header
til Home Assistant. Browseren får aldrig tokenet at se; den taler udelukkende
med dashboardets egne endepunkter, som returnerer færdige navne, tilstande og
temperaturer.
"""

from __future__ import annotations

import json
import logging
import re
import time
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

from .db import Database

logger = logging.getLogger("family-dashboard")

SWITCH_DOMAINS = frozenset({"light", "switch", "input_boolean", "fan"})
TEMPERATURE_UNITS = frozenset({"°c", "°f", "c", "f", "°k", "k", "degc", "degf"})
ON_STATES = frozenset({"on", "true", "open", "home", "playing", "armed_home"})
OFF_STATES = frozenset({"off", "false", "closed", "not_home", "paused", "idle", "standby"})
SERVICES = ("turn_on", "turn_off", "toggle")
ENTITY_ID_RE = re.compile(r"^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$")
STATE_CACHE_SECONDS = 3.0
REQUEST_TIMEOUT = 8.0
MAX_ITEMS = 24


class HomeAssistantError(Exception):
    """Fejl, der kan vises direkte for brugeren."""


def normalize_url(value: str) -> str:
    """Godkend og ryd op i Home Assistant-grundadressen."""
    raw = (value or "").strip()
    if not raw:
        return ""
    if "://" not in raw:
        raw = f"http://{raw}"
    try:
        parsed = urlparse(raw)
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
            raise ValueError
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError
        _ = parsed.port
    except ValueError as exc:
        raise HomeAssistantError(
            "Angiv en gyldig Home Assistant-adresse, fx http://homeassistant.local:8123"
        ) from exc
    return raw.rstrip("/")


def parse_items(raw: Any) -> list[dict[str, str]]:
    """Læs en JSON-liste af valgte enheder fra settings."""
    if isinstance(raw, list):
        parsed: Any = raw
    else:
        try:
            parsed = json.loads(str(raw or "[]"))
        except (json.JSONDecodeError, TypeError):
            return []
    if not isinstance(parsed, list):
        return []
    items: list[dict[str, str]] = []
    seen: set[str] = set()
    for entry in parsed:
        if not isinstance(entry, dict):
            continue
        entity_id = str(entry.get("entity_id") or "").strip().lower()
        name = str(entry.get("name") or "").strip()[:60]
        if not entity_id or entity_id in seen:
            continue
        seen.add(entity_id)
        items.append({"entity_id": entity_id, "name": name})
    return items[:MAX_ITEMS]


def validate_items(raw: Any, kind: str, allowed_domains: frozenset[str]) -> list[dict[str, str]]:
    """Valider enheder, der gemmes fra indstillingerne."""
    items = parse_items(raw)
    for item in items:
        domain = item["entity_id"].split(".", 1)[0]
        if not ENTITY_ID_RE.fullmatch(item["entity_id"]) or domain not in allowed_domains:
            raise HomeAssistantError(
                f"Ugyldig {kind}-enhed: {item['entity_id']}"
            )
    return items


def is_switch_entity(entity_id: str) -> bool:
    return "." in entity_id and entity_id.split(".", 1)[0] in SWITCH_DOMAINS


def is_temperature_entity(entity: dict[str, Any]) -> bool:
    entity_id = str(entity.get("entity_id") or "")
    if not entity_id.startswith("sensor."):
        return False
    attributes = entity.get("attributes") or {}
    if not isinstance(attributes, dict):
        return False
    if str(attributes.get("device_class") or "").lower() == "temperature":
        return True
    unit = str(attributes.get("unit_of_measurement") or "").strip().lower()
    return unit in TEMPERATURE_UNITS


def switch_is_on(state: Any) -> Optional[bool]:
    text = str(state or "").strip().lower()
    if text in ON_STATES:
        return True
    if text in OFF_STATES:
        return False
    return None


def convert_temperature(
    value: float, unit: str, target_unit: str = "celsius"
) -> tuple[float, str]:
    """Regn om mellem °C og °F efter dashboardets temperaturenhed."""
    normalized = str(unit or "").strip().lower()
    celsius = value
    if normalized in {"°f", "f", "degf"}:
        celsius = (value - 32) * 5 / 9
    elif normalized in {"°k", "k"}:
        celsius = value - 273.15
    if target_unit == "fahrenheit":
        return round(celsius * 9 / 5 + 32, 1), "°F"
    return round(celsius, 1), "°C"


def friendly_error(exc: BaseException, url: str = "") -> str:
    """Oversæt netværks- og HTTP-fejl til en kort, læselig tekst."""
    if isinstance(exc, HomeAssistantError):
        return str(exc)
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        if code in {401, 403}:
            return "Home Assistant afviste adgangstokenet. Tjek det lange adgangstoken i indstillingerne."
        return f"Home Assistant svarede med fejl {code}."
    if isinstance(exc, (httpx.RequestError, OSError, TimeoutError)):
        sted = f" på {url}" if url else ""
        return f"Kunne ikke kontakte Home Assistant{sted}. Tjek adressen og netværket."
    return "Kunne ikke hente data fra Home Assistant."


class HomeAssistantClient:
    """Læser og styrer de enheder, brugeren har valgt i indstillingerne."""

    def __init__(self, database: Database) -> None:
        self.database = database
        self._states_cache: Optional[tuple[float, list[dict[str, Any]]]] = None

    def invalidate_cache(self) -> None:
        self._states_cache = None

    def _setting(self, key: str, default: str = "") -> str:
        return str(self.database.get_setting(key, default) or default)

    def url(self) -> str:
        return self._setting("homeassistant_url")

    def configured(self) -> bool:
        return bool(self.url() and self._setting("homeassistant_token"))

    def switches(self) -> list[dict[str, str]]:
        return parse_items(self._setting("homeassistant_switches", "[]"))

    def temperatures(self) -> list[dict[str, str]]:
        return parse_items(self._setting("homeassistant_temperatures", "[]"))

    def _credentials(self) -> tuple[str, str]:
        url = self.url()
        token = self._setting("homeassistant_token")
        if not url or not token:
            raise HomeAssistantError(
                "Forbind først til Home Assistant under Indstillinger."
            )
        return url, token

    async def _request(
        self, method: str, path: str, payload: Optional[dict[str, Any]] = None
    ) -> Any:
        url, token = self._credentials()
        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT, follow_redirects=False) as client:
                response = await client.request(
                    method, f"{url}{path}", headers=headers, json=payload
                )
                response.raise_for_status()
                return response.json() if response.content else {}
        except (httpx.HTTPError, OSError, ValueError) as exc:
            logger.debug("Home Assistant %s %s fejlede: %s", method, path, exc)
            raise HomeAssistantError(friendly_error(exc, url)) from exc

    async def fetch_states(self) -> list[dict[str, Any]]:
        """Hent alle enhedstilstande, med et kort cache til at undgå spam."""
        now = time.monotonic()
        if self._states_cache and now - self._states_cache[0] < STATE_CACHE_SECONDS:
            return self._states_cache[1]
        data = await self._request("GET", "/api/states")
        if not isinstance(data, list):
            raise HomeAssistantError("Home Assistant returnerede ikke en liste af enheder.")
        states = [item for item in data if isinstance(item, dict)]
        self._states_cache = (now, states)
        return states

    @staticmethod
    def _friendly(entity: dict[str, Any]) -> str:
        attributes = entity.get("attributes") or {}
        if isinstance(attributes, dict):
            name = str(attributes.get("friendly_name") or "").strip()
            if name:
                return name[:60]
        return str(entity.get("entity_id") or "")

    async def discover(self) -> dict[str, list[dict[str, Any]]]:
        """Find kandider til knapper og temperaturer i Home Assistant."""
        states = await self.fetch_states()
        switches: list[dict[str, Any]] = []
        temperatures: list[dict[str, Any]] = []
        for entity in states:
            entity_id = str(entity.get("entity_id") or "")
            if is_switch_entity(entity_id):
                switches.append(
                    {
                        "entity_id": entity_id,
                        "name": self._friendly(entity),
                        "state": str(entity.get("state") or ""),
                        "domain": entity_id.split(".", 1)[0],
                    }
                )
            elif is_temperature_entity(entity):
                attributes = entity.get("attributes") or {}
                temperatures.append(
                    {
                        "entity_id": entity_id,
                        "name": self._friendly(entity),
                        "state": str(entity.get("state") or ""),
                        "unit": str(attributes.get("unit_of_measurement") or ""),
                    }
                )
        switches.sort(key=lambda item: (item["name"].lower(), item["entity_id"]))
        temperatures.sort(key=lambda item: (item["name"].lower(), item["entity_id"]))
        return {"switches": switches, "temperatures": temperatures}

    async def state(self) -> dict[str, Any]:
        """Byg tilstand for de valgte knapper og temperaturer til forsiden."""
        target_unit = (
            "fahrenheit"
            if str(self._setting("temperature_unit", "celsius")).lower() == "fahrenheit"
            else "celsius"
        )
        by_id = {str(item.get("entity_id")): item for item in await self.fetch_states()}
        switches: list[dict[str, Any]] = []
        for item in self.switches():
            entity_id = item["entity_id"]
            entity = by_id.get(entity_id, {})
            state_text = str(entity.get("state") or "")
            unavailable = state_text.lower() in {"unavailable", "unknown", ""}
            switches.append(
                {
                    "entity_id": entity_id,
                    "name": item["name"] or self._friendly(entity) or entity_id,
                    "state": state_text,
                    "on": switch_is_on(state_text),
                    "unavailable": unavailable,
                }
            )
        temperatures: list[dict[str, Any]] = []
        for item in self.temperatures():
            entity_id = item["entity_id"]
            entity = by_id.get(entity_id, {})
            attributes = entity.get("attributes") or {}
            state_text = str(entity.get("state") or "")
            unavailable = state_text.lower() in {"unavailable", "unknown", ""}
            value: Optional[float] = None
            unit = "°F" if target_unit == "fahrenheit" else "°C"
            if not unavailable:
                try:
                    raw_value = float(state_text)
                    raw_unit = str(
                        attributes.get("unit_of_measurement") if isinstance(attributes, dict) else ""
                    ) or ("°F" if target_unit == "fahrenheit" else "°C")
                    value, unit = convert_temperature(raw_value, raw_unit, target_unit)
                except (TypeError, ValueError):
                    unavailable = True
            temperatures.append(
                {
                    "entity_id": entity_id,
                    "name": item["name"] or self._friendly(entity) or entity_id,
                    "state": state_text,
                    "value": value,
                    "unit": unit,
                    "unavailable": unavailable,
                }
            )
        return {
            "configured": self.configured(),
            "switches": switches,
            "temperatures": temperatures,
        }

    async def call_service(self, entity_id: str, service: str) -> dict[str, Any]:
        """Tænd, sluk eller toggle én af de valgte knapper."""
        if service not in SERVICES:
            raise HomeAssistantError("Ukendt Home Assistant-service.")
        entity_id = str(entity_id or "").strip().lower()
        configured = {item["entity_id"] for item in self.switches()}
        if entity_id not in configured:
            raise HomeAssistantError("Enheden er ikke valgt under Indstillinger.")
        await self._request(
            "POST", f"/api/services/homeassistant/{service}", {"entity_id": entity_id}
        )
        self.invalidate_cache()
        current = await self.state()
        for item in current["switches"]:
            if item["entity_id"] == entity_id:
                return item
        return {"entity_id": entity_id, "state": "", "on": None, "unavailable": True}
