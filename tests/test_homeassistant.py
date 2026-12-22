"""Tests for Home Assistant-styring og forsidefaner."""

from __future__ import annotations

from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from app import homeassistant_client, main
from app.db import Database
from app.homeassistant_client import (
    HomeAssistantClient,
    HomeAssistantError,
    convert_temperature,
    is_temperature_entity,
    normalize_url,
    parse_items,
    switch_is_on,
    validate_items,
    SWITCH_DOMAINS,
)

STATES = [
    {
        "entity_id": "light.stue_lys",
        "state": "on",
        "attributes": {"friendly_name": "Stuelys"},
    },
    {
        "entity_id": "switch.koekken",
        "state": "off",
        "attributes": {"friendly_name": "Køkkenlys"},
    },
    {
        "entity_id": "input_boolean.gaest",
        "state": "on",
        "attributes": {"friendly_name": "Gæstetilstand"},
    },
    {
        "entity_id": "sensor.stue_temp",
        "state": "21.5",
        "attributes": {
            "friendly_name": "Stuetemperatur",
            "device_class": "temperature",
            "unit_of_measurement": "°C",
        },
    },
    {
        "entity_id": "sensor.ude_temp",
        "state": "53.6",
        "attributes": {"friendly_name": "Udetemperatur", "unit_of_measurement": "°F"},
    },
    {
        "entity_id": "sensor.luftfugtighed",
        "state": "45",
        "attributes": {"friendly_name": "Luftfugtighed", "unit_of_measurement": "%"},
    },
]


class _FakeAsyncClient:
    """Afbryder Home Assistant-kaldet, så testen ikke bruger netværk."""

    handler = None
    calls: list[tuple[str, str, dict | None, dict | None]] = []

    def __init__(self, timeout=None, follow_redirects=False):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def request(self, method, url, headers=None, json=None):
        self.calls.append((method, url, headers, json))
        status, payload = _FakeAsyncClient.handler(method, url, headers, json)
        request = httpx.Request(method, url)
        response = httpx.Response(status, json=payload, request=request)
        if status >= 400:
            raise httpx.HTTPStatusError("fejl", request=request, response=response)
        return response


@pytest.fixture
def ha_app(tmp_path, monkeypatch):
    database = Database(tmp_path / "dashboard.db")
    fake_httpx = SimpleNamespace(
        AsyncClient=_FakeAsyncClient,
        HTTPError=httpx.HTTPError,
        HTTPStatusError=httpx.HTTPStatusError,
        RequestError=httpx.RequestError,
    )
    monkeypatch.setattr(homeassistant_client, "httpx", fake_httpx)
    monkeypatch.setattr(main, "database", database)
    monkeypatch.setattr(main, "ha", HomeAssistantClient(database))
    _FakeAsyncClient.calls = []
    _FakeAsyncClient.handler = lambda method, url, headers, json: (200, STATES)
    with TestClient(main.app) as client:
        client.post("/api/auth/login", json={"password": "family"})
        headers = {"X-FD-CSRF": client.cookies.get("fd_csrf")}
        yield client, headers, database
    _FakeAsyncClient.handler = None


