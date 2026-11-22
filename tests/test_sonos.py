import asyncio
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app import main
from app.db import Database
from app.sonos import SonosController, SonosError, normalize_speaker_host


NAMES = {
    "192.168.1.10": "Stue",
    "192.168.1.11": "Køkken",
}


class FakeGroup:
    def __init__(self, coordinator, members=None):
        self.coordinator = coordinator
        self.members = set(members or [coordinator])
        self.label = "Alle"
        self.volume = 20

    def set_relative_volume(self, change):
        self.volume += change


class FakeReference:
    def __init__(self, uri, title):
        self.uri = uri
        self.title = title
        self.album_art_uri = "http://sonos.local/art.jpg"


class FakeFavorite:
    def __init__(self, uri, title):
        self.title = title
        self.uri = uri
        self.reference = FakeReference(uri, title)


class FakeMusicLibrary:
    def get_sonos_favorites(self, max_items=200):
        return [
            FakeFavorite("x-sonos-http:stue", "Radio 4"),
            FakeFavorite("x-sonos-http:koekken", "Nyheder"),
        ]


class FakeDevice:
    devices = {}

    def __init__(self, host):
        self.host = host
        self.ip_address = host
        self.player_name = NAMES.get(host, host)
        self.uid = "RINCON_" + host
        self.volume = 20
        self.mute = False
        self.calls = []
        self.group = FakeGroup(self)
        self.music_library = FakeMusicLibrary()
        FakeDevice.devices[host] = self

    @property
    def music_source(self):
        return "SONOS"

    def get_current_transport_info(self):
        return {"current_transport_state": "PLAYING"}

    def get_current_track_info(self):
        return {
            "title": "En sang",
            "artist": "Et band",
            "album": "Et album",
            "artwork_uri": "http://sonos.local/art.jpg",
            "position": "0:00:10",
            "duration": "0:03:20",
        }

    def play(self):
        self.calls.append("play")

    def pause(self):
        self.calls.append("pause")

    def stop(self):
        self.calls.append("stop")

    def next(self):
        self.calls.append("next")

    def previous(self):
        self.calls.append("previous")

    def set_relative_volume(self, change):
        self.volume += change
        self.calls.append(("relative", change))

    def switch_to_line_in(self, source=None):
        self.calls.append("line_in")

    def join(self, master):
        self.calls.append(("join", master.host))
        self.group = FakeGroup(master, [master, self])
        master.group.members.add(self)

    def unjoin(self):
        self.calls.append("unjoin")
        self.group = FakeGroup(self)

    def partymode(self):
        self.calls.append("party")

    def play_uri(self, uri, meta="", title="", **kwargs):
        self.calls.append(("play_uri", uri, meta, title))


@pytest.fixture
def controller(tmp_path):
    FakeDevice.devices = {}
    database = Database(tmp_path / "sonos.db")
    database.update_settings({"sonos_enabled": True, "sonos_speakers": "[]"})
    return SonosController(database)


def fake_so_co(host):
    return FakeDevice.devices.get(host) or FakeDevice(host)


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("192.168.1.42", "192.168.1.42"),
        (" 192.168.1.42 ", "192.168.1.42"),
        ("http://192.168.1.42", "192.168.1.42"),
        ("http://192.168.1.42:1400/", "192.168.1.42"),
    ],
)
def test_normalize_speaker_host_accepts_local_ip(value, expected):
    assert normalize_speaker_host(value) == expected


@pytest.mark.parametrize(
    "value",
    ["", "sonos.local", "ftp://192.168.1.42", "http://user:pass@192.168.1.42", "192.168.1.42:5001"],
)
def test_normalize_speaker_host_rejects_bad_input(value):
    with pytest.raises(ValueError):
        normalize_speaker_host(value)


def test_speaker_crud_cleans_up_scenes(controller):
    speaker = controller.add_speaker("Stue", "192.168.1.10")
    other = controller.add_speaker("Køkken", "192.168.1.11")
    scene = controller.save_scene(
        "Morgen",
        [
            {"speaker_id": speaker["id"], "volume": 30, "mute": False},
            {"speaker_id": other["id"], "volume": 25, "mute": True},
        ],
        [{"coordinator_id": speaker["id"], "member_ids": [other["id"]]}],
    )
    assert len(controller.scenes()) == 1

    controller.delete_speaker(speaker["id"])
    remaining = controller.scenes()[0]
    assert [t["speaker_id"] for t in remaining["targets"]] == [other["id"]]
    assert remaining["groups"][0]["coordinator_id"] == other["id"]
    assert remaining["groups"][0]["member_ids"] == []
    assert controller.overview()["speakers"][0]["id"] == other["id"]
    assert scene["name"] == "Morgen"

    with pytest.raises(SonosError):
        controller.delete_speaker("findes-ikke")


def test_poll_caches_state_and_favorites(controller):
    controller.add_speaker("Stue", "192.168.1.10")
    with patch("app.sonos.SoCo", side_effect=fake_so_co), patch(
        "app.sonos.to_didl_string", return_value="<DIDL-LITE/>"
    ):
        overview = asyncio.run(controller.poll())

    speaker = overview["speakers"][0]
    assert speaker["online"] is True
    assert speaker["state"] == "PLAYING"
    assert speaker["volume"] == 20
    assert speaker["track"]["title"] == "En sang"
    assert speaker["coordinator_name"] == "Stue"
    assert [fav["title"] for fav in overview["favorites"]] == ["Radio 4", "Nyheder"]
    assert overview["last_error"] == ""


