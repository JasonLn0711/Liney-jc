# Linux Packaging

Liney JC is packaged with Electron Builder. The desktop shell is Electron; no separate Rust desktop-shell build is involved.

## Build packages

```sh
bun install --frozen-lockfile
npm run electron:build:appimage
# AppImage, DEB and RPM
npm run electron:build
```

Artifacts are written to `release-electron/`. Native helpers are staged and SHA-256 verified by `scripts/electron-stage-helpers.mjs`.

## Flatpak

Flatpak is built from the Electron DEB; it does not use the retired Tauri bundle.

```sh
npm run build:deb
npm run build:flatpak
```

Install the resulting `release-electron/LineyJC-Electron-Preview-<version>-x86_64.flatpak` with:

```sh
flatpak install --user ./release-electron/LineyJC-Electron-Preview-<version>-x86_64.flatpak
flatpak run io.github.jasonln0711.LineyJC
```

The build requires `flatpak`, `flatpak-builder`, and the Flathub GNOME 50 runtime/SDK. The Flatpak application ID is `io.github.jasonln0711.LineyJC`; the bundle uses the `preview` branch. The manifest grants network, desktop/audio, Secret Service, StatusNotifier, and PipeWire portal access; it does not grant unrestricted host filesystem access.
