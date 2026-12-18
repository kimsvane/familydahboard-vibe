# displayctl

Ambient-light, presence and schedule control for the Family Dashboard kiosk
display. It runs as a systemd **user** service, needs no root, and talks to
the desktop over D-Bus.

## What it does

- Reads the ambient-light sensor (ALS) from sysfs and maps lux to a brightness
  percentage through a configurable curve, with smoothing and hysteresis.
- Sets brightness through KDE PowerDevil (`org.kde.ScreenBrightness`) when
  available, falling back to logind and then a direct sysfs write.
- Blanks and wakes the screen on KDE Wayland through
  `kscreen-doctor --dpms off|on`. This is real DPMS and does **not** lock the
  session. `org.freedesktop.ScreenSaver.SetActive(true)` is deliberately not
  used: in KDE it starts kscreenlocker and locks the kiosk.
- Dims and blanks when a presence provider reports absence, and wakes when
  presence returns.
- Pauses auto-brightness for a while after a manual change, and shares that
  state between the CLI and the daemon.

## Requirements

- Linux with Python 3.10 or newer.
- An ALS exposed under `/sys/bus/iio/devices/*` (`name=als`), or a fixed
  `als.device_name`.
- A backlight under `/sys/class/backlight/`.
- A desktop session providing `org.freedesktop.ScreenSaver` and, ideally,
  `org.kde.ScreenBrightness` (KDE PowerDevil). On KDE Wayland, blanking uses
  `kscreen-doctor`, which ships with Plasma.

## Install

```sh
./install.sh
```

This copies the package into `~/.local/lib/displayctl`, writes a wrapper to
`~/.local/bin/displayctl`, writes `~/.config/displayctl/config.toml` on the
first run, installs `~/.config/systemd/user/displayctl.service` and restarts
it. No sudo, no pip and no network are needed. The MQTT provider is the only
optional dependency:

```sh
python3 -m pip install --user paho-mqtt
```

Remove the service (keeping the config):

```sh
./install.sh --uninstall
```

## Commands

```sh
displayctl status        # ALS, brightness, screen backend, override state
displayctl probe         # what works on this machine
displayctl set 40        # manual brightness; pauses auto for 30 minutes
displayctl auto          # clear the manual hold and resume the curve
displayctl wake          # ask the running daemon to turn the panel on now
displayctl blank         # ask the running daemon to turn the panel off now
displayctl calibrate     # print lux values for tuning the curve
displayctl self-test     # blank for 5 s and wake again
displayctl serve         # run the daemon (this is what systemd starts)
displayctl init          # write a default config
```

`wake` and `blank` only write a timestamp to
`~/.local/state/displayctl/requests.json`; the daemon reads it on its next
loop. That means the commands also work when the caller has no session bus,
which is exactly the situation the kiosk is in.

The daemon publishes `~/.local/state/displayctl/status.json` (state, lux,
brightness, schedule window, manual overrides). The kiosk reads that file to
show live status without starting a second copy of the hardware probes.

## Configuration

`~/.config/displayctl/config.toml`, or the path in `DISPLAYCTL_CONFIG`.
See `config.example.toml`. The important parts:

- `[brightness].curve` – piecewise-linear `(lux, percent)` points.
- `[brightness].override_minutes` – how long a manual change wins.
- `[presence]` – `provider = "none" | "mock" | "mqtt"`, plus dim/blank delays.
- `[presence.mqtt]` – broker host/port, topic and `ON`/`OFF` payloads.
- `[schedule]` – `enabled`, `on_at`, `off_at`, `days` (Python weekdays,
  0 = Monday) and `allow_presence_wake`. A window that crosses midnight keeps
  the weekday it started on.
- `[general].safe_mode` – ALS only, never blank or dim.
- `[general].manual_wake_s` – how long `displayctl wake` keeps the panel on
  outside the schedule.

`~/.config/displayctl/overrides.json` is merged on top of `config.toml`. The
kiosk writes it when the user saves display settings, so `config.toml` can
keep its comments and hand-tuned curve. A malformed overrides file is ignored
and the daemon keeps running on the last good configuration.

Both files are watched: changes take effect within a second, without a
restart. `SIGHUP` forces an immediate reload.

## KDE brightness note

`org.kde.ScreenBrightness.AdjustBrightnessRatio(delta, flags)` treats `delta`
as an **absolute fraction of the full range**, not as a ratio relative to the
current value. With the screen at 100 %, `delta=-0.2` subtracts 20 percentage
points. Passing `target/current` (an earlier bug) always pushed brightness to
maximum. The controller reads sysfs for the current value, sends the
difference, and polls the kernel until the change lands.

The `Brightness` property is read-only and uses a 0–10000 range; sysfs uses
`max_brightness` (7500 on the Surface Pro 4). The controller normalises
between the two.

## KDE blanking note

On KDE Wayland the screen is blanked with `kscreen-doctor --dpms off` and
woken with `--dpms on`. This is real DPMS: the panel powers down, KWin keeps
running, and the session is **not** locked. The controller also calls
`org.freedesktop.ScreenSaver.SimulateUserActivity` on wake so PowerDevil's
idle timer does not immediately blank the screen again.

`org.freedesktop.ScreenSaver.SetActive(true)` must never be used for waking on
KDE: it starts the screen saver, which hands over to kscreenlocker and leaves
the kiosk at the lock screen. That was an earlier bug and is covered by
`tests/test_screen.py`.

## Presence providers

- `none` – no presence detection; screen stays on.
- `mock` – toggles with a file, for testing.
- `mqtt` – subscribes to a Home Assistant topic; requires `paho-mqtt`
  (`pip install --user 'displayctl[mqtt]'`). Frames from a camera are never
  written to disk; the camera provider is not implemented.

An external schedule (`[schedule]`) can blank the panel outside its window.
`allow_presence_wake = true` lets a real motion event turn it back on; the
default is off, because a schedule that is overruled by a passing cat is not
a schedule.

With `provider = "none"` the daemon still blanks after `absent_blank_after_s`
of silence: every `displayctl wake` (touch, camera motion, "Tænd nu") resets
the idle clock, and the panel dims at `absent_dim_after_s` first. That is what
makes the kiosk's "gå i dvale efter N minutter" work on hardware without a
presence sensor. Setting both delays very high (the kiosk does this for
"altid tændt") disables idle blanking.

## Kiosk integration

The Family Dashboard kiosk is the normal front end:

- `~/.config/displayctl/overrides.json` is written by the kiosk's display
  settings (auto brightness, safe mode, presence, schedule, wake on motion).
- `requests.json` carries "Sluk nu", "Tænd nu", touch wake and camera motion.
- `status.json` feeds the status line in the kiosk settings.

The kiosk package bundles this source tree and installs it per user on first
start, so a kiosk install does not need a separate displayctl step.
