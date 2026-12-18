"""Configuration loading and defaults."""

from __future__ import annotations

import copy
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

try:
    import tomllib
except ImportError:
    tomllib = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

DEFAULT_CONFIG_PATH = Path("~/.config/displayctl/config.toml").expanduser()
# The kiosk writes this file when its display settings change. Keeping the
# overrides separate from config.toml means user comments in the TOML survive
# and the kiosk never has to generate TOML itself.
OVERRIDES_FILENAME = "overrides.json"


def overrides_path_for(config_path: Path | None = None) -> Path:
    """Return the JSON overrides file that belongs to a config file."""
    return (config_path or DEFAULT_CONFIG_PATH).with_name(OVERRIDES_FILENAME)

DEFAULTS: dict[str, Any] = {
    "general": {
        "log_level": "info",
        "safe_mode": False,
        # How long a manual "wake" (kiosk touch or "Tænd nu") keeps the
        # display on outside the schedule.
        "manual_wake_s": 300,
    },
    "als": {
        "interval_s": 1.0,
        "smoothing_alpha": 0.2,
        "device_name": "als",
    },
    "brightness": {
        "enabled": True,
        "min_pct": 5.0,
        "max_pct": 100.0,
        "step_threshold_pct": 3.0,
        "ramp_seconds": 1.5,
        "curve": [[0, 5], [20, 15], [150, 45], [400, 70], [1500, 100]],
        "override_minutes": 30,
    },
    "presence": {
        "provider": "none",
        "absent_dim_after_s": 120,
        "absent_blank_after_s": 300,
        "dim_factor": 0.25,
        "present_confirm_s": 1.0,
    },
    "presence.mqtt": {
        "host": "homeassistant.local",
        "port": 1883,
        "topic": "home/dashboard/presence",
        "payload_on": "ON",
        "payload_off": "OFF",
        "heartbeat_timeout_s": 60,
        "username": "",
        "password": "",
    },
    "presence.camera": {
        "device": "auto",
        "fps_present": 1.0,
        "fps_absent": 0.3,
        "detector": "opencv",
    },
    "screen": {
        "backend": "auto",
    },
    "schedule": {
        "enabled": False,
        "on_at": "07:00",
        "off_at": "23:00",
        # Python weekday numbers: 0 = Monday .. 6 = Sunday.
        "days": [0, 1, 2, 3, 4, 5, 6],
        # Whether real presence (motion) may wake the display outside the
        # schedule. Off by default: the point of a schedule is a dark screen.
        "allow_presence_wake": False,
    },
}


