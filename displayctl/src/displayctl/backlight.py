"""Backlight controller with KDE D-Bus, logind, and sysfs backends."""

from __future__ import annotations

import logging
import os
import subprocess
import time
from pathlib import Path

logger = logging.getLogger(__name__)

BACKLIGHT_PATH = Path("/sys/class/backlight/intel_backlight")


def _ensure_dbus_env() -> dict[str, str]:
    """Ensure DBUS_SESSION_BUS_ADDRESS is set for D-Bus calls."""
    env = os.environ.copy()
    if "DBUS_SESSION_BUS_ADDRESS" not in env:
        runtime_dir = f"/run/user/{os.getuid()}/bus"
        if os.path.exists(runtime_dir):
            env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={runtime_dir}"
    return env


class BacklightController:
    """Controls screen brightness using the best available method.

    Priority:
    1. KDE org.kde.ScreenBrightness D-Bus (works from session, no root)
    2. logind SetBrightness on system bus (works from session, no root)
    3. Direct sysfs write (needs root or udev rule)
    """

    def __init__(self) -> None:
        self.max_brightness: int = 0
        self.current_brightness: int = 0
        self._method: str | None = None
        self._kde_display: str | None = None
        self._session_id: str | None = None

    def probe(self) -> str | None:
        """Detect which backlight method works. Returns method name or None."""
        self._read_max_brightness()

        # Try KDE D-Bus first
        if self._try_kde_dbus():
            self._method = "kde-dbus"
            logger.info("Backlight method: KDE D-Bus (org.kde.ScreenBrightness)")
            return self._method

        # Try logind D-Bus
        if self._try_logind_dbus():
            self._method = "logind-dbus"
            logger.info("Backlight method: logind D-Bus (SetBrightness)")
            return self._method

        # Try direct sysfs write
        if self._try_sysfs_write():
            self._method = "sysfs"
            logger.info("Backlight method: direct sysfs write")
            return self._method

        logger.error("No working backlight method found")
        return None

    def _read_max_brightness(self) -> None:
        try:
            self.max_brightness = int(
                (BACKLIGHT_PATH / "max_brightness").read_text().strip()
            )
            self.current_brightness = int(
                (BACKLIGHT_PATH / "brightness").read_text().strip()
            )
        except (OSError, IOError, ValueError) as e:
            logger.error("Failed to read backlight info: %s", e)
            self.max_brightness = 0

    def _try_kde_dbus(self) -> bool:
        """Try KDE ScreenBrightness D-Bus interface."""
        try:
            result = subprocess.run(
                [
                    "dbus-send", "--session", "--print-reply",
                    "--dest=org.kde.ScreenBrightness",
                    "/org/kde/ScreenBrightness",
                    "org.freedesktop.DBus.Properties.GetAll",
                    "string:org.kde.ScreenBrightness",
                ],
                capture_output=True, text=True, timeout=5, env=_ensure_dbus_env(),
            )
            if result.returncode == 0 and "display0" in result.stdout:
                self._kde_display = "display0"
                return True
        except (subprocess.TimeoutExpired, FileNotFoundError):
            pass
        return False

    def _try_logind_dbus(self) -> bool:
        """Try logind SetBrightness on system bus."""
        try:
            # Find our session
            result = subprocess.run(
                ["loginctl", "list-sessions", "--no-legend"],
                capture_output=True, text=True, timeout=5,
            )
            if result.returncode != 0:
                return False

            session_id = None
            for line in result.stdout.strip().split("\n"):
                parts = line.split()
                if len(parts) >= 4 and parts[3] == "user":
                    session_id = parts[0]
                    break

            if not session_id:
                return False

            # Test SetBrightness
            result = subprocess.run(
                [
                    "gdbus", "call", "--system",
                    "--dest", "org.freedesktop.login1",
                    "--object-path", f"/org/freedesktop/login1/session/{session_id}",
                    "--method", "org.freedesktop.login1.Session.SetBrightness",
                    "backlight", "intel_backlight", "5000",
                ],
                capture_output=True, text=True, timeout=5,
            )
            if result.returncode == 0:
                self._session_id = session_id
                return True
        except (subprocess.TimeoutExpired, FileNotFoundError):
            pass
        return False

    def _try_sysfs_write(self) -> bool:
        """Try writing directly to sysfs."""
        try:
            # Test write by reading current value
            current = (BACKLIGHT_PATH / "brightness").read_text().strip()
            # Try writing the same value back
            (BACKLIGHT_PATH / "brightness").write_text(current)
            return True
        except (OSError, IOError, PermissionError):
            return False

    def set_brightness(self, percent: float) -> bool:
        """Set brightness as percentage of max (0-100)."""
        if self.max_brightness == 0:
            self._read_max_brightness()
            if self.max_brightness == 0:
                return False

        target = int(self.max_brightness * percent / 100.0)
        target = max(0, min(target, self.max_brightness))

        if self._method == "kde-dbus":
            return self._set_kde(target)
        elif self._method == "logind-dbus":
            return self._set_logind(target)
        elif self._method == "sysfs":
            return self._set_sysfs(target)
        else:
            return False

    def _read_sysfs_brightness(self) -> int | None:
        """Read the kernel's current backlight value (world-readable)."""
        try:
            value = int((BACKLIGHT_PATH / "brightness").read_text().strip())
            self.current_brightness = value
            return value
        except (OSError, IOError, ValueError):
            return None

    def _set_kde(self, value: int) -> bool:
        """Set brightness via KDE D-Bus.

        ``org.kde.ScreenBrightness.AdjustBrightnessRatio(delta, flags)`` takes
        ``delta`` as an *absolute fraction of the full brightness range*, not
        as a ratio relative to the current value: with the screen at 100 %,
        ``delta=0.5`` yields 100 %, and ``delta=-0.2`` subtracts 20 percentage
        points. Passing ``target/current`` here (the old behaviour) always
        pushed the screen to maximum.
        """
        if not self.max_brightness:
            return False
        current = self._read_sysfs_brightness()
        if current is None:
            return False

        current_pct = current / self.max_brightness
        target_pct = value / self.max_brightness
        delta = target_pct - current_pct
        if abs(delta) < 0.005:
            return True

        try:
            result = subprocess.run(
                [
                    "dbus-send", "--session", "--print-reply",
                    "--dest=org.kde.ScreenBrightness",
                    "/org/kde/ScreenBrightness",
                    "org.kde.ScreenBrightness.AdjustBrightnessRatio",
                    f"double:{delta:.6f}",
                    "uint32:0",
                ],
                capture_output=True, text=True, timeout=5, env=_ensure_dbus_env(),
            )
            if result.returncode != 0:
                logger.error(
                    "KDE brightness adjustment failed: %s",
                    result.stderr.strip() or result.stdout.strip(),
                )
                return False
        except (subprocess.TimeoutExpired, FileNotFoundError) as e:
            logger.error("KDE brightness adjustment failed: %s", e)
            return False

        # KWin/PowerDevil applies the change asynchronously; poll briefly.
        tolerance = max(2, int(self.max_brightness * 0.02))
        applied = None
        for _ in range(10):
            time.sleep(0.05)
            applied = self._read_sysfs_brightness()
            if applied is not None and abs(applied - value) <= tolerance:
                return True
        logger.warning(
            "Brightness readback %s differs from target %s", applied, value
        )
        return False

    def _set_logind(self, value: int) -> bool:
        """Set brightness via logind D-Bus."""
        try:
            result = subprocess.run(
                [
                    "gdbus", "call", "--system",
                    "--dest", "org.freedesktop.login1",
                    "--object-path", f"/org/freedesktop/login1/session/{self._session_id}",
                    "--method", "org.freedesktop.login1.Session.SetBrightness",
                    "backlight", "intel_backlight", str(value),
                ],
                capture_output=True, text=True, timeout=5,
            )
            if result.returncode == 0:
                self.current_brightness = value
                return True
        except (subprocess.TimeoutExpired, FileNotFoundError):
            pass
        return False

    def _set_sysfs(self, value: int) -> bool:
        """Set brightness via direct sysfs write."""
        try:
            (BACKLIGHT_PATH / "brightness").write_text(str(value))
            self.current_brightness = value
            return True
        except (OSError, IOError, PermissionError) as e:
            logger.error("Failed to write brightness: %s", e)
            return False

    def get_brightness_percent(self) -> float:
        """Get current brightness as percentage, re-read from the kernel.

        The KDE D-Bus ``Brightness`` property is read-only and expressed in a
        0-10000 range, while sysfs uses ``max_brightness``. Reading sysfs keeps
        the reported value in sync after KDE or a brightness key changed it.
        """
        self._read_sysfs_brightness()
        if self.max_brightness == 0:
            return 0.0
        return self.current_brightness * 100.0 / self.max_brightness

    @property
    def method(self) -> str | None:
        return self._method

    @property
    def max_brightness_value(self) -> int:
        return self.max_brightness
