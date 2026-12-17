#!/bin/sh
# Isolated launcher, failure and rollback checks. Use only a trusted build.
set -eu
cd "$(dirname "$0")/.."
umask 077
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
export HOME="$root/home space" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config"
export PATH="$HOME/.local/bin:$(dirname "$(command -v node)"):/usr/bin:/bin"
mkdir -p "$HOME/.local/bin" "$XDG_DATA_HOME/liney-jc-preview"
printf 'fixture' > "$XDG_DATA_HOME/liney-jc-preview/keep"
printf 'existing' > "$HOME/.local/bin/liney"
install_preview() { python3 scripts/jc-install-preview.py "$@"; }
if install_preview "$1" "$(printf '%064d' 0)" 2>/dev/null; then exit 1; fi
test ! -e "$HOME/.local/opt/liney-jc-current"
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$root/test.pem"
openssl pkey -in "$root/test.pem" -pubout -out "$root/test.pub"
package="$root/$(basename "$1")"
ln -s "$(realpath "$1")" "$package"
printf '%s  %s\n' "$2" "$(basename "$1")" > "$package.sha256"
openssl dgst -sha256 -sign "$root/test.pem" -out "$package.sha256.sig" "$package.sha256"
install_preview "$package" --trusted-key "$root/test.pub" --install-cli --json
printf 'changed' >> "$package.sha256"
if install_preview "$package" --trusted-key "$root/test.pub" 2>/dev/null; then exit 1; fi
install_preview "$1" "$2" --install-cli --no-progress
test "$(cat "$HOME/.local/bin/liney")" = existing
(cd / && liney-jc --version --json) | grep -q '"api":1'
if PATH=/nonexistent "$HOME/.local/bin/liney-jc" doctor --json > "$root/missing"; then exit 1; else test "$?" = 3; fi
grep -q INSTALL_NODE "$root/missing"
install_preview --remove-cli
test ! -L "$HOME/.local/bin/liney-jc"
test "$(cat "$HOME/.local/bin/liney")" = existing
printf '#!/bin/sh\nexit 1\n' > "$HOME/.local/bin/update-desktop-database"
chmod 700 "$HOME/.local/bin/update-desktop-database"
if install_preview "$1" "$2" --install-cli 2>"$root/error"; then exit 1; fi
grep -q 'Restoring previous' "$root/error"
test ! -L "$HOME/.local/bin/liney-jc"
test "$(cat "$XDG_DATA_HOME/liney-jc-preview/keep")" = fixture
install_preview --check
echo "CLI install, conflict, repeat, removal, Node absence, rollback and profile marker passed"
