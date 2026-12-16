#!/bin/sh
# Exercise normal restore against disposable XDG roots and an inert upstream profile.
set -eu
umask 077
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
mkdir -m 700 "$root/run"
export XDG_RUNTIME_DIR="$root/run"
export XDG_CONFIG_HOME="$root/config" XDG_DATA_HOME="$root/data"
export XDG_CACHE_HOME="$root/cache" XDG_STATE_HOME="$root/state"
export LINEY_DATA_DIR="$root/data/liney" LINEY_CONFIG_DIR="$root/config/liney"
export LINEY_CREDENTIAL_NAMESPACE=stable
export LINEY_UPDATE_FEED_URL=https://example.invalid/
export DBUS_SESSION_BUS_ADDRESS="unix:path=$root/no-bus"
export LINEY_ELECTRON_SMOKE=1 LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT=1
unset LINEY_JC_TEST_ROOT LINEY_JC_DEV_URL LINEY_DISABLE_AUTO_RESTORE
mkdir -p "$LINEY_DATA_DIR" "$LINEY_CONFIG_DIR"
printf '%s\n' '{"fixture":"upstream-only"}' > "$LINEY_DATA_DIR/linejs-session.json"
printf '%s\n' 'upstream-only' > "$LINEY_CONFIG_DIR/call-device-id"
cp -r "$LINEY_DATA_DIR" "$root/data-before"
cp -r "$LINEY_CONFIG_DIR" "$root/config-before"
timeout 45s xvfb-run -a node_modules/.bin/electron . > "$root/smoke.log" 2>&1 || {
  cat "$root/smoke.log" >&2
  exit 1
}
diff -r "$root/data-before" "$LINEY_DATA_DIR"
diff -r "$root/config-before" "$LINEY_CONFIG_DIR"
test ! -e "$root/data/liney-jc-dev/liney.sqlite"
test -d "$root/config/liney-jc-dev"
grep -q '"sandboxed":true' "$root/smoke.log"
grep -q '"updatesDisabled":true' "$root/smoke.log"
grep -q '"channel":"dev"' "$root/smoke.log"
grep 'LINEY_ELECTRON_SMOKE_RESULT=' "$root/smoke.log"
timeout 45s xvfb-run -a node_modules/.bin/electron . --jc-temporary > "$root/temporary.log" 2>&1 || {
  cat "$root/temporary.log" >&2
  exit 1
}
grep -q '"temporary":true' "$root/temporary.log"
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if ! find "$root/run" -name 'liney-jc-temporary-*' -print -quit | grep -q .; then
    echo "Temporary session closed and cleaned"
    exit 0
  fi
  sleep 0.2
done
echo "Temporary session data remains after exit" >&2
exit 1
