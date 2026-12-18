"""Manual override detection and shared override state.

If the user changes brightness manually (via keys, the kiosk slider or
``displayctl set``), auto-brightness pauses for a configurable duration.
The state lives in a small JSON file so the CLI and the daemon agree on it:

    {"until": <unix-epoch>, "last_written_pct": <float|null>}

``displayctl auto`` clears the file; the running daemon notices the change on
its next loop and resumes automatic control.
"""

from __future__ import annotations

import json
import logging
import os
import time
from pathlib import Path

logger = logging.getLogger(__name__)


def default_state_path() -> Path:
    """Return the per-user override state path."""
    base = os.environ.get("XDG_STATE_HOME")
    if base:
        return Path(base) / "displayctl" / "override.json"
    return Path.home() / ".local" / "state" / "displayctl" / "override.json"


class OverrideDetector:
    """Detects when the user manually changes brightness."""

    def __init__(
        self,
        threshold_pct: float = 5.0,
        duration_minutes: int = 30,
        state_path: Path | None = None,
    ) -> None:
        self.threshold_pct = threshold_pct
        self.duration_s = duration_minutes * 60
        self.state_path = Path(state_path) if state_path else default_state_path()
        self._last_written_pct: float | None = None
        self._override_until: float = 0
        self._is_overridden = False
        self._mtime_ns: int | None = None
        self._load()

    # -- shared state -----------------------------------------------------
    def _load(self) -> None:
        """Reload the state file when another process changed it."""
        try:
            stat = self.state_path.stat()
        except OSError:
            if self._mtime_ns is not None:
                self._mtime_ns = None
                self._last_written_pct = None
                self._override_until = 0
                self._is_overridden = False
            return
        if self._mtime_ns == stat.st_mtime_ns:
            return
        self._mtime_ns = stat.st_mtime_ns
        try:
            data = json.loads(self.state_path.read_text())
        except (OSError, ValueError):
            logger.warning("Ignoring unreadable override state %s", self.state_path)
            return
        self._override_until = float(data.get("until") or 0)
        value = data.get("last_written_pct")
        self._last_written_pct = float(value) if value is not None else None
        self._is_overridden = self._override_until > time.time()

    def _save(self) -> None:
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "until": self._override_until,
                "last_written_pct": self._last_written_pct,
            }
            tmp = self.state_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(payload))
            tmp.replace(self.state_path)
            self._mtime_ns = self.state_path.stat().st_mtime_ns
        except OSError as e:
            logger.warning("Could not save override state %s: %s", self.state_path, e)

    # -- API --------------------------------------------------------------
    def set_written(self, percent: float) -> None:
        """Record the brightness value we wrote."""
        self._last_written_pct = percent
        self._save()

    def hold(self, percent: float, minutes: int | None = None) -> None:
        """Hold a manually chosen brightness for a while."""
        now = time.time()
        self._last_written_pct = percent
        self._override_until = now + (minutes * 60 if minutes else self.duration_s)
        self._is_overridden = True
        self._save()

    def check(self, current_pct: float, now: float | None = None) -> bool:
        """Check if user has manually changed brightness.

        Returns True if override is active (auto-brightness should pause).
        """
        if now is None:
            now = time.time()
        self._load()

        # Check if override expired
        if self._is_overridden and now >= self._override_until:
            self._is_overridden = False
            self._last_written_pct = None
            logger.info("Override expired, resuming auto-brightness")
            self._save()

        if self._is_overridden:
            return True

        if self._last_written_pct is None:
            return False

        diff = abs(current_pct - self._last_written_pct)
        if diff > self.threshold_pct:
            self._is_overridden = True
            self._override_until = now + self.duration_s
            logger.info(
                "Manual override detected (%.1f%% -> %.1f%%), pausing auto for %ds",
                self._last_written_pct,
                current_pct,
                self.duration_s,
            )
            self._save()

        return self._is_overridden

    def clear_override(self) -> None:
        """Clear override (user ran 'displayctl auto')."""
        self._is_overridden = False
        self._override_until = 0
        self._last_written_pct = None
        logger.info("Override cleared, auto-brightness active")
        self._save()

    @property
    def is_overridden(self) -> bool:
        self._load()
        self._is_overridden = self._override_until > time.time()
        return self._is_overridden

    @property
    def override_remaining_s(self) -> float:
        self._load()
        if self._override_until <= time.time():
            return 0
        return self._override_until - time.time()

    def get_remaining_s(self, now: float | None = None) -> float:
        """Get remaining override time at a specific point in time."""
        if now is None:
            now = time.time()
        self._load()
        if self._override_until <= now:
            return 0
        return self._override_until - now
