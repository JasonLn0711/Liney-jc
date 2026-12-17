#!/bin/sh
set -eu
[ "$(uname -s)" = "Linux" ] || exit 0
printf 'Liney Electron build prerequisites\n'
fail=0
for command_name in node npm bun file patchelf cc c++ pkg-config curl sha256sum readelf tar; do
  if command -v "$command_name" >/dev/null 2>&1; then printf '  ✓ %s\n' "$command_name"; else printf '  ✗ %s\n' "$command_name" >&2; fail=1; fi
done
if ! pkg-config --exists libsecret-1 && ! PKG_CONFIG_PATH="$PWD/.cache/electron-native/noble-libsecret" pkg-config --exists libsecret-1; then
  printf '  Missing libsecret-1 headers (Ubuntu: libsecret-1-dev)\n' >&2
  fail=1
fi
if ! test -f "${NODE_INCLUDE:-/usr/include/node}/node_api.h"; then
  echo "Missing Node-API headers. Set NODE_INCLUDE or install libnode-dev." >&2
  fail=1
fi
if ! printf '#include <stdio.h>\n#include <png.h>\n#include <jpeglib.h>\n#include <zlib.h>\n#include <seccomp.h>\n' | cc -x c -fsyntax-only -; then
  echo "Missing image helper headers. Install libpng-dev libjpeg-dev zlib1g-dev libseccomp-dev." >&2
  fail=1
fi
if [ "$fail" -ne 0 ]; then exit 1; fi
printf '\nElectron bundles Chromium; no system web engine development package is required.\n'
