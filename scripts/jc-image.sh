#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p electron/native
target=$(mktemp electron/native/.image-XXXXXX)
trap 'rm -f "$target"' EXIT
cc -std=c11 -O2 -Wall -Wextra -Werror -fPIE -pie -fstack-protector-strong -D_FORTIFY_SOURCE=2 \
  -Wl,-z,relro,-z,now,-z,noexecstack native/jc-image.c -o "$target" -lpng -ljpeg -lz -lseccomp
chmod 755 "$target"
"$target" --check
mv "$target" electron/native/jc-image
sha256sum electron/native/jc-image
