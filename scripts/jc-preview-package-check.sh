#!/bin/sh
# Exercise the signed-in desktop's installer layout without touching that desktop.
set -eu
cd "$(dirname "$0")/.."
umask 077
home=$(mktemp -d)
trap 'rm -rf "$home"' EXIT
export HOME="$home" XDG_DATA_HOME="$home/data" XDG_CONFIG_HOME="$home/config" XDG_CACHE_HOME="$home/cache"
export XDG_RUNTIME_DIR="$home/run" DBUS_SESSION_BUS_ADDRESS="unix:path=$home/no-bus"
mkdir "$XDG_RUNTIME_DIR"
python3 scripts/jc-install-preview.py "$1" "$2" --autostart --prelogin-units
set -- "$home"/.local/opt/liney-jc-preview-*/liney-jc-preview
test "$#" = 1
grep -Fq "ExecStart=\"$HOME/.local/opt/liney-jc-current/liney-jc-preview\"" "$XDG_CONFIG_HOME/systemd/user/liney-jc-prelogin.service"
test -L "$XDG_CONFIG_HOME/autostart/io.github.jasonln0711.LineyJC.Preview.desktop"
for file in liney liney-codex contract.mjs sdk.mjs sdk.d.mts session.mjs session.d.mts session-wire.mjs session-cli.mjs liney.mjs package.json; do
  cmp "automation/$file" "$(dirname "$1")/resources/automation/$file"
done
cmp electron/dist/engine.mjs "$(dirname "$1")/resources/app.asar.unpacked/electron/dist/engine.mjs"
"$(dirname "$1")/resources/app.asar.unpacked/electron/native/jc-image" --check
sh scripts/jc-headless-check.sh "$1"
LINEY_ELECTRON_SMOKE=1 LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT=1 LINEY_DISABLE_AUTO_RESTORE=1 \
  timeout 45s xvfb-run -a "$1" > "$home/desktop.log" 2>&1 || { tail -15 "$home/desktop.log";exit 1; }
grep 'LINEY_ELECTRON_SMOKE_RESULT=' "$home/desktop.log"

# Optional native Wayland login, isolated from both the user's compositor
# and X11. The package's keyboard injection check needs X11 and runs separately.
if [ "${JC_CHECK_WAYLAND:-0}" = 1 ]; then
  mkdir "$home/wayland"
  env -u DISPLAY -u WAYLAND_DISPLAY -u WAYLAND_SOCKET \
    XDG_SESSION_TYPE=wayland LINEY_JC_TEST_ROOT="$home/wayland" \
    WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman WLR_HEADLESS_OUTPUTS=1 \
    LINEY_ELECTRON_SMOKE=1 LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT=1 LINEY_DISABLE_AUTO_RESTORE=1 \
    timeout 45s cage -- sh -ec '
      unset DISPLAY LD_LIBRARY_PATH
      test -n "$WAYLAND_DISPLAY"
      test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"
      exec "$1" --ozone-platform=wayland
    ' check "$1" > "$home/wayland.log" 2>&1 || { tail -15 "$home/wayland.log"; exit 1; }
  grep 'LINEY_ELECTRON_SMOKE_RESULT=' "$home/wayland.log"
  test ! -e "$home/wayland/liney-jc-preview/agent-session.sock"
  echo "Headless Wayland login passed"
fi
