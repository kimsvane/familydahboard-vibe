"""Screen blanking/wake backends for KDE, GNOME, X11, and fallback."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess

logger = logging.getLogger(__name__)


def _ensure_dbus_env() -> dict[str, str]:
    """Ensure DBUS_SESSION_BUS_ADDRESS is set for D-Bus calls."""
    env = os.environ.copy()
    if "DBUS_SESSION_BUS_ADDRESS" not in env:
        # Try to find the session bus from the runtime directory
        runtime_dir = f"/run/user/{os.getuid()}/bus"
        if os.path.exists(runtime_dir):
            env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={runtime_dir}"
    return env


def _wayland_env() -> dict[str, str]:
    """Return an environment that can reach the running Wayland compositor.

    A systemd user service does not inherit ``WAYLAND_DISPLAY`` from the
    graphical session. The socket is world-owned by the same user inside
    ``XDG_RUNTIME_DIR``, so discover it there.
    """
    env = _ensure_dbus_env()
    runtime_dir = env.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
    env["XDG_RUNTIME_DIR"] = runtime_dir
    if not env.get("WAYLAND_DISPLAY"):
        try:
            names = sorted(os.listdir(runtime_dir))
        except OSError:
            names = []
        for name in names:
            if name.startswith("wayland-") and not name.endswith(".lock"):
                env["WAYLAND_DISPLAY"] = name
                break
    return env


class ScreenBackend:
    """Base class for screen blanking backends."""

    name: str = "base"

    def available(self) -> bool:
        raise NotImplementedError

    def blank(self) -> bool:
        raise NotImplementedError

    def wake(self) -> bool:
        raise NotImplementedError


class KDEScreenBackend(ScreenBackend):
    """KDE Plasma Wayland screen blanking via ``kscreen-doctor``.

    ``org.freedesktop.ScreenSaver.SetActive(true)`` is *not* a blank call: in
    KDE it starts the screen saver, which hands over to kscreenlocker and
    locks the session. Waking with it therefore locked the kiosk. Plasma's
    KScreen backend exposes real DPMS without locking through
    ``kscreen-doctor --dpms off|on``, so that is what this backend uses.
    """

    name = "kde"

    def __init__(self) -> None:
        self._kscreen = shutil.which("kscreen-doctor")

    def available(self) -> bool:
        if not self._kscreen:
            return False
        env = _wayland_env()
        if not env.get("WAYLAND_DISPLAY"):
            # X11 sessions have no Wayland socket; let X11ScreenBackend handle them.
            return False
        return self._run("--info") is not None

    def _run(self, *args: str) -> str | None:
        try:
            result = subprocess.run(
                [self._kscreen, *args],
                capture_output=True, text=True, timeout=8, env=_wayland_env(),
            )
        except (subprocess.TimeoutExpired, FileNotFoundError, TypeError):
            return None
        output = (result.stdout + result.stderr).strip()
        if result.returncode != 0:
            logger.error("kscreen-doctor %s failed: %s", " ".join(args), output)
            return None
        if "Unable to parse" in output or "not supported" in output:
            logger.error("kscreen-doctor %s rejected: %s", " ".join(args), output)
            return None
        return output

    def _set_dpms(self, mode: str) -> bool:
        return self._run("--dpms", mode) is not None

    def blank(self) -> bool:
        return self._set_dpms("off")

    def wake(self) -> bool:
        # Reset the idle timer first so PowerDevil does not immediately blank
        # the screen again, then force the output back on. Neither call locks.
        subprocess.run(
            [
                "dbus-send", "--session",
                "--dest=org.freedesktop.ScreenSaver",
                "/org/freedesktop/ScreenSaver",
                "org.freedesktop.ScreenSaver.SimulateUserActivity",
            ],
            capture_output=True, text=True, timeout=5, env=_ensure_dbus_env(),
        )
        return self._set_dpms("on")


class GNOMEScreenBackend(ScreenBackend):
    """GNOME screen blanking via Mutter DisplayConfig D-Bus."""

    name = "gnome"

    def available(self) -> bool:
        desktop = os.environ.get("XDG_CURRENT_DESKTOP", "").lower()
        if "gnome" not in desktop:
            return False
        try:
            result = subprocess.run(
                [
                    "dbus-send", "--session", "--print-reply",
                    "--dest=org.gnome.Mutter.DisplayConfig",
                    "/org/gnome/Mutter/DisplayConfig",
                    "org.freedesktop.DBus.Properties.Get",
                    "string:org.gnome.Mutter.DisplayConfig",
                    "string:PowerSaveMode",
                ],
                capture_output=True, text=True, timeout=5, env=_ensure_dbus_env(),
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, FileNotFoundError):
            return False

    def blank(self) -> bool:
        try:
            result = subprocess.run(
                [
                    "dbus-send", "--session", "--print-reply",
                    "--dest=org.gnome.Mutter.DisplayConfig",
                    "/org/gnome/Mutter/DisplayConfig",
                    "org.freedesktop.DBus.Properties.Set",
                    "string:org.gnome.Mutter.DisplayConfig",
                    "string:PowerSaveMode",
                    "variant:int32:1",
                ],
                capture_output=True, text=True, timeout=5, env=_ensure_dbus_env(),
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, FileNotFoundError):
            return False

    def wake(self) -> bool:
        try:
            result = subprocess.run(
                [
                    "dbus-send", "--session", "--print-reply",
                    "--dest=org.gnome.Mutter.DisplayConfig",
                    "/org/gnome/Mutter/DisplayConfig",
                    "org.freedesktop.DBus.Properties.Set",
                    "string:org.gnome.Mutter.DisplayConfig",
                    "string:PowerSaveMode",
                    "variant:int32:0",
                ],
                capture_output=True, text=True, timeout=5, env=_ensure_dbus_env(),
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, FileNotFoundError):
            return False


class X11ScreenBackend(ScreenBackend):
    """X11 screen blanking via xset DPMS."""

    name = "x11"

    def available(self) -> bool:
        if not os.environ.get("DISPLAY"):
            return False
        try:
            result = subprocess.run(
                ["xset", "q"], capture_output=True, text=True, timeout=5,
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, FileNotFoundError):
            return False

    def blank(self) -> bool:
        try:
            result = subprocess.run(
                ["xset", "dpms", "force", "off"],
                capture_output=True, text=True, timeout=5,
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, FileNotFoundError):
            return False

    def wake(self) -> bool:
        try:
            result = subprocess.run(
                ["xset", "dpms", "force", "on"],
                capture_output=True, text=True, timeout=5,
            )
            return result.returncode == 0
        except (subprocess.TimeoutExpired, FileNotFoundError):
            return False


class BacklightZeroBackend(ScreenBackend):
    """Fallback: set backlight to 0 and back."""

    name = "backlight0"

    def __init__(self, backlight_controller) -> None:
        self._backlight = backlight_controller

    def available(self) -> bool:
        return self._backlight.method is not None

    def blank(self) -> bool:
        return self._backlight.set_brightness(0)

    def wake(self) -> bool:
        return self._backlight.set_brightness(50)


class ScreenManager:
    """Auto-detects and manages screen blanking backend."""

    def __init__(self, backlight_controller, preferred: str = "auto") -> None:
        self._backlight = backlight_controller
        self._preferred = preferred
        self._backend: ScreenBackend | None = None
        self._backends: list[ScreenBackend] = [
            KDEScreenBackend(),
            GNOMEScreenBackend(),
            X11ScreenBackend(),
            BacklightZeroBackend(backlight_controller),
        ]

    def probe(self) -> ScreenBackend | None:
        """Detect which screen backend works."""
        if self._preferred != "auto":
            for backend in self._backends:
                if backend.name == self._preferred:
                    if backend.available():
                        self._backend = backend
                        logger.info("Screen backend: %s (preferred)", backend.name)
                        return backend
                    else:
                        logger.warning(
                            "Preferred screen backend '%s' not available", self._preferred
                        )
                        return None

        for backend in self._backends:
            if backend.available():
                self._backend = backend
                logger.info("Screen backend: %s (auto-detected)", backend.name)
                return backend

        logger.error("No working screen backend found")
        return None

    def blank(self) -> bool:
        if self._backend is None:
            return False
        return self._backend.blank()

    def wake(self) -> bool:
        if self._backend is None:
            return False
        return self._backend.wake()

    @property
    def backend_name(self) -> str | None:
        return self._backend.name if self._backend else None
