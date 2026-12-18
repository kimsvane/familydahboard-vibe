"""displayctl daemon main loop."""

from __future__ import annotations

import argparse
import logging
import time
from pathlib import Path

from .config import DEFAULT_CONFIG_PATH, load_config, overrides_path_for
from .als import ALSReader
from .backlight import BacklightController
from .screen import ScreenManager
from .state import StateMachine, DisplayState
from .override import OverrideDetector
from .safety import SafetyManager
from .curve import BrightnessCurve, ExponentialMovingAverage
from .presence import NonePresenceProvider, MockPresenceProvider, MQTTPresenceProvider
from .schedule import Schedule
from . import requests
from .status import write_status

logger = logging.getLogger(__name__)

# How often the published status file is refreshed, even when nothing changes.
STATUS_INTERVAL_S = 2.0

# A delay this large is how the kiosk says "never". It cannot use 0, because
# 0 would blank the screen immediately.
NEVER_S = 10 * 365 * 24 * 3600


def _config_signature(config_path: Path | None) -> tuple[tuple[str, int, int], ...]:
    """Return mtime/size for config.toml and overrides.json."""
    base = config_path or DEFAULT_CONFIG_PATH
    paths = [base, overrides_path_for(base)]
    signature: list[tuple[str, int, int]] = []
    for path in paths:
        try:
            stat = path.stat()
        except OSError:
            signature.append((str(path), 0, 0))
        else:
            signature.append((str(path), stat.st_mtime_ns, stat.st_size))
    return tuple(signature)


def _presence_changed(old, new) -> bool:
    """True when the presence provider or its settings changed."""
    return (
        old.presence_provider != new.presence_provider
        or old.mqtt != new.mqtt
        or old.camera != new.camera
    )


def _schedule_for(config) -> Schedule:
    return Schedule(
        enabled=config.schedule_enabled,
        on_at=config.schedule_on_at,
        off_at=config.schedule_off_at,
        days=config.schedule_days,
    )


def idle_decision(
    *,
    provider: str,
    safe_mode: bool,
    idle_for: float,
    dim_after_s: float,
    blank_after_s: float,
    schedule_on: bool = False,
    dim_factor: float = 0.25,
) -> tuple[bool, float]:
    """Return (blank, dim_factor) for the no-presence-sensor case.

    A real presence provider reports absence itself, so this only applies to
    ``provider = "none"``: here the last wake request (touch, camera motion,
    "Tænd nu") starts the idle clock. Safe mode and the "never" thresholds
    leave the screen alone.

    ``schedule_on`` is the daily "display must be on" window. Inside it the
    panel must never turn itself off, so idle/absence may not dim or blank it
    there; the idle timer only has authority outside that window.
    """
    if provider != "none" or safe_mode or schedule_on:
        return False, 1.0
    if blank_after_s < NEVER_S and idle_for >= blank_after_s:
        return True, 1.0
    if dim_after_s < NEVER_S and idle_for >= dim_after_s:
        return False, dim_factor
    return False, 1.0


