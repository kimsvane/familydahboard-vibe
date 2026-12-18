"""displayctl command-line interface."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

from . import __version__
from .config import load_config, save_default_config, DEFAULT_CONFIG_PATH
from .als import ALSReader
from .backlight import BacklightController
from .screen import ScreenManager
from .state import StateMachine, DisplayState
from .override import OverrideDetector
from .safety import SafetyManager
from .curve import BrightnessCurve, ExponentialMovingAverage

logger = logging.getLogger(__name__)


def cmd_status(args: argparse.Namespace) -> int:
    """Show current status."""
    config = load_config(Path(args.config) if args.config else None)

    als = ALSReader(config.als_device_name)
    als.discover()
    lux = als.read_lux()

    backlight = BacklightController()
    backlight.probe()

    screen = ScreenManager(backlight, config.screen_backend)
    screen.probe()

    state_machine = StateMachine(
        absent_dim_after_s=config.absent_dim_after_s,
        absent_blank_after_s=config.absent_blank_after_s,
        dim_factor=config.dim_factor,
        present_confirm_s=config.present_confirm_s,
        safe_mode=config.safe_mode,
    )

    override = OverrideDetector(
        threshold_pct=config.step_threshold_pct,
        duration_minutes=config.override_minutes,
    )

    status = {
        "als": als.get_device_info(),
        "backlight": {
            "method": backlight.method,
            "max_brightness": backlight.max_brightness_value,
            "current_brightness": backlight.current_brightness,
            "current_percent": backlight.get_brightness_percent(),
        },
        "screen": {
            "backend": screen.backend_name,
        },
        "state": state_machine.get_status(),
        "override": {
            "active": override.is_overridden,
            "remaining_s": override.override_remaining_s,
        },
        "config": {
            "safe_mode": config.safe_mode,
            "log_level": config.log_level,
            "presence_provider": config.presence_provider,
            "schedule": {
                "enabled": config.schedule_enabled,
                "on_at": config.schedule_on_at,
                "off_at": config.schedule_off_at,
                "days": config.schedule_days,
                "allow_presence_wake": config.schedule_allow_presence_wake,
            },
        },
    }

    # Merge the daemon's own snapshot when it is running: a fresh CLI probe
    # cannot know the state machine's current state.
    from .status import read_status
    daemon_status = read_status()
    if daemon_status:
        status["daemon"] = daemon_status

    if args.json:
        print(json.dumps(status, indent=2, default=str))
    else:
        print("=== displayctl status ===")
        print(f"ALS: {status['als']['device_path'] or 'NOT FOUND'}")
        print(f"  Lux: {status['als']['last_lux']}")
        print(f"Backlight: {status['backlight']['method'] or 'NOT FOUND'}")
        print(f"  Brightness: {status['backlight']['current_percent']:.1f}%")
        print(f"Screen: {status['screen']['backend'] or 'NOT FOUND'}")
        print(f"State: {status['state']['state']}")
        print(f"Override: {'ACTIVE' if status['override']['active'] else 'inactive'}")
        print(f"Safe mode: {status['config']['safe_mode']}")
        print(f"Presence: {status['config']['presence_provider']}")

    return 0


def cmd_probe(args: argparse.Namespace) -> int:
    """Probe what works on this machine."""
    print("=== displayctl probe ===")
    print()

    # ALS
    print("ALS:")
    als = ALSReader()
    device = als.discover()
    if device:
        lux = als.read_lux()
        print(f"  Found: {device}")
        print(f"  Lux: {lux}")
    else:
        print("  NOT FOUND")
    print()

    # Backlight
    print("Backlight:")
    backlight = BacklightController()
    method = backlight.probe()
    if method:
        print(f"  Method: {method}")
        print(f"  Max brightness: {backlight.max_brightness_value}")
        print(f"  Current: {backlight.get_brightness_percent():.1f}%")
    else:
        print("  NO WORKING METHOD")
    print()

    # Screen
    print("Screen:")
    screen = ScreenManager(backlight)
    backend = screen.probe()
    if backend:
        print(f"  Backend: {backend.name}")
    else:
        print("  NO WORKING BACKEND")
    print()

    # Session
    print("Session:")
    import os
    print(f"  XDG_SESSION_TYPE: {os.environ.get('XDG_SESSION_TYPE', 'not set')}")
    print(f"  XDG_CURRENT_DESKTOP: {os.environ.get('XDG_CURRENT_DESKTOP', 'not set')}")
    print(f"  WAYLAND_DISPLAY: {os.environ.get('WAYLAND_DISPLAY', 'not set')}")
    print(f"  DISPLAY: {os.environ.get('DISPLAY', 'not set')}")
    print()

    # Camera
    print("Camera:")
    import subprocess
    try:
        result = subprocess.run(
            ["v4l2-ctl", "--list-devices"],
            capture_output=True, text=True, timeout=5,
        )
        if result.returncode == 0:
            print(result.stdout)
        else:
            print("  v4l2-ctl not available or no devices")
    except FileNotFoundError:
        print("  v4l2-ctl not installed")
    print()

    # Python
    print("Python:")
    print(f"  Version: {sys.version}")
    try:
        import paho.mqtt.client  # noqa: F401
        print("  paho-mqtt: installed")
    except ImportError:
        print("  paho-mqtt: NOT installed")
    try:
        import cv2  # noqa: F401
        print("  opencv: installed")
    except ImportError:
        print("  opencv: NOT installed")

    return 0


def cmd_auto(args: argparse.Namespace) -> int:
    """Clear manual override, resume auto-brightness."""
    config = load_config(Path(args.config) if args.config else None)
    override = OverrideDetector(
        threshold_pct=config.step_threshold_pct,
        duration_minutes=config.override_minutes,
    )
    override.clear_override()
    print("Auto-brightness enabled, override cleared")
    return 0


def cmd_wake(args: argparse.Namespace) -> int:
    """Ask the running daemon to wake the screen now."""
    from .requests import write_request
    stamp = write_request("wake")
    print(f"Wake requested ({stamp:.3f})")
    return 0


def cmd_blank(args: argparse.Namespace) -> int:
    """Ask the running daemon to blank the screen now."""
    from .requests import write_request
    stamp = write_request("blank")
    print(f"Blank requested ({stamp:.3f})")
    return 0


def cmd_set(args: argparse.Namespace) -> int:
    """Set manual brightness percentage."""
    config = load_config(Path(args.config) if args.config else None)
    backlight = BacklightController()
    backlight.probe()

    if backlight.method is None:
        print("ERROR: No working backlight method", file=sys.stderr)
        return 1

    percent = args.percent
    if percent < 0 or percent > 100:
        print("ERROR: percent must be 0-100", file=sys.stderr)
        return 1

    if backlight.set_brightness(percent):
        override = OverrideDetector(
            threshold_pct=config.step_threshold_pct,
            duration_minutes=config.override_minutes,
        )
        override.hold(percent, config.override_minutes)
        print(f"Brightness set to {percent:.1f}%")
        return 0
    else:
        print("ERROR: Failed to set brightness", file=sys.stderr)
        return 1


def cmd_calibrate(args: argparse.Namespace) -> int:
    """Log lux and current brightness for curve tuning."""
    config = load_config(Path(args.config) if args.config else None)
    als = ALSReader(config.als_device_name)
    als.discover()
    lux = als.read_lux()

    backlight = BacklightController()
    backlight.probe()

    print(f"Lux: {lux}")
    print(f"Current brightness: {backlight.get_brightness_percent():.1f}%")
    print()
    print("To tune the curve:")
    print("1. Cover the sensor, note the lux value")
    print("2. Set a comfortable brightness: displayctl set <pct>")
    print("3. Repeat at different light levels")
    print("4. Update the curve in config.toml with your (lux, percent) points")
    print()
    print("Example curve points:")
    print("  [[0, 5], [20, 15], [150, 45], [400, 70], [1500, 100]]")

    return 0


def cmd_self_test(args: argparse.Namespace) -> int:
    """Test blank/wake with auto-restore."""
    config = load_config(Path(args.config) if args.config else None)
    backlight = BacklightController()
    backlight.probe()

    screen = ScreenManager(backlight, config.screen_backend)
    screen.probe()

    if screen.backend_name is None:
        print("ERROR: No working screen backend", file=sys.stderr)
        return 1

    print("Self-test: blanking screen for 5 seconds...")
    screen.blank()

    import time
    time.sleep(5)

    print("Self-test: waking screen...")
    screen.wake()

    # DPMS blanking does not touch the backlight, so leave brightness alone.
    # The daemon keeps controlling it through the ALS curve.

    print("Self-test complete")
    return 0


def cmd_serve(args: argparse.Namespace) -> int:
    """Run the displayctl daemon."""
    from .daemon import run_daemon
    return run_daemon(args)


def cmd_init(args: argparse.Namespace) -> int:
    """Create default config file."""
    path = save_default_config(Path(args.config) if args.config else None)
    print(f"Created default config at {path}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="displayctl",
        description="Ambient-light and presence display control",
    )
    parser.add_argument(
        "--config", "-c",
        help="Path to config file (default: ~/.config/displayctl/config.toml)",
    )
    parser.add_argument(
        "--json", action="store_true",
        help="Output as JSON",
    )
    parser.add_argument(
        "--version", action="version", version=__version__,
    )

    subparsers = parser.add_subparsers(dest="command", help="Command to run")

    # status
    subparsers.add_parser("status", help="Show current status")

    # probe
    subparsers.add_parser("probe", help="Probe what works on this machine")

    # auto
    subparsers.add_parser("auto", help="Clear override, resume auto-brightness")

    # wake / blank
    subparsers.add_parser("wake", help="Ask the daemon to wake the screen now")
    subparsers.add_parser("blank", help="Ask the daemon to blank the screen now")

    # set
    set_parser = subparsers.add_parser("set", help="Set manual brightness percentage")
    set_parser.add_argument("percent", type=float, help="Brightness percent (0-100)")

    # calibrate
    subparsers.add_parser("calibrate", help="Log lux and brightness for curve tuning")

    # self-test
    subparsers.add_parser("self-test", help="Test blank/wake with auto-restore")

    # serve
    serve_parser = subparsers.add_parser("serve", help="Run the daemon")
    serve_parser.add_argument(
        "--safe-mode", action="store_true",
        help="Disable blanking/dimming (ALS only)",
    )

    # init
    subparsers.add_parser("init", help="Create default config file")

    args = parser.parse_args()

    if args.command is None:
        parser.print_help()
        return 1

    # Setup logging
    log_level = logging.INFO
    logging.basicConfig(
        level=log_level,
        format="%(asctime)s %(name)s %(levelname)s: %(message)s",
    )

    commands = {
        "status": cmd_status,
        "probe": cmd_probe,
        "auto": cmd_auto,
        "wake": cmd_wake,
        "blank": cmd_blank,
        "set": cmd_set,
        "calibrate": cmd_calibrate,
        "self-test": cmd_self_test,
        "serve": cmd_serve,
        "init": cmd_init,
    }

    handler = commands.get(args.command)
    if handler is None:
        parser.print_help()
        return 1

    return handler(args)


if __name__ == "__main__":
    sys.exit(main())
