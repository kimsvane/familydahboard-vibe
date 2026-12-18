#!/bin/sh
set -eu

APP_NAME="family-dashboard-kiosk"
APP_DIR="/opt/$APP_NAME"
LAUNCHER="/usr/local/bin/$APP_NAME"
AUTOSTART_FILE="/etc/xdg/autostart/$APP_NAME.desktop"
EXECUTABLE="$APP_DIR/$APP_NAME"

if [ ! -x "$EXECUTABLE" ]; then
  printf 'Family Dashboard kiosk executable not found at %s\n' "$EXECUTABLE" >&2
  exit 1
fi

LAUNCHER_SRC="$APP_DIR/resources/family-dashboard-kiosk-launcher.sh"
if [ -f "$LAUNCHER_SRC" ]; then
  # Launcher adds reduced motion and keeps the machine awake; it falls back
  # to a plain start if an inhibit lock cannot be taken.
  install -m 0755 "$LAUNCHER_SRC" "$LAUNCHER"
else
  ln -sfn "$EXECUTABLE" "$LAUNCHER"
fi
install -d -m 0755 /etc/xdg/autostart
cat >"$AUTOSTART_FILE" <<EOF
[Desktop Entry]
Type=application
Version=1.0
Name=Family Dashboard
Comment=Vis Family Dashboard i fuldskærm
Exec=$LAUNCHER
Terminal=false
NoDisplay=true
X-GNOME-Autostart-enabled=true
EOF
chmod 0644 "$AUTOSTART_FILE"

# Skærmlysstyringen skal være skrivbar uden root, ellers kan dashboardet
# ikke dæmpe skærmen. Uden denne regel er filen rod-ejet igen efter boot.
UDEV_RULE_SRC="$APP_DIR/resources/backlight.rules"
UDEV_RULE_DST="/etc/udev/rules.d/99-surface-dashboard-backlight.rules"
if [ -f "$UDEV_RULE_SRC" ]; then
  install -d -m 0755 /etc/udev/rules.d
  install -m 0644 "$UDEV_RULE_SRC" "$UDEV_RULE_DST"
  udevadm control --reload-rules 2>/dev/null || true
  udevadm trigger --subsystem-match=backlight --action=add 2>/dev/null || true
fi

# Reversible OS-trim til kioskmaskinen. Scriptet installeres, men køres ikke
# automatisk: det slår tjenester fra, og det skal være en bevidst handling.
TRIM_SRC="$APP_DIR/resources/kiosk-trim.sh"
if [ -f "$TRIM_SRC" ]; then
  install -m 0755 "$TRIM_SRC" /usr/local/sbin/kiosk-trim.sh
fi

# displayctl installeres per bruger ved første start af kiosken (se
# launcher-scriptet). Kilden følger med pakken, så der kræves hverken netværk
# eller en separat installation.

