#!/bin/sh
# Private bus and home, never the desktop session's Secret Service.
set -eu
umask 077
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
env -i PATH="$PWD/node_modules/.bin:$PATH" HOME="$root" XDG_RUNTIME_DIR="$root" \
  XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" \
  dbus-run-session -- sh -eu <<'ISOLATED'
printf '%s' "synthetic-test-only" | gnome-keyring-daemon --unlock --components=secrets >/dev/null
gnome-keyring-daemon --start --components=secrets >/dev/null
bun scripts/jc-wallet-smoke.ts
node scripts/jc-stream-smoke.mjs
ISOLATED
