"""Presence state machine: ACTIVE -> DIMMED -> BLANKED."""

from __future__ import annotations

import logging
import time
from enum import Enum

logger = logging.getLogger(__name__)


class DisplayState(Enum):
    ACTIVE = "active"
    DIMMED = "dimmed"
    BLANKED = "blanked"


class StateMachine:
    """Manages display state transitions based on presence.

    States:
    - ACTIVE: brightness follows ALS curve
    - DIMMED: brightness reduced by dim_factor
    - BLANKED: screen blanked

    Transitions:
    - ACTIVE -> DIMMED: after absent_dim_after_s without presence
    - DIMMED -> BLANKED: after absent_blank_after_s total without presence
    - Any -> ACTIVE: on presence detected (with present_confirm_s debounce)
    """

    def __init__(
        self,
        absent_dim_after_s: float = 120,
        absent_blank_after_s: float = 300,
        dim_factor: float = 0.25,
        present_confirm_s: float = 1.0,
        safe_mode: bool = False,
    ) -> None:
        self.absent_dim_after = absent_dim_after_s
        self.absent_blank_after = absent_blank_after_s
        self.dim_factor = dim_factor
        self.present_confirm_s = present_confirm_s
        self.safe_mode = safe_mode

        self.state = DisplayState.ACTIVE
        self._absent_since: float | None = None
        self._present_since: float | None = None
        self._last_present: bool | None = None

    def update(self, present: bool | None, now: float | None = None) -> DisplayState:
        """Update state machine with current presence reading.

        Returns the (possibly new) state.
        """
        if now is None:
            now = time.time()

        # Unknown presence: do nothing, keep current state
        if present is None:
            return self.state

        # Presence detected
        if present:
            # Track when presence was first detected (for debounce)
            if self._last_present is not True:
                self._present_since = now
            self._last_present = True
            self._absent_since = None

            # Go ACTIVE immediately from DIMMED (no debounce needed)
            if self.state == DisplayState.DIMMED:
                logger.info("Presence detected, going ACTIVE from DIMMED")
                self.state = DisplayState.ACTIVE
                self._present_since = None

            # Debounce: must be stable for present_confirm_s before waking from BLANKED
            elif self.state == DisplayState.BLANKED:
                if self._present_since is not None:
                    elapsed = now - self._present_since
                    if elapsed >= self.present_confirm_s:
                        logger.info(
                            "Presence confirmed (%.1fs), waking from BLANKED", elapsed
                        )
                        self.state = DisplayState.ACTIVE
                        self._present_since = None
        else:
            # Absence detected
            if self._last_present is not False:
                self._absent_since = now
            self._last_present = False
            self._present_since = None

            # Check transitions: ACTIVE -> DIMMED -> BLANKED
            if self._absent_since is not None:
                elapsed = now - self._absent_since

                if self.state == DisplayState.ACTIVE and elapsed >= self.absent_dim_after:
                    if self.safe_mode:
                        logger.info(
                            "Safe mode: would dim after %.0fs absence, staying ACTIVE",
                            elapsed,
                        )
                    else:
                        logger.info(
                            "Absence %.0fs >= %.0fs, dimming",
                            elapsed, self.absent_dim_after,
                        )
                        self.state = DisplayState.DIMMED

                if self.state == DisplayState.DIMMED and elapsed >= self.absent_blank_after:
                    if self.safe_mode:
                        logger.info(
                            "Safe mode: would blank after %.0fs absence, staying DIMMED",
                            elapsed,
                        )
                    else:
                        logger.info(
                            "Absence %.0fs >= %.0fs, blanking",
                            elapsed, self.absent_blank_after,
                        )
                        self.state = DisplayState.BLANKED

        return self.state

    def force_active(self) -> None:
        """Force state to ACTIVE (e.g. on user input)."""
        self.state = DisplayState.ACTIVE
        self._absent_since = None
        self._present_since = None

    def force_blanked(self) -> None:
        """Force state to BLANKED."""
        self.state = DisplayState.BLANKED

    def get_dim_factor(self) -> float:
        """Get current dim factor based on state."""
        if self.state == DisplayState.DIMMED:
            return self.dim_factor
        return 1.0

    def get_status(self) -> dict[str, str | float | None]:
        """Return current state info for status display."""
        now = time.time()
        return {
            "state": self.state.value,
            "absent_for_s": (now - self._absent_since) if self._absent_since else 0,
            "dim_factor": self.get_dim_factor(),
            "safe_mode": self.safe_mode,
        }
