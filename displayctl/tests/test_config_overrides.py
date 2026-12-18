"""Tests for config loading and the JSON overrides written by the kiosk."""

from __future__ import annotations

import json

import pytest

from displayctl import config as config_module
from displayctl.config import load_config, overrides_path_for


def test_defaults_match_saved_template() -> None:
    config = load_config(log=False)
    assert config.schedule_enabled is False
    assert config.schedule_on_at == "07:00"
    assert config.schedule_off_at == "23:00"
    assert config.manual_wake_s == 300


def test_overrides_win_over_toml(tmp_path) -> None:
    if config_module.tomllib is None:
        pytest.skip("tomllib requires Python 3.11+")
    config_path = tmp_path / "config.toml"
    config_path.write_text("[brightness]\nmin_pct = 10.0\n")
    overrides = overrides_path_for(config_path)
    overrides.write_text(
        json.dumps(
            {
                "brightness": {"min_pct": 25.0},
                "schedule": {"enabled": True, "on_at": "07:15", "off_at": "21:00"},
                "presence": {"provider": "mqtt"},
            }
        )
    )

    config = load_config(config_path, log=False)
    assert config.min_pct == 25.0
    assert config.schedule_enabled is True
    assert config.schedule_on_at == "07:15"
    assert config.schedule_off_at == "21:00"
    assert config.presence_provider == "mqtt"


def test_malformed_overrides_are_ignored(tmp_path) -> None:
    if config_module.tomllib is None:
        pytest.skip("tomllib requires Python 3.11+")
    config_path = tmp_path / "config.toml"
    config_path.write_text("[brightness]\nmin_pct = 10.0\n")
    overrides_path_for(config_path).write_text("{broken")
    config = load_config(config_path, log=False)
    assert config.min_pct == 10.0


def test_schedule_days_are_sanitised(tmp_path) -> None:
    overrides = overrides_path_for(tmp_path / "config.toml")
    overrides.write_text(json.dumps({"schedule": {"days": [0, 3, 9, "x", -1]}}))
    config = load_config(tmp_path / "config.toml", log=False)
    assert config.schedule_days == [0, 3]


def test_nested_toml_mqtt_section_is_read(tmp_path) -> None:
    if config_module.tomllib is None:
        pytest.skip("tomllib requires Python 3.11+")
    config_path = tmp_path / "config.toml"
    config_path.write_text(
        "[presence]\nprovider = \"mqtt\"\n"
        "[presence.mqtt]\nhost = \"ha.local\"\ntopic = \"køkken/bevægelse\"\n"
    )
    config = load_config(config_path, log=False)
    assert config.presence_provider == "mqtt"
    assert config.mqtt["host"] == "ha.local"
    assert config.mqtt["topic"] == "køkken/bevægelse"


def test_flat_mqtt_override_wins_over_toml(tmp_path) -> None:
    if config_module.tomllib is None:
        pytest.skip("tomllib requires Python 3.11+")
    config_path = tmp_path / "config.toml"
    config_path.write_text("[presence.mqtt]\nhost = \"toml.local\"\n")
    overrides_path_for(config_path).write_text(
        json.dumps({"presence.mqtt": {"host": "kiosk.local"}})
    )
    config = load_config(config_path, log=False)
    assert config.mqtt["host"] == "kiosk.local"