def _configure(client, headers, extra=None):
    payload = {
        "forside_tab": "switches",
        "homeassistant_url": "http://homeassistant.local:8123/",
        "homeassistant_token": "hemmeligt-token",
        "homeassistant_switches": '[{"entity_id":"light.stue_lys","name":"Stue"},{"entity_id":"switch.koekken","name":"Køkken"}]',
        "homeassistant_temperatures": '[{"entity_id":"sensor.stue_temp","name":"Stue"},{"entity_id":"sensor.ude_temp","name":"Ude"}]',
    }
    if extra:
        payload.update(extra)
    response = client.patch("/api/settings", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["settings"]


def test_normalize_url():
    assert normalize_url("http://homeassistant.local:8123/") == "http://homeassistant.local:8123"
    assert normalize_url("192.168.1.10:8123") == "http://192.168.1.10:8123"
    assert normalize_url("") == ""
    with pytest.raises(HomeAssistantError):
        normalize_url("ftp://example.com")
    with pytest.raises(HomeAssistantError):
        normalize_url("http://user:pass@example.com")


def test_parse_and_validate_items():
    items = parse_items('[{"entity_id":"LIGHT.Stue","name":" Stuelys "},{"entity_id":"light.stue"}]')
    assert items == [{"entity_id": "light.stue", "name": "Stuelys"}]
    assert validate_items('[{"entity_id":"light.stue"}]', "knap", SWITCH_DOMAINS)
    with pytest.raises(HomeAssistantError):
        validate_items('[{"entity_id":"sensor.stue"}]', "knap", SWITCH_DOMAINS)
    with pytest.raises(HomeAssistantError):
        validate_items('[{"entity_id":"light.stue;-drop"}]', "knap", SWITCH_DOMAINS)


def test_temperature_helpers():
    assert is_temperature_entity(STATES[3])
    assert is_temperature_entity(STATES[4])
    assert not is_temperature_entity(STATES[5])
    assert switch_is_on("on") is True
    assert switch_is_on("off") is False
    assert switch_is_on("unavailable") is None
    assert convert_temperature(21.5, "°C", "celsius") == (21.5, "°C")
    assert convert_temperature(53.6, "°F", "celsius") == (12.0, "°C")
    assert convert_temperature(20, "°C", "fahrenheit") == (68.0, "°F")


def test_settings_gemmer_forsidefane_og_skjuler_token(ha_app):
    client, headers, _ = ha_app
    settings = _configure(client, headers)
    assert settings["forside_tab"] == "switches"
    assert settings["homeassistant_url"] == "http://homeassistant.local:8123"
    assert settings["homeassistant_token"] == ""
    assert settings["homeassistant_configured"] is True
    assert '"light.stue_lys"' in settings["homeassistant_switches"]


def test_state_viser_valgte_knapper_og_temperaturer(ha_app):
    client, headers, _ = ha_app
    _configure(client, headers)
    result = client.get("/api/homeassistant/state", headers=headers).json()
    assert result["configured"] is True
    assert [(item["entity_id"], item["on"], item["name"]) for item in result["switches"]] == [
        ("light.stue_lys", True, "Stue"),
        ("switch.koekken", False, "Køkken"),
    ]
    assert [(item["entity_id"], item["value"], item["unit"]) for item in result["temperatures"]] == [
        ("sensor.stue_temp", 21.5, "°C"),
        ("sensor.ude_temp", 12.0, "°C"),
    ]
    assert _FakeAsyncClient.calls[-1][2]["Authorization"] == "Bearer hemmeligt-token"


def test_temperaturer_kan_vises_i_fahrenheit(ha_app):
    client, headers, _ = ha_app
    _configure(client, headers, {"temperature_unit": "fahrenheit"})
    result = client.get("/api/homeassistant/state", headers=headers).json()
    assert result["temperatures"][0]["value"] == 70.7
    assert result["temperatures"][0]["unit"] == "°F"


def test_discover_filtrerer_knapper_og_temperaturer(ha_app):
    client, headers, _ = ha_app
    _configure(client, headers)
    result = client.get("/api/homeassistant/discover", headers=headers)
    assert result.status_code == 200
    data = result.json()
    assert {item["entity_id"] for item in data["switches"]} == {
        "light.stue_lys",
        "switch.koekken",
        "input_boolean.gaest",
    }
    assert {item["entity_id"] for item in data["temperatures"]} == {
        "sensor.stue_temp",
        "sensor.ude_temp",
    }
    assert data["switches"][0]["name"] == "Gæstetilstand"  # sorteret efter navn


def test_toggle_sender_rigtig_service_og_opdaterer_tilstand(ha_app):
    client, headers, _ = ha_app
    _configure(client, headers)

    states = [
        dict(entity, state="off" if entity["entity_id"] == "light.stue_lys" else entity["state"])
        for entity in STATES
    ]

    def handler(method, url, headers, json):
        if method == "POST" and url.endswith("/api/services/homeassistant/turn_off"):
            return 200, {}
        return 200, states

    _FakeAsyncClient.handler = handler
    result = client.post(
        "/api/homeassistant/toggle",
        json={"entity_id": "light.stue_lys", "service": "turn_off"},
        headers=headers,
    )
    assert result.status_code == 200
    assert result.json()["on"] is False
    assert _FakeAsyncClient.calls[0][3] == {"entity_id": "light.stue_lys"}


def test_toggle_afviser_enhed_der_ikke_er_valgt(ha_app):
    client, headers, _ = ha_app
    _configure(client, headers)
    result = client.post(
        "/api/homeassistant/toggle",
        json={"entity_id": "light.bad", "service": "turn_on"},
        headers=headers,
    )
    assert result.status_code == 400
    assert "ikke valgt" in result.json()["detail"]


def test_fejl_fra_home_assistant_gives_laeselig_besked(ha_app):
    client, headers, _ = ha_app
    _configure(client, headers)
    _FakeAsyncClient.handler = lambda method, url, headers, json: (401, {"message": "Unauthorized"})
    svar = client.get("/api/homeassistant/discover", headers=headers)
    assert svar.status_code == 400
    assert "adgangstoken" in svar.json()["detail"]
    state = client.get("/api/homeassistant/state", headers=headers).json()
    assert "adgangstoken" in state["error"]


def test_homeassistant_endepunkter_kraever_login(tmp_path):
    database = Database(tmp_path / "dashboard.db")
    main.database = database
    main.ha = HomeAssistantClient(database)
    with TestClient(main.app) as client:
        assert client.get("/api/homeassistant/state").status_code == 401
        assert client.get("/api/homeassistant/discover").status_code == 401
        assert client.post(
            "/api/homeassistant/toggle", json={"entity_id": "light.stue"}
        ).status_code == 401
