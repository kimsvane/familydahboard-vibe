"""Wake/blank requests from the kiosk.

The kiosk runs as the same user as the daemon, so a tiny JSON file is enough
to pass a command across without a socket, D-Bus service or root helper:

    {"wake": <unix epoch>, "blank": <unix epoch>}

Each call to :func:`write_request` moves the matching timestamp forward, and
the daemon compares the timestamps with the ones it has already handled.
"""

from __future__ import annotations

import json
import logging
import os
import time
from pathlib import Path

logger = logging.getLogger(__name__)

REQUEST_KINDS = ("wake", "blank")


def default_state_dir() -> Path:
    base = os.environ.get("XDG_STATE_HOME")
    if base:
        return Path(base) / "displayctl"
    return Path.home() / ".local" / "state" / "displayctl"


def requests_path() -> Path:
    return default_state_dir() / "requests.json"


def read_requests(path: Path | None = None) -> dict[str, float]:
    """Return the request timestamps, or zeros when the file is unreadable."""
    target = Path(path) if path else requests_path()
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {kind: 0.0 for kind in REQUEST_KINDS}
    if not isinstance(data, dict):
        return {kind: 0.0 for kind in REQUEST_KINDS}
    result: dict[str, float] = {}
    for kind in REQUEST_KINDS:
        try:
            result[kind] = float(data.get(kind) or 0)
        except (TypeError, ValueError):
            result[kind] = 0.0
    return result


def write_request(kind: str, path: Path | None = None) -> float:
    """Ask the daemon to wake or blank the screen. Returns the timestamp."""
    if kind not in REQUEST_KINDS:
        raise ValueError(f"unknown request kind: {kind}")
    target = Path(path) if path else requests_path()
    current = read_requests(target)
    # Strictly increasing, even for two calls inside the same clock tick.
    stamp = max(time.time(), current.get(kind, 0.0) + 0.001)
    current[kind] = stamp
    data = {key: current.get(key, 0.0) for key in REQUEST_KINDS}
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_suffix(".tmp")
        temporary.write_text(json.dumps(data), encoding="utf-8")
        temporary.replace(target)
    except OSError as error:
        logger.warning("Could not write request to %s: %s", target, error)
    return stamp
