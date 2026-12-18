#!/usr/bin/env bash
# kiosk-trim - disable desktop/system services that a dedicated Family Dashboard
# kiosk does not need.
#
# The kiosk needs: kwin_wayland (compositor + org.freedesktop.ScreenSaver),
# powerdevil (org.kde.ScreenBrightness), ksmserver (session/autostart),
# kded6 + kactivitymanagerd (window management), PipeWire, NetworkManager,
# displayctl and the kiosk autostart entry itself.
#
# Everything toggled here is cosmetic, indexing, notification, telemetry or
# hardware-support for hardware this machine does not have.
#
# Usage:
#   sudo ./kiosk-trim.sh --status   # show current state (default)
#   sudo ./kiosk-trim.sh --apply    # mask/disable and stop the units
#   sudo ./kiosk-trim.sh --revert   # undo everything printed by --apply
#
# Environment:
#   KIOSK_USER   user whose desktop session owns the user units
#                (defaults to SUDO_USER, then the owner of /run/user/*/bus)

set -euo pipefail

IFS=$'\n\t'

# --- user units: masked so dependencies cannot pull them back in -------------
USER_MASK_UNITS=(
  # Desktop shell / panel. KWin keeps running, the kiosk window stays fullscreen.
  plasma-plasmashell.service
  plasma-ksplash.service
  plasma-gmenudbusmenuproxy.service
  plasma-xembedsniproxy.service
  plasma-kaccess.service
  # PIM stack: Akonadi + its private MySQL, mail/calendar reminders.
  akonadi_control.service
  app-org.kde.kalendarac@autostart.service
  # File indexing and search.
  kde-baloo.service
  # Update notifier / app store, package refresh chatter.
  app-org.kde.discover.notifier@autostart.service
  # Push notifications transport.
  kunifiedpush-distributor.service
  # Input-method/settings helper (no IME on a kiosk).
  'app-imsettings\x2dstart@autostart.service'
  # KDE night light. The kiosk controls the panel brightness itself and the
  # wall display should not shift colour temperature behind its back.
  plasma-knighttimed.service
  # Interactive PolicyKit authentication agent. Nothing on the kiosk asks the
  # user to authenticate; an agent would only show a dialog nobody can see.
  plasma-polkit-agent.service
  # Flatpak document/permission portals. The kiosk runs an unpacked Electron
  # app and opens no files through portals.
  xdg-document-portal.service
  xdg-permission-store.service
  # Crash reporter template. Masking it keeps future coredumps from starting
  # DrKonqi; already-running instances are stopped in do_apply.
  'drkonqi-coredump-launcher@.service'
  # Phone integration and its Bluetooth OBEX channel.
  app-org.kde.kdeconnect.daemon@autostart.service
  obex.service
  # Remote desktop server (enabled but failed) and Xwayland video bridge.
  app-org.kde.krdpserver.service
  app-org.kde.xwaylandvideobridge@autostart.service
  # Location services demo agent. systemd-escape turns the hyphens in the
  # generated autostart unit name into \x2d, so the mask must use that form.
  'app-geoclue\x2ddemo\x2dagent@autostart.service'
  # Crash/ABRT applets and SELinux alert browser.
  app-org.freedesktop.problems.applet@autostart.service
  app-sealertauto@autostart.service
)

# --- system units: disabled and stopped --------------------------------------
SYSTEM_DISABLE_UNITS=(
  # Home Assistant voice satellite: a dashboard-only kiosk does not need it.
  # Measured at ~4 % of one CPU core and ~145 MB RSS while idle-listening.
  family-dashboard-voice.service
  # No WWAN modem in this machine (mmcli finds none).
  ModemManager.service
  # No printers configured (lpstat lists none).
  cups.service
  cups.socket
  cups.path
  # Crash reporting stack.
  abrtd.service
  abrt-oops.service
  abrt-xorg.service
  abrt-journal-core.service
  abrt-vmcore.service
  # at(1) jobs: none are scheduled on a kiosk.
  atd.service
  # Geolocation daemon: the kiosk does not request location.
  geoclue.service
  # Duplicate of journald logging.
  rsyslog.service
  # Hybrid-GPU switcher: this machine is Intel-only.
  switcheroo-control.service
  # systemd-homed: no homed-managed users.
  systemd-homed.service
  systemd-homed-activate.service
  # Virtual-machine guest agents on bare metal (systemd-detect-virt: none).
  vboxservice.service
  vmtoolsd.service
  vgauthd.service
  qemu-guest-agent.service
  # iSCSI: no SAN storage.
  iscsi-onboot.service
  iscsi-starter.service
  iscsid.socket
  iscsiuio.socket
  # Smartcard reader: none used.
  pcscd.socket
  # MD RAID monitoring: no arrays.
  mdmonitor.service
  # MCE logging daemon: superseded by the kernel's own reporting.
  mcelog.service
  # Early-boot Plasma first-run wizard.
  plasma-setup.service
  # Periodic background jobs that only cost CPU/IO/network on a kiosk.
  plocate-updatedb.timer
  dnf-makecache.timer
  raid-check.timer
  unbound-anchor.timer
)

# --- system units: masked, not merely disabled ------------------------------
# Static/D-Bus-activated units ignore "disable"; masking is required to keep
# them from being started on demand.
SYSTEM_MASK_UNITS=(
  # GUI package/update stack. The kiosk is updated manually with dnf; without
  # this, packagekitd stays resident (~220 MB RSS) and refreshes metadata.
  packagekit.service
  # No Bluetooth device is paired or used; the panel, keyboard and network
  # are internal/wired. BlueZ is D-Bus activated, so masking is required:
  # disabling alone lets org.bluez start it again on the first request.
  bluetooth.service
)

