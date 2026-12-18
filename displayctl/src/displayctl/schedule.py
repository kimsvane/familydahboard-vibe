"""Schedule: when the display is allowed to be on.

The schedule is a simple daily window. ``days`` uses Python's weekday
numbering (0 = Monday .. 6 = Sunday). A window that ends before it starts
(e.g. 22:30 -> 06:30) crosses midnight and belongs to the day it started on,
so Friday 23:00 is still "Friday" even though the clock says 23.
"""

from __future__ import annotations

import datetime as dt
import logging

logger = logging.getLogger(__name__)


def parse_time(value: object) -> int | None:
    """Parse "HH:MM" into minutes since midnight, or None when invalid."""
    if not isinstance(value, str):
        return None
    parts = value.strip().split(":")
    if len(parts) != 2:
        return None
    try:
        hours = int(parts[0])
        minutes = int(parts[1])
    except ValueError:
        return None
    if not (0 <= hours <= 23 and 0 <= minutes <= 59):
        return None
    return hours * 60 + minutes


class Schedule:
    """Decides whether the display is inside its on-window."""

    def __init__(
        self,
        enabled: bool = False,
        on_at: str = "07:00",
        off_at: str = "23:00",
        days: list[int] | None = None,
    ) -> None:
        self.enabled = bool(enabled)
        self.on_at = on_at
        self.off_at = off_at
        self.days = [int(day) for day in (days if days is not None else range(7))]

    def is_on(self, now: dt.datetime | None = None) -> bool:
        """Return True when the display should be on.

        A disabled schedule always returns True. An invalid time is treated
        as "always on" so a typo can never leave the screen dark forever.
        """
        if not self.enabled:
            return True

        start = parse_time(self.on_at)
        end = parse_time(self.off_at)
        if start is None or end is None:
            logger.warning(
                "Invalid schedule window %r-%r, treating as always on",
                self.on_at,
                self.off_at,
            )
            return True
        if start == end:
            return True

        now = now or dt.datetime.now()
        minutes = now.hour * 60 + now.minute

        if start < end:
            inside = start <= minutes < end
            return inside and self._day_allowed(now)
        # Window crosses midnight: the evening part belongs to today, the
        # morning part belongs to the day the window started.
        if minutes >= start:
            return self._day_allowed(now)
        if minutes < end:
            return self._day_allowed(now - dt.timedelta(days=1))
        return False

    def _day_allowed(self, day: dt.datetime | dt.date) -> bool:
        if not self.days:
            return True
        return day.weekday() in self.days

    def describe(self) -> dict[str, object]:
        return {
            "enabled": self.enabled,
            "on_at": self.on_at,
            "off_at": self.off_at,
            "days": list(self.days),
        }