@dataclass
class Config:
    """Runtime configuration."""

    general: dict[str, Any] = field(default_factory=dict)
    als: dict[str, Any] = field(default_factory=dict)
    brightness: dict[str, Any] = field(default_factory=dict)
    presence: dict[str, Any] = field(default_factory=dict)
    mqtt: dict[str, Any] = field(default_factory=dict)
    camera: dict[str, Any] = field(default_factory=dict)
    screen: dict[str, Any] = field(default_factory=dict)
    schedule: dict[str, Any] = field(default_factory=dict)

    @property
    def safe_mode(self) -> bool:
        return bool(self.general.get("safe_mode", False))

    @property
    def manual_wake_s(self) -> float:
        return float(self.general.get("manual_wake_s", 300))

    @property
    def log_level(self) -> str:
        return str(self.general.get("log_level", "info"))

    @property
    def als_interval(self) -> float:
        return float(self.als.get("interval_s", 1.0))

    @property
    def als_smoothing_alpha(self) -> float:
        return float(self.als.get("smoothing_alpha", 0.2))

    @property
    def als_device_name(self) -> str:
        return str(self.als.get("device_name", "als"))

    @property
    def brightness_enabled(self) -> bool:
        return bool(self.brightness.get("enabled", True))

    @property
    def min_pct(self) -> float:
        return float(self.brightness.get("min_pct", 5.0))

    @property
    def max_pct(self) -> float:
        return float(self.brightness.get("max_pct", 100.0))

    @property
    def step_threshold_pct(self) -> float:
        return float(self.brightness.get("step_threshold_pct", 3.0))

    @property
    def ramp_seconds(self) -> float:
        return float(self.brightness.get("ramp_seconds", 1.5))

    @property
    def curve(self) -> list[list[float]]:
        raw = self.brightness.get("curve", [[0, 5], [20, 15], [150, 45], [400, 70], [1500, 100]])
        return [[float(x), float(y)] for x, y in raw]

    @property
    def override_minutes(self) -> int:
        return int(self.brightness.get("override_minutes", 30))

    @property
    def presence_provider(self) -> str:
        return str(self.presence.get("provider", "none"))

    @property
    def absent_dim_after_s(self) -> float:
        return float(self.presence.get("absent_dim_after_s", 120))

    @property
    def absent_blank_after_s(self) -> float:
        return float(self.presence.get("absent_blank_after_s", 300))

    @property
    def dim_factor(self) -> float:
        return float(self.presence.get("dim_factor", 0.25))

    @property
    def present_confirm_s(self) -> float:
        return float(self.presence.get("present_confirm_s", 1.0))

    @property
    def screen_backend(self) -> str:
        return str(self.screen.get("backend", "auto"))

    @property
    def schedule_enabled(self) -> bool:
        return bool(self.schedule.get("enabled", False))

    @property
    def schedule_on_at(self) -> str:
        return str(self.schedule.get("on_at", "07:00"))

    @property
    def schedule_off_at(self) -> str:
        return str(self.schedule.get("off_at", "23:00"))

    @property
    def schedule_days(self) -> list[int]:
        raw = self.schedule.get("days", [0, 1, 2, 3, 4, 5, 6])
        if not isinstance(raw, list):
            return [0, 1, 2, 3, 4, 5, 6]
        result: list[int] = []
        for day in raw:
            try:
                value = int(day)
            except (TypeError, ValueError):
                continue
            if 0 <= value <= 6:
                result.append(value)
        return result

    @property
    def schedule_allow_presence_wake(self) -> bool:
        return bool(self.schedule.get("allow_presence_wake", False))


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    """Recursively merge override into base."""
    result = copy.deepcopy(base)
    for key, value in override.items():
        if key in result and isinstance(result[key], dict) and isinstance(value, dict):
            result[key] = _deep_merge(result[key], value)
        else:
            result[key] = copy.deepcopy(value)
    return result


def load_config(
    path: Path | None = None,
    overrides_path: Path | None = None,
    *,
    log: bool = True,
) -> Config:
    """Load configuration from TOML, then merge JSON overrides on top.

    Precedence, lowest to highest: built-in defaults, config.toml, and the
    JSON overrides file written by the kiosk. A malformed overrides file is
    ignored so a bad write can never take the display controller down.
    """
    config_path = path or DEFAULT_CONFIG_PATH
    overrides = overrides_path or overrides_path_for(config_path)

    data: dict[str, Any] = copy.deepcopy(DEFAULTS)

    if config_path.exists():
        if tomllib is None:
            logger.warning("tomllib not available (Python < 3.11), using defaults only")
        else:
            try:
                with open(config_path, "rb") as f:
                    user_data = tomllib.load(f)
                # config.toml writes [presence.mqtt], which tomllib nests; the
                # kiosk writes the same settings as the flat key
                # "presence.mqtt". Normalise the TOML side so precedence is
                # defaults < config.toml < overrides.json in one place.
                presence = user_data.get("presence")
                if isinstance(presence, dict):
                    for section in ("mqtt", "camera"):
                        nested = presence.get(section)
                        if isinstance(nested, dict):
                            user_data.setdefault(f"presence.{section}", nested)
                data = _deep_merge(data, user_data)
                if log:
                    logger.info("Loaded config from %s", config_path)
            except Exception as e:
                logger.error("Failed to load config from %s: %s", config_path, e)
    elif log:
        logger.info("No config file at %s, using defaults", config_path)

    if overrides.exists():
        try:
            with open(overrides, encoding="utf-8") as f:
                override_data = json.load(f)
            if isinstance(override_data, dict):
                data = _deep_merge(data, override_data)
                if log:
                    logger.info("Loaded overrides from %s", overrides)
            else:
                logger.warning("Ignoring %s: expected a JSON object", overrides)
        except Exception as e:
            logger.error("Failed to load overrides from %s: %s", overrides, e)

    presence_data = data.get("presence", {})
    return Config(
        general=data.get("general", {}),
        als=data.get("als", {}),
        brightness=data.get("brightness", {}),
        presence=presence_data,
        # The kiosk writes "presence.mqtt" as one flat JSON key, while a
        # hand-written config.toml uses [presence.mqtt], which tomllib nests
        # under "presence". Accept both.
        mqtt=data.get("presence.mqtt") or presence_data.get("mqtt", {}),
        camera=data.get("presence.camera") or presence_data.get("camera", {}),
        screen=data.get("screen", {}),
        schedule=data.get("schedule", {}),
    )


