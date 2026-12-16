# Liney JC builds and updates

[Liney JC on GitHub](https://github.com/JasonLn0711/Liney-jc) uses `main` for development. See the [version table](../README.md#jc-versions) for user-facing changes and the [build ledger](../electron/jc-releases.json) for package numbers.

## Installation

Use a reviewed JC package and its trusted SHA-256 digest. Follow the [Ubuntu installation steps](JC-AUTOMATION.md#ubuntu-升級) and [migration guide](JC-PHASE-3.md). Keep the original system keyring when moving encrypted data.

The desktop has no update timer, feed provider or install handler. Electron Builder uses `publish: null` and `--publish never`. [Pinned native helpers](../scripts/electron-stage-helpers.mjs) come from the original Liney project at build time. See the [component review](JC-PHASE-3-supply-chain.md).

## LINEJS dependency checks

The [LINEJS update plan](LINEJS_UPSTREAM_AUTOMATION.md) covers version detection, isolated testing, review and recovery. Run `node_modules/.bin/bun scripts/update-linejs-release.ts --check` in a prepared checkout for a read-only comparison with JSR. The check reads the project dependency pin. It does not inspect or update a running desktop.

## GitHub

GitHub Actions remains disabled. The [preview workflow](../.github/workflows/electron-react-preview.yml) targets main. The [release workflow](../.github/workflows/release.yml) checks JC build tags against the package version and targets this repository. LINEJS proposals, the legacy website and star charts have no scheduled or automatic publishing jobs. An automated desktop feed would require a JC signing identity, rollback policy and package verification.

## Branch history

On December 16, 2026, all 22 inherited branch tips matched [Cytech Team’s Liney](https://github.com/Cytech-Team/Liney) by name and commit. Six already belonged to the history of [the JC baseline](https://github.com/JasonLn0711/Liney-jc/commit/401dc1dfc279eb3ee9ac82d4e686df3f6f1da0cc). The other 16 are retained under `archive/` tags. These mark historical development work, including older LINEJS versions and experimental native interfaces.

To inspect a former branch or restore it locally, use its original name after `archive/`. For example,

```sh
git fetch origin 'refs/tags/archive/*:refs/tags/archive/*'
git tag --list 'archive/*'
git log -1 archive/fix/qr-login-rpc-lifecycle
git switch -c fix/qr-login-rpc-lifecycle archive/fix/qr-login-rpc-lifecycle
```
