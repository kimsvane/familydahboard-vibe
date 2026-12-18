#!/usr/bin/env bash
# Launcher for the Family Dashboard kiosk.
#
# 1. Installs or upgrades displayctl from the copy bundled in this package.
#    displayctl lives under ~/.local and runs as the desktop user, so the
#    install needs no root and no network. The daemon is only reinstalled when
#    the bundled code differs from what is installed (content hash), so a
#    rebuilt kiosk package also refreshes a displayctl without a version bump.
# 2. Runs the kiosk with --force-prefers-reduced-motion. The dashboard ticker
#    is an infinite CSS animation; web/styles.css disables it under
#    prefers-reduced-motion, which lets KWin and the Electron GPU process idle
#    instead of redrawing every frame 24/7. src/main.js also sets the switch,
#    so this flag is a fallback for builds made before that change. The kiosk's
#    own ticker setting can bring the animation back for the ticker only.
# 3. Keeps the machine from suspending while the kiosk is up. The probe makes
#    sure a denied inhibit (for example over a remote session) does not stop
#    the kiosk from starting.
set -u

APP="/opt/family-dashboard-kiosk/family-dashboard-kiosk"
RESOURCES="/opt/family-dashboard-kiosk/resources"
DISPLAYCTL="$HOME/.local/bin/displayctl"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/displayctl"
REDUCED_MOTION="--force-prefers-reduced-motion"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2
}

installed_hash() {
  cat "$HOME/.local/lib/displayctl/.source-hash" 2>/dev/null || true
}

# Content hash of the bundled package. Comparing this instead of a version
# means a rebuilt kiosk package always refreshes displayctl, even when the
# Python version number was not bumped. The same function lives in
# displayctl/install.sh; keep the two in sync.
package_hash() {
  find "$1" -type f -name '*.py' -print | sort | while IFS= read -r file; do
    cat "$file"
  done | sha256sum | cut -d' ' -f1
}

bundle_hash() {
  package_hash "$1/src/displayctl"
}

needs_install() {
  [ -x "$DISPLAYCTL" ] || return 0
  local bundled
  bundled=$(bundle_hash "$RESOURCES/displayctl")
  [ -n "$bundled" ] || return 1
  [ "$(installed_hash)" != "$bundled" ]
}

install_displayctl() {
  local source="$RESOURCES/displayctl"
  if ! needs_install; then
    return 0
  fi
  if [ ! -f "$source/install.sh" ]; then
    log "displayctl source not bundled; screen settings stay inactive"
    return 0
  fi
  # One failed attempt per boot is enough: a broken Python environment must
  # not delay every start with a retry.
  local marker="$STATE_DIR/.install-failed"
  if [ -f "$marker" ]; then
    log "displayctl install previously failed, skipping (remove $marker to retry)"
    return 0
  fi
  mkdir -p "$STATE_DIR"
  log "installing displayctl into $HOME/.local from the bundled copy"
  if ! bash "$source/install.sh" >>"$STATE_DIR/install.log" 2>&1; then
    log "displayctl install failed; see $STATE_DIR/install.log"
    : >"$marker"
    return 0
  fi
}

install_displayctl

if command -v systemd-inhibit >/dev/null 2>&1 &&
   systemd-inhibit --what=sleep --who=family-dashboard-kiosk --why=probe \
     --mode=block true >/dev/null 2>&1; then
  exec systemd-inhibit --what=sleep \
    --who=family-dashboard-kiosk \
    --why="Family Dashboard kiosk: keep the machine awake" \
    --mode=block \
    "$APP" "$REDUCED_MOTION" "$@"
fi

exec "$APP" "$REDUCED_MOTION" "$@"