def save_default_config(path: Path | None = None) -> Path:
    """Write a default config file to disk."""
    config_path = path or DEFAULT_CONFIG_PATH
    config_path.parent.mkdir(parents=True, exist_ok=True)

    lines = [
        "# displayctl configuration",
        "# Auto-generated with defaults. Tune to your environment.",
        "",
        "[general]",
        'log_level = "info"  # debug | info | warning | error',
        "safe_mode = false  # true = disable blanking/dimming (ALS only)",
        "",
        "[als]",
        "interval_s = 1.0",
        "smoothing_alpha = 0.2  # EMA alpha, 0-1 (higher = more responsive)",
        '# device_name = "als"  # matched against /sys/bus/iio/devices/*/name',
        "",
        "[brightness]",
        "enabled = true",
        "min_pct = 5.0",
        "max_pct = 100.0",
        "step_threshold_pct = 3.0  # minimum change before applying",
        "ramp_seconds = 1.5  # time to interpolate brightness changes",
        "# Piecewise-linear curve: (lux, percent) points. Tune with calibrate command.",
        "curve = [[0, 5], [20, 15], [150, 45], [400, 70], [1500, 100]]",
        "override_minutes = 30  # pause auto-brightness after manual change",
        "",
        "[presence]",
        'provider = "none"  # none | mqtt | camera | mock',
        "absent_dim_after_s = 120",
        "absent_blank_after_s = 300",
        "dim_factor = 0.25",
        "present_confirm_s = 1.0",
        "",
        "[presence.mqtt]",
        'host = "homeassistant.local"',
        "port = 1883",
        'topic = "home/dashboard/presence"',
        'payload_on = "ON"',
        'payload_off = "OFF"',
        "heartbeat_timeout_s = 60",
        'username = ""  # or use DISPLAYCTL_MQTT_USERNAME env var',
        'password = ""  # or use DISPLAYCTL_MQTT_PASSWORD env var',
        "",
        "[presence.camera]",
        'device = "auto"',
        "fps_present = 1.0",
        "fps_absent = 0.3",
        'detector = "opencv"  # opencv | mediapipe',
        "",
        "[screen]",
        'backend = "auto"  # auto | kde | gnome | x11 | backlight0',
        "",
        "[schedule]",
        "enabled = false  # true = the screen follows the window below",
        'on_at = "07:00"',
        'off_at = "23:00"',
        "# Python weekdays: 0 = Monday .. 6 = Sunday.",
        "days = [0, 1, 2, 3, 4, 5, 6]",
        "allow_presence_wake = false  # motion may wake outside the window",
        "",
    ]

    config_path.write_text("\n".join(lines) + "\n")
    return config_path