ACTION="--status"

usage() {
  printf '%s\n' \
    "Usage: sudo $0 [--status|--apply|--revert]" "" \
    "  --status   Show which kiosk-unneeded units are still active (default)" \
    "  --apply    Mask/disable and stop them now" \
    "  --revert   Unmask/enable everything this script manages"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --status|--apply|--revert) ACTION="$1" ;;
    --help|-h) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

if [ "$(id -u)" -ne 0 ]; then
  printf '%s\n' "This script must run as root: sudo $0 $ACTION" >&2
  exit 1
fi

TARGET_USER="${KIOSK_USER:-${SUDO_USER:-}}"
if [ -z "$TARGET_USER" ] || [ "$TARGET_USER" = "root" ]; then
  for bus in /run/user/*/bus; do
    [ -S "$bus" ] || continue
    uid="$(basename "$(dirname "$bus")")"
    TARGET_USER="$(getent passwd "$uid" | cut -d: -f1)"
    [ -n "$TARGET_USER" ] && break
  done
fi
if [ -z "$TARGET_USER" ]; then
  printf '%s\n' "Could not determine the desktop user; set KIOSK_USER=<user>." >&2
  exit 1
fi

TARGET_UID="$(id -u "$TARGET_USER")"
RUNTIME_DIR="/run/user/$TARGET_UID"

user_ctl() {
  sudo -u "$TARGET_USER" \
    env XDG_RUNTIME_DIR="$RUNTIME_DIR" \
        DBUS_SESSION_BUS_ADDRESS="unix:path=$RUNTIME_DIR/bus" \
    systemctl --user "$@"
}

state_of() { # system|user <name>
  local scope="$1" unit="$2" enabled active
  if [ "$scope" = user ]; then
    enabled="$(user_ctl is-enabled "$unit" 2>/dev/null || true)"
    active="$(user_ctl is-active "$unit" 2>/dev/null || true)"
  else
    enabled="$(systemctl is-enabled "$unit" 2>/dev/null || true)"
    active="$(systemctl is-active "$unit" 2>/dev/null || true)"
  fi
  printf '%-10s %-48s %-10s %s\n' "$scope" "$unit" "${enabled:-n/a}" "${active:-n/a}"
}

do_status() {
  printf 'Kiosk user: %s\n\n' "$TARGET_USER"
  printf '%-10s %-48s %-10s %s\n' SCOPE UNIT ENABLED ACTIVE
  printf '%-10s %-48s %-10s %s\n' ----- ---- ------- ------
  local unit
  for unit in "${USER_MASK_UNITS[@]}"; do state_of user "$unit"; done
  for unit in "${SYSTEM_DISABLE_UNITS[@]}"; do state_of system "$unit"; done
  for unit in "${SYSTEM_MASK_UNITS[@]}"; do state_of system "$unit"; done
  printf '\nSession memory and load:\n'
  free -m | sed 's/^/  /'
  printf '  load: %s\n' "$(cut -d' ' -f1-3 /proc/loadavg)"
}

do_apply() {
  local unit failed=0 stale
  for unit in "${USER_MASK_UNITS[@]}"; do
    user_ctl stop "$unit" >/dev/null 2>&1 || true
    if ! user_ctl mask "$unit" >/dev/null 2>&1; then
      printf 'WARN: could not mask user unit %s\n' "$unit" >&2
      failed=1
    fi
  done
  # Masking a template does not stop instances that are already running.
  stale="$(user_ctl list-units --all --plain --no-legend \
    'drkonqi-coredump-launcher@*.service' 2>/dev/null | awk '{print $1}' || true)"
  if [ -n "$stale" ]; then
    # Word splitting is intended: one unit name per line.
    # shellcheck disable=SC2086
    user_ctl stop $stale >/dev/null 2>&1 || true
  fi
  for unit in "${SYSTEM_DISABLE_UNITS[@]}"; do
    systemctl stop "$unit" >/dev/null 2>&1 || true
    if ! systemctl disable "$unit" >/dev/null 2>&1; then
      printf 'WARN: could not disable system unit %s\n' "$unit" >&2
      failed=1
    fi
  done
  for unit in "${SYSTEM_MASK_UNITS[@]}"; do
    systemctl stop "$unit" >/dev/null 2>&1 || true
    if ! systemctl mask "$unit" >/dev/null 2>&1; then
      printf 'WARN: could not mask system unit %s\n' "$unit" >&2
      failed=1
    fi
  done
  systemctl daemon-reload
  user_ctl daemon-reload || true
  printf 'Applied kiosk trim as %s.\n' "$TARGET_USER"
  [ "$failed" -eq 0 ] || printf 'Some units could not be changed; see warnings above.\n' >&2
}

do_revert() {
  local unit
  for unit in "${USER_MASK_UNITS[@]}"; do
    user_ctl unmask "$unit" >/dev/null 2>&1 || true
  done
  for unit in "${SYSTEM_DISABLE_UNITS[@]}"; do
    systemctl enable "$unit" >/dev/null 2>&1 || true
  done
  for unit in "${SYSTEM_MASK_UNITS[@]}"; do
    systemctl unmask "$unit" >/dev/null 2>&1 || true
  done
  systemctl daemon-reload
  user_ctl daemon-reload || true
  printf 'Reverted kiosk trim. Reboot (or log out and in) to restore the full desktop.\n'
}

case "$ACTION" in
  --status) do_status ;;
  --apply) do_apply; printf '\n'; do_status ;;
  --revert) do_revert ;;
esac
