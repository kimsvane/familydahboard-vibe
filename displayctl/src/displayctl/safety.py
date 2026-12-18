"""Safety: crash restore, watchdog, and signal handling."""

from __future__ import annotations

import logging
import signal
import time

logger = logging.getLogger(__name__)


class SafetyManager:
    """Ensures screen is never left blanked or at brightness 0 on crash."""

    def __init__(
        self,
        backlight_controller,
        screen_manager,
        max_blank_hours: float = 12,
    ) -> None:
        self._backlight = backlight_controller
        self._screen = screen_manager
        self._max_blank_seconds = max_blank_hours * 3600
        self._last_known_good_brightness: float | None = None
        self._blanked_at: float | None = None
        self._shutdown = False
        self._reload = False

    def set_known_good(self, percent: float) -> None:
        """Record a known-good brightness value."""
        self._last_known_good_brightness = percent

    def on_blank(self) -> None:
        """Called when screen is blanked."""
        self._blanked_at = time.time()

    def on_wake(self) -> None:
        """Called when screen is woken."""
        self._blanked_at = None

    def check_watchdog(self, present: bool | None) -> bool:
        """Check if blanked too long while presence detected.

        Returns True if watchdog triggered (should force wake).
        """
        if self._blanked_at is None:
            return False

        elapsed = time.time() - self._blanked_at
        if elapsed > self._max_blank_seconds and present is True:
            logger.warning(
                "Watchdog: blanked for %.0fs with presence, forcing wake", elapsed
            )
            return True
        return False

    def restore(self) -> None:
        """Restore screen to known-good state. Called on shutdown/crash."""
        logger.info("Restoring screen state")

        # Wake screen
        try:
            self._screen.wake()
        except Exception as e:
            logger.error("Failed to wake screen: %s", e)

        # Restore brightness
        if self._last_known_good_brightness is not None:
            try:
                self._backlight.set_brightness(self._last_known_good_brightness)
                logger.info(
                    "Restored brightness to %.1f%%", self._last_known_good_brightness
                )
            except Exception as e:
                logger.error("Failed to restore brightness: %s", e)

    def setup_signal_handlers(self) -> None:
        """Install signal handlers for clean shutdown and config reload."""
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, self._signal_handler)
        # SIGHUP means "reload the config", not "stop". The kiosk uses this
        # after writing overrides so a settings change takes effect at once
        # without blanking or restoring the screen.
        signal.signal(signal.SIGHUP, self._reload_handler)

    def _signal_handler(self, signum, frame) -> None:
        logger.info("Received signal %d, shutting down", signum)
        self._shutdown = True
        self.restore()

    def _reload_handler(self, signum, frame) -> None:
        logger.info("Received signal %d, reloading config", signum)
        self._reload = True

    def clear_reload(self) -> None:
        self._reload = False

    @property
    def reload_requested(self) -> bool:
        return self._reload

    @property
    def shutdown_requested(self) -> bool:
        return self._shutdown
