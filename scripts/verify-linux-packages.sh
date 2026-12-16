#!/usr/bin/env bash
set -euo pipefail

OUTPUT_DIR="$(realpath "${1:-release-electron}")"
VERSION="$(node -p 'require("./package.json").version')"
PACKAGE_VERSION="${VERSION//-/\~}"
CHANNEL="${LINEY_RELEASE_CHANNEL:-preview}"
if [[ "$CHANNEL" == "stable" ]]; then
  ARTIFACT_PREFIX="LineyJC"
  DESKTOP_ID="io.github.jasonln0711.LineyJC"
  PACKAGE_NAME="liney-jc"
  INSTALL_DIR="LineyJC"
  EXECUTABLE="liney-jc"
else
  ARTIFACT_PREFIX="LineyJC-Electron-Preview"
  DESKTOP_ID="io.github.jasonln0711.LineyJC.Preview"
  PACKAGE_NAME="liney-jc-preview"
  INSTALL_DIR="LineyJCPreview"
  EXECUTABLE="liney-jc-preview"
fi
APP_ROOT="/opt/${INSTALL_DIR}"
DESKTOP_EXEC="Exec=${APP_ROOT}/${EXECUTABLE} %U"
APPIMAGE="$OUTPUT_DIR/${ARTIFACT_PREFIX}-${VERSION}-x86_64.AppImage"
DEB="$OUTPUT_DIR/${ARTIFACT_PREFIX}-${VERSION}-amd64.deb"
RPM="$OUTPUT_DIR/${ARTIFACT_PREFIX}-${VERSION}-x86_64.rpm"

for tool in file dpkg-deb rpm rpm2cpio cpio xvfb-run xdotool timeout ldd; do
  command -v "$tool" >/dev/null || {
    echo "Missing required package verification tool: $tool" >&2
    exit 1
  }
done

for artifact in "$APPIMAGE" "$DEB" "$RPM"; do
  test -s "$artifact"
  file "$artifact"
done

PACKAGE_ROOT="$(mktemp -d)"
trap 'rm -rf "$PACKAGE_ROOT"' EXIT

# Validate package metadata without relying on a host RPM database.
[[ "$(dpkg-deb --field "$DEB" Package)" == "$PACKAGE_NAME" ]]
[[ "$(dpkg-deb --field "$DEB" Version)" == "$PACKAGE_VERSION" ]]
[[ "$(dpkg-deb --field "$DEB" Architecture)" == "amd64" ]]
mkdir -p "$PACKAGE_ROOT/rpmdb"
rpm --dbpath "$PACKAGE_ROOT/rpmdb" --initdb
RPM_ID="$(rpm --dbpath "$PACKAGE_ROOT/rpmdb" -qp --queryformat '%{VERSION} %{ARCH}' "$RPM")"
[[ "$RPM_ID" == "${PACKAGE_VERSION} x86_64" ]]
rpm --dbpath "$PACKAGE_ROOT/rpmdb" -qpl "$RPM" > "$PACKAGE_ROOT/rpm-files.txt"
grep -Fqx "${APP_ROOT}/${EXECUTABLE}" "$PACKAGE_ROOT/rpm-files.txt"
dpkg-deb --extract "$DEB" "$PACKAGE_ROOT/deb"
DEB_APP="$PACKAGE_ROOT/deb${APP_ROOT}/${EXECUTABLE}"
test -x "$DEB_APP"
test -z "$(find "$PACKAGE_ROOT/deb${APP_ROOT}" -type f -perm /022 -print -quit)"
test -s "$PACKAGE_ROOT/deb${APP_ROOT}/resources/app.asar"
test -x "$PACKAGE_ROOT/deb${APP_ROOT}/resources/app.asar.unpacked/electron/native/liney-media"
DESKTOP_FILE="$PACKAGE_ROOT/deb/usr/share/applications/${DESKTOP_ID}.desktop"
grep -Fqx "$DESKTOP_EXEC" "$DESKTOP_FILE" \
  || grep -Fqx "Exec=\"${APP_ROOT}/${EXECUTABLE}\" %U" "$DESKTOP_FILE"

mkdir -p "$PACKAGE_ROOT/rpm"
rpm2cpio "$RPM" | (cd "$PACKAGE_ROOT/rpm" && cpio -idm --quiet)
RPM_APP="$PACKAGE_ROOT/rpm${APP_ROOT}/${EXECUTABLE}"
test -x "$RPM_APP"
test -s "$PACKAGE_ROOT/rpm${APP_ROOT}/resources/app.asar"

for payload in deb rpm; do
  NATIVE="$PACKAGE_ROOT/$payload${APP_ROOT}/resources/app.asar.unpacked/electron/native"
  for helper in jc-wallet liney-media liney-audio liney-screen liney-screen-wayland liney-screen-x11; do
    test -x "$NATIVE/$helper"
    ldd "$NATIVE/$helper" > "$PACKAGE_ROOT/${payload}-${helper}.ldd" 2>&1
    ! grep -q 'not found' "$PACKAGE_ROOT/${payload}-${helper}.ldd"
  done
done

run_smoke() {
  local label="$1"
  local logfile="$PACKAGE_ROOT/${label}.log"
  shift
  local data_dir="$PACKAGE_ROOT/data-${label}"
  mkdir -m 700 "$data_dir"

  echo "=== Smoke test: ${label} ==="
  set +e
  LINEY_JC_TEST_ROOT="$data_dir" \
    LINEY_DISABLE_AUTO_RESTORE=1 \
    LINEY_ELECTRON_SMOKE=1 \
    timeout -k 2s 60s xvfb-run -a --server-args='-screen 0 1280x800x24' \
      env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET "$@" --ozone-platform=x11 >"$logfile" 2>&1
  local status=$?
  set -e
  cat "$logfile"
  if [[ "$status" -ne 0 ]]; then
    echo "${label} smoke test exited with status ${status}" >&2
    return "$status"
  fi

  for marker in \
    '"sandboxed":true' \
    '"authDialog":true' \
    '"logoLoaded":true' \
    '"menuHidden":true' \
    '"nativeEditMenu":true' \
    '"selectAll":true' \
    '"copy":true' \
    '"cut":true' \
    '"paste":true' \
    '"nativeHelpers":6' \
    '"cspViolations":0' \
    '"enginePong":true'; do
    grep -Fq "$marker" "$logfile" || {
      echo "${label} smoke test did not report ${marker}" >&2
      return 1
    }
  done
}

# Extract the AppImage without requiring FUSE, then smoke-test its real binary.
mkdir -p "$PACKAGE_ROOT/appimage"
(
  cd "$PACKAGE_ROOT/appimage"
  "$APPIMAGE" --appimage-extract >/dev/null
)
launcher="$PACKAGE_ROOT/appimage/squashfs-root/AppRun"
test -x "$launcher"
if grep -Eq -- '--(no-sandbox|disable-setuid-sandbox|disable-gpu-sandbox)' "$launcher"; then
  echo "AppImage launcher attempts to disable Chromium isolation" >&2
  exit 1
fi
run_smoke appimage "$launcher"

# Exercise the executable and resources from the actual DEB archive without
# installing anything into the CI runner.
run_smoke deb "$DEB_APP"

# Extract the RPM payload without installing it into the CI runner.
run_smoke rpm "$RPM_APP"

echo "All AppImage, DEB and RPM package checks passed for ${VERSION} (${CHANNEL})."