def test_poll_reports_offline_speaker_without_crashing(controller):
    controller.add_speaker("Stue", "192.168.1.10")

    def broken(host):
        raise ConnectionError("timeout")

    with patch("app.sonos.SoCo", side_effect=broken):
        overview = asyncio.run(controller.poll())

    assert overview["speakers"][0]["online"] is False
    assert "Kunne ikke kontakte" in overview["last_error"]


def test_commands_and_quick_favorites(controller):
    controller.add_speaker("Stue", "192.168.1.10")
    with patch("app.sonos.SoCo", side_effect=fake_so_co), patch(
        "app.sonos.to_didl_string", return_value="<DIDL-LITE/>"
    ):
        asyncio.run(controller.poll())
        favorite = controller.overview()["favorites"][0]
        controller.add_quick_favorite(favorite["id"])
        result = asyncio.run(
            controller.command(
                {"speaker_id": controller.speakers()[0]["id"], "action": "play_favorite", "favorite_id": favorite["id"]}
            )
        )
        device = FakeDevice.devices["192.168.1.10"]
        assert result["ok"] is True
        assert device.calls[-1][0] == "play_uri"
        assert device.calls[-1][1] == favorite["uri"]

        asyncio.run(controller.command({"speaker_id": controller.speakers()[0]["id"], "action": "volume", "value": 55}))
        assert device.volume == 55

        asyncio.run(controller.command({"speaker_id": controller.speakers()[0]["id"], "action": "mute"}))
        assert device.mute is True

        controller.remove_quick_favorite(favorite["id"])
        assert controller.quick_favorites() == []


def test_group_volume_command_uses_known_speaker(controller):
    speaker = controller.add_speaker("Stue", "192.168.1.10")
    with patch("app.sonos.SoCo", side_effect=fake_so_co):
        result = asyncio.run(
            controller.command(
                {
                    "speaker_id": speaker["id"],
                    "action": "group_volume",
                    "value": 63,
                }
            )
        )
    assert result["ok"] is True
    assert FakeDevice.devices["192.168.1.10"].group.volume == 63


def test_apply_scene_restores_groups_and_volume(controller):
    stue = controller.add_speaker("Stue", "192.168.1.10")
    koekken = controller.add_speaker("Køkken", "192.168.1.11")
    scene = controller.save_scene(
        "Film",
        [
            {"speaker_id": stue["id"], "volume": 40, "mute": False},
            {"speaker_id": koekken["id"], "volume": 35, "mute": False},
        ],
        [{"coordinator_id": stue["id"], "member_ids": [koekken["id"]]}],
    )
    with patch("app.sonos.SoCo", side_effect=fake_so_co):
        result = asyncio.run(controller.apply_scene(scene["id"]))

    assert result["ok"] is True
    assert FakeDevice.devices["192.168.1.10"].volume == 40
    assert FakeDevice.devices["192.168.1.11"].volume == 35
    assert ("join", "192.168.1.10") in FakeDevice.devices["192.168.1.11"].calls


def test_discover_adds_only_new_speakers(controller):
    controller.add_speaker("Stue", "192.168.1.10")
    found = [
        FakeDevice("192.168.1.10"),
        FakeDevice("192.168.1.11"),
    ]

    def fake_discover(timeout=5):
        return found

    with patch("app.sonos.SoCo", side_effect=fake_so_co), patch(
        "app.sonos.discover", side_effect=fake_discover
    ), patch("app.sonos.to_didl_string", return_value="<DIDL-LITE/>"):
        result = asyncio.run(controller.discover())

    assert len(result["found"]) == 2
    assert len(result["added"]) == 1
    assert [s["host"] for s in controller.speakers()] == ["192.168.1.10", "192.168.1.11"]
    assert controller.overview()["last_discovery"]


def test_sonos_api_routes(tmp_path):
    old_database = main.database
    old_sonos = main.sonos
    database = Database(tmp_path / "sonos-api.db")
    sonos = SonosController(database)
    main.database = database
    main.sonos = sonos
    try:
        client = TestClient(main.app)
        assert client.post("/api/auth/login", json={"password": "family"}).status_code == 200
        csrf = client.cookies.get("fd_csrf")
        headers = {"X-FD-CSRF": csrf}

        created = client.post(
            "/api/sonos/speakers",
            json={"name": "Stue", "host": "192.168.1.10"},
            headers=headers,
        )
        assert created.status_code == 201
        speaker_id = created.json()["speaker"]["id"]

        assert client.get("/api/sonos").status_code == 200
        assert client.patch(
            f"/api/sonos/speakers/{speaker_id}",
            json={"name": "Stue 2"},
            headers=headers,
        ).json()["speaker"]["name"] == "Stue 2"

        with patch("app.sonos.SoCo", side_effect=fake_so_co):
            tested = client.post(f"/api/sonos/speakers/{speaker_id}/test", headers=headers)
            assert tested.status_code == 200
            assert tested.json()["ok"] is True

            command = client.post(
                "/api/sonos/command",
                json={"speaker_id": speaker_id, "action": "play"},
                headers=headers,
            )
        assert command.status_code == 200

        assert client.patch(
            "/api/settings",
            json={"sonos_enabled": True, "sonos_poll_seconds": 10},
            headers=headers,
        ).status_code == 200
        assert client.get("/api/settings").json()["settings"]["sonos_enabled"] in (True, "true")

        assert client.delete(
            f"/api/sonos/speakers/{speaker_id}", headers=headers
        ).json()["deleted"] is True
        assert client.get("/api/sonos").json()["speakers"] == []
    finally:
        main.database = old_database
        main.sonos = old_sonos
