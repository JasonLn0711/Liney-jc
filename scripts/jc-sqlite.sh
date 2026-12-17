#!/bin/sh
# Build just the SQLite3MC amalgamation. No npm install hooks or prebuilt add-ons.
set -eu
cd "$(dirname "$0")/.."
base=.cache/electron-native
mkdir -p "$base" electron/native
archive=better-sqlite3-multiple-ciphers-13.2.0.tgz
digest=dba57692448288c8fbab8a31c055e1aecd3f72d6bd88e4e571237e4b77e269ab
work=$(mktemp -d "$base/jc-compile.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
if ! test -f "$base/$archive"; then
  curl -fsSL --proto '=https' --proto-redir '=https' -o "$work/download" \
    "https://registry.npmjs.org/better-sqlite3-multiple-ciphers/-/$archive"
  echo "$digest  $work/download" | sha256sum -c -
  mv "$work/download" "$base/$archive"
fi
echo "$digest  $base/$archive" | sha256sum -c -
tar -xzf "$base/$archive" -C "$work" package/deps/sqlite3/sqlite3.c package/deps/sqlite3/sqlite3.h package/LICENSE
src="$work/package/deps/sqlite3"
flags="-O2 -fPIC -fvisibility=hidden -fstack-protector-strong -D_FORTIFY_SOURCE=2"
obj="$work/sqlite.o"
cc $flags -DSQLITE_OMIT_LOAD_EXTENSION -DSQLITE_TEMP_STORE=3 -DSQLITE_THREADSAFE=1 \
    -DSQLITE_USE_URI=0 -DSQLITE_TRUSTED_SCHEMA=0 -DSQLITE_DEFAULT_MEMSTATUS=0 \
    -c "$src/sqlite3.c" -o "$work/sqlite.o"
if [ -z "${NODE_INCLUDE:-}" ]; then
  NODE_INCLUDE="$(dirname "$(command -v node)")/../include/node"
  test -f "$NODE_INCLUDE/node_api.h" || NODE_INCLUDE=/usr/include/node
fi
c++ -std=c++17 $flags -Wall -Werror -shared -I"$src" -I"${NODE_INCLUDE:-/usr/include/node}" \
  native/jc-sqlite.cc "$obj" -Wl,-Bsymbolic,-z,relro,-z,now,-z,noexecstack -lpthread -lm -ldl \
  -o "$work/jc-sqlite.node"
mv "$work/jc-sqlite.node" electron/native/
cp "$work/package/LICENSE" electron/native/SQLite3MC-LICENSE.txt
chmod go-w electron/native/jc-sqlite.node
sha256sum electron/native/jc-sqlite.node
node scripts/jc-integrity.mjs --seal
