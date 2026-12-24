# Liney JC builds and updates

[Liney JC on GitHub](https://github.com/JasonLn0711/Liney-jc) uses `main` for development. See the [version table](../README.md#jc-versions) for user-facing changes and the [build ledger](../electron/jc-releases.json) for package numbers.

## Download location on main

Automatic downloads and the Save As dialog now use `liney-jc-downloads` inside the system download directory. On a default Ubuntu desktop, look in `~/Downloads/liney-jc-downloads/`. Save As lets you choose a different location. If the subfolder is unavailable or is a symbolic link, Liney JC uses the parent download directory. Existing files stay in place when you upgrade.

This change follows v1.14.2. See the [folder selection logic](../electron/download-paths.mjs) and [path tests](../electron/download-paths.test.ts).

<a id="local-jc-1161"></a>

## v1.16.1 local Preview

Ubuntu amd64 build `1.3.25-jc.21` fixes [copying after a long drag](JC-AUTOMATION.md#long-drag). The [upgrade check](../scripts/jc-upgrade-check.py) preserved drafts through jc.20 → jc.21 → jc.20 → jc.21 in a disposable profile. The [downloadable Preview](#v1141-preview) remains v1.14.2. This patch has no public DEB or signed feed entry.

<a id="local-jc-116"></a>

## v1.16.0 local Preview

Ubuntu amd64 build `1.3.25-jc.20` adds [Ctrl+C for preview media](JC-1.16.md#media-copy) to [jc.19](#local-jc-115). The [upgrade check](../scripts/jc-upgrade-check.py) used a disposable profile to verify jc.19 → jc.20 → jc.19 → jc.20, including saved drafts. The [switch supervisor](../scripts/jc-switch.py) verifies the database snapshot before restarting and retains two managed snapshots.

The [downloadable Preview](#v1141-preview) remains v1.14.2. The v1.16.0 source on `main` has no public DEB or signed feed entry.

<a id="local-jc-115"></a>

## v1.15.0 local Preview

The [four chat shortcuts, quoted replies and reactions](JC-1.15.md) are in local build `1.3.25-jc.19` for Ubuntu amd64. It includes the download folder change above. The [v1.14.2 package](#v1141-preview) remains the downloadable Preview. The local build has no public package or signed update feed.

The [upgrade and rollback check](../scripts/jc-upgrade-check.py) exercised jc.18 → jc.19 → jc.18 → jc.19 with a disposable profile. The [switch supervisor](../scripts/jc-switch.py) verifies a database snapshot before changing the active version. Retain the original keyring and use the [recovery guide](JC-1.14.md) if a switch is interrupted.

## Installation

Use a reviewed JC package and its trusted SHA-256 digest. Follow the [Ubuntu installation steps](JC-AUTOMATION.md#ubuntu-升級) and [migration guide](JC-PHASE-3.md). Keep the original system keyring when moving encrypted data.

<a id="v1141-preview"></a>

## v1.14.2 Preview

Download the [Ubuntu amd64 Preview DEB and checksum](https://github.com/JasonLn0711/Liney-jc/releases/tag/v1.3.25-jc.18). Use the source at tag `v1.3.25-jc.18` for the installer. Quit Liney JC after pending sends finish. From that source directory, run the following with the downloaded files in the same directory.

```sh
deb=LineyJC-Electron-Preview-1.3.25-jc.18-amd64.deb
sha256sum -c "$deb.sha256" &&
python3 scripts/jc-install-preview.py "$deb" "$(cut -d' ' -f1 "$deb.sha256")" &&
systemctl --user daemon-reload
```

Open Liney JC from the applications menu. The installer refreshes existing managed services and keeps pre-login operation optional. A checksum verifies the file against the published digest. This manual Preview has no signed update feed.

## v1.14.0 Preview

The user-local Linux Preview follows `~/.local/opt/liney-jc-current`. Install the first updater-capable build manually with [the Preview installer](../scripts/jc-install-preview.py). Older builds cannot discover it. The signed public feed is pending. Development, temporary, system-managed, standalone and headless sessions do not install updates through this path.

Open **Settings → About** or **Software updates** on the sign-in screen. A startup check runs after the first window appears. Periodic checks run every six hours, with a retry after resume or reconnection when due. Both checks can be disabled. Automatic download starts off. The desktop asks before installing a specific release. A scheduled restart downloads and verifies that release again. If interrupted, check its status before approving another attempt.

The updater keeps your existing profile, credential namespace and system keyring. **Only the latest two managed database backups are retained. Older snapshots are deleted after a verified copy succeeds.** These snapshots require the original keyring. They do not replace an independent backup of your settings and keys.

[Original proposal in Traditional Chinese](JC-1.14-PLAN.md) · [Implementation and checks](JC-1.14.md) · [LINEJS plan](LINEJS_UPSTREAM_AUTOMATION.md)

## LINEJS dependency checks

Run `node_modules/.bin/bun scripts/update-linejs-release.ts --check` for a read-only comparison against the stable JSR version. The [review workflow](../.github/workflows/linejs-auto-update.yml) declares a six-hour schedule with read-only repository access. A newer version triggers an isolated candidate build. A maintainer must review the dependency changes, source pins, both lockfiles, compatibility and protocol tests before signing a complete desktop package. Clients never install LINEJS separately.

## GitHub

Repository Actions were disabled at the December 18 check. The [preview workflow](../.github/workflows/electron-react-preview.yml) and [release workflow](../.github/workflows/release.yml) now run the supervisor recovery check when enabled. Publishing the signed feed requires separate authorization and a reviewed native package. A Git tag or commit alone cannot trigger a desktop installation.

## Branch history

On December 16, 2026, all 22 inherited branch tips matched [Cytech Team’s Liney](https://github.com/Cytech-Team/Liney) by name and commit. Six already belonged to the history of [the JC baseline](https://github.com/JasonLn0711/Liney-jc/commit/401dc1dfc279eb3ee9ac82d4e686df3f6f1da0cc). The other 16 are retained under `archive/` tags. These mark historical development work, including older LINEJS versions and experimental native interfaces.

To inspect a former branch or restore it locally, use its original name after `archive/`. For example,

```sh
git fetch origin 'refs/tags/archive/*:refs/tags/archive/*'
git tag --list 'archive/*'
git log -1 archive/fix/qr-login-rpc-lifecycle
git switch -c fix/qr-login-rpc-lifecycle archive/fix/qr-login-rpc-lifecycle
```