def run_daemon(args: argparse.Namespace) -> int:
    """Run the displayctl daemon."""
    config_path = Path(args.config) if args.config else None
    config = load_config(config_path)
    if args.safe_mode:
        config.general["safe_mode"] = True

    # Setup logging
    log_level = getattr(logging, config.log_level.upper(), logging.INFO)
    logging.basicConfig(
        level=log_level,
        format="%(asctime)s %(name)s %(levelname)s: %(message)s",
    )

    logger.info("displayctl daemon starting")

    # Initialize components
    als = ALSReader(config.als_device_name)
    als.discover()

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

    safety = SafetyManager(backlight, screen)
    safety.setup_signal_handlers()

    # Initialize presence provider
    provider = _create_presence_provider(config)
    if provider:
        provider.start()

    # Initialize curve and smoothing
    curve = BrightnessCurve(config.curve)
    ema = ExponentialMovingAverage(config.als_smoothing_alpha)
    schedule = _schedule_for(config)
    signature = _config_signature(config_path)

    # Requests the daemon has already acted on. Reading them at start-up
    # prevents an old "wake" from a previous boot from turning the screen on.
    handled = requests.read_requests()
    manual_wake_until = 0.0
    manual_blank = False
    blanked = False
    previous_schedule_on: bool | None = None
    last_status_write = 0.0
    last_activity = time.time()

    # Main loop
    last_state = DisplayState.ACTIVE

    def set_blanked(value: bool) -> None:
        nonlocal blanked
        if value == blanked:
            return
        blanked = value
        if value:
            if screen.blank():
                safety.on_blank()
            else:
                logger.warning("Could not blank the screen")
                blanked = False
        else:
            screen.wake()
            safety.on_wake()

    def publish_status(lux_value: float | None, now: float) -> None:
        nonlocal last_status_write
        write_status(
            {
                "ts": now,
                "state": state_machine.state.value,
                "blanked": blanked,
                "lux": lux_value,
                "brightness_pct": backlight.get_brightness_percent(),
                "provider": config.presence_provider,
                "safe_mode": config.safe_mode,
                "override": override.is_overridden,
                "schedule": {
                    "enabled": config.schedule_enabled,
                    "on": schedule.is_on(),
                    "on_at": config.schedule_on_at,
                    "off_at": config.schedule_off_at,
                    "days": config.schedule_days,
                },
                "manual_wake": manual_wake_until > now,
                "manual_blank": manual_blank,
            }
        )
        last_status_write = now

    try:
        while not safety.shutdown_requested:
            now = time.time()

            # Pick up config.toml and overrides.json changes without a restart.
            current_signature = _config_signature(config_path)
            if safety.reload_requested or current_signature != signature:
                safety.clear_reload()
                signature = current_signature
                new_config = load_config(config_path, log=False)
                if new_config.curve != config.curve:
                    curve = BrightnessCurve(new_config.curve)
                    logger.info("Reloaded brightness curve")
                if new_config.als_smoothing_alpha != config.als_smoothing_alpha:
                    ema = ExponentialMovingAverage(new_config.als_smoothing_alpha)
                if _presence_changed(config, new_config):
                    if provider:
                        provider.stop()
                    provider = _create_presence_provider(new_config)
                    if provider:
                        provider.start()
                    logger.info("Reloaded presence provider")
                config = new_config
                schedule = _schedule_for(config)
                state_machine.safe_mode = config.safe_mode
                state_machine.absent_dim_after = config.absent_dim_after_s
                state_machine.absent_blank_after = config.absent_blank_after_s
                state_machine.dim_factor = config.dim_factor
                state_machine.present_confirm_s = config.present_confirm_s
                logger.info(
                    "Configuration reloaded (auto=%s, safe_mode=%s, schedule=%s)",
                    config.brightness_enabled,
                    config.safe_mode,
                    config.schedule_enabled,
                )

            # Wake/blank requests from the kiosk and CLI.
            current_requests = requests.read_requests()
            if current_requests.get("wake", 0) > handled.get("wake", 0):
                handled["wake"] = current_requests["wake"]
                manual_blank = False
                manual_wake_until = now + config.manual_wake_s
                last_activity = now
                state_machine.force_active()
                set_blanked(False)
                logger.info("Wake requested (manual)")
            if current_requests.get("blank", 0) > handled.get("blank", 0):
                handled["blank"] = current_requests["blank"]
                manual_blank = True
                manual_wake_until = 0.0
                set_blanked(True)
                logger.info("Blank requested (manual)")

            # Read ALS
            lux = als.read_lux()
            smoothed_lux: float | None = None
            if lux is not None:
                smoothed_lux = ema.update(lux)

            # Read presence once per loop; the state machine and the schedule
            # both need the same answer.
            present = provider.is_present() if provider else None

            scheduled_on = schedule.is_on()
            if config.safe_mode:
                # Safe mode is deliberately dumb: ALS only, never blank/dim.
                scheduled_on = True
            if manual_wake_until > now:
                scheduled_on = True

            # A new schedule window opens: a manual "sluk" from yesterday must
            # not keep the display dark for another day.
            if previous_schedule_on is False and scheduled_on:
                manual_blank = False
            previous_schedule_on = scheduled_on

            presence_wake = (
                not scheduled_on
                and config.schedule_allow_presence_wake
                and present is True
                and not manual_blank
            )

            # Without a presence sensor, idle is measured from the last wake
            # request: touch, camera motion or "Tænd nu". Otherwise the
            # "gå i dvale efter N minutter" setting would do nothing on the
            # Surface, which has no usable presence sensor.
            idle_for = now - last_activity
            idle_blank, dim_extra = idle_decision(
                provider=config.presence_provider,
                safe_mode=config.safe_mode,
                idle_for=idle_for,
                dim_after_s=config.absent_dim_after_s,
                blank_after_s=config.absent_blank_after_s,
                schedule_on=scheduled_on,
                dim_factor=config.dim_factor,
            )

            want_on = (
                (scheduled_on or presence_wake or manual_wake_until > now)
                and not manual_blank
                and not idle_blank
            )

            if want_on:
                if scheduled_on:
                    # Inden for tidsvinduet skal panelet være tændt uanset
                    # hvad tilstedeværelsesmaskinen ellers ville gøre: en
                    # sensortilstand fra før vinduet må ikke slukke det.
                    state_machine.force_active()
                new_state = state_machine.update(present, now)
                if not config.safe_mode:
                    if new_state == DisplayState.BLANKED:
                        set_blanked(True)
                    elif new_state == DisplayState.ACTIVE:
                        set_blanked(False)
                else:
                    new_state = DisplayState.ACTIVE
                    set_blanked(False)

                # Watchdog: never leave the screen blanked with a person in
                # front of it for hours.
                if safety.check_watchdog(present):
                    state_machine.force_active()
                    set_blanked(False)
                    last_state = DisplayState.ACTIVE
                elif new_state != last_state:
                    logger.info("State -> %s", new_state.value.upper())
                    last_state = new_state
            else:
                set_blanked(True)
                last_state = DisplayState.BLANKED

            # Brightness. Skip writes while the panel is off: there is nobody
            # to see the change, and every write is a D-Bus round trip.
            if smoothed_lux is not None and not blanked:
                target_pct = curve.interpolate(smoothed_lux)
                target_pct *= state_machine.get_dim_factor() * dim_extra
                target_pct = max(config.min_pct, min(target_pct, config.max_pct))

                current_pct = backlight.get_brightness_percent()
                is_overridden = override.check(current_pct, now)

                if not is_overridden and config.brightness_enabled:
                    if abs(target_pct - current_pct) > config.step_threshold_pct:
                        ramp_rate = 100.0 / config.ramp_seconds * config.als_interval
                        delta = target_pct - current_pct
                        if abs(delta) > ramp_rate:
                            delta = ramp_rate if delta > 0 else -ramp_rate
                            target_pct = current_pct + delta

                        if backlight.set_brightness(target_pct):
                            override.set_written(target_pct)
                            safety.set_known_good(target_pct)
                            last_brightness_write = now

            if safety.reload_requested or now - last_status_write >= STATUS_INTERVAL_S:
                publish_status(lux, now)

            # Sleep
            time.sleep(config.als_interval)

    except KeyboardInterrupt:
        logger.info("Interrupted")
    finally:
        logger.info("Shutting down")
        safety.restore()
        if provider:
            provider.stop()

    return 0


def _create_presence_provider(config):
    """Create the configured presence provider."""
    provider_name = config.presence_provider

    if provider_name == "none":
        return NonePresenceProvider()
    elif provider_name == "mock":
        return MockPresenceProvider()
    elif provider_name == "mqtt":
        return MQTTPresenceProvider(
            host=config.mqtt.get("host", "homeassistant.local"),
            port=int(config.mqtt.get("port", 1883)),
            topic=config.mqtt.get("topic", "home/dashboard/presence"),
            payload_on=config.mqtt.get("payload_on", "ON"),
            payload_off=config.mqtt.get("payload_off", "OFF"),
            heartbeat_timeout_s=float(config.mqtt.get("heartbeat_timeout_s", 60)),
            username=config.mqtt.get("username", ""),
            password=config.mqtt.get("password", ""),
        )
    elif provider_name == "camera":
        logger.warning("Camera provider not yet implemented, using none")
        return NonePresenceProvider()
    else:
        logger.warning("Unknown presence provider '%s', using none", provider_name)
        return NonePresenceProvider()
