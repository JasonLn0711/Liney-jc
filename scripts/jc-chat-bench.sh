#!/bin/sh
set -eu
umask 077
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
source_dir=$(realpath -- "$1")
shift
script=jc-chat-bench.mjs
runs="1 2 3"
if [ "${1:-}" = "--media-copy" ]; then
  script=jc-media-copy-check.mjs
  runs=1
  set -- --lang=en-US
fi
if [ "${1:-}" = "--actions" ]; then
  runs=1
  set -- --actions --lang=en-US
fi
for i in $runs; do
  env -i PATH="$PATH" HOME="$root" XDG_RUNTIME_DIR="$root" XDG_DATA_HOME="$root/data" \
    XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=$root/no-bus" \
    timeout 25s xvfb-run -a "$source_dir/node_modules/electron/dist/electron" \
      "$PWD/scripts/$script" "$source_dir" "$@"
done
