"""Status snapshot written by the daemon and read by the kiosk.

``displayctl status`` builds its own view from a fresh probe. That is useful
on a terminal but useless for a UI: the CLI cannot see the daemon's state
machine. The daemon therefore publishes one small JSON document that the
kiosk can read without D-Bus or polling a process.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from .requests import default_state_dir

logger = logging.getLogger(__name__)


def status_path() -> Path:
    return default_state_dir() / "status.json"


def write_status(payload: dict[str, Any], path: Path | None = None) -> None:
    target = Path(path) if path else status_path()
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_suffix(".tmp")
        temporary.write_text(json.dumps(payload, default=str), encoding="utf-8")
        temporary.replace(target)
    except OSError as error:
        logger.warning("Could not write status to %s: %s", target, error)


def read_status(path: Path | None = None) -> dict[str, Any] | None:
    target = Path(path) if path else status_path()
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None
