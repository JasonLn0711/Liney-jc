# Liney JC update policy

JC 1.3.25-jc.1 uses manually reviewed builds. The desktop process has no update
timer, feed provider or install handler. The About panel displays the current
version and channel. The check, download and install commands reject requests.
Inherited upstream update variables are ignored. Electron Builder uses
`publish: null` and `--publish never`.

Keep GitHub Actions disabled during Phase 1. Any future feed needs a separately
reviewed JC signing identity, a rollback policy and package verification tests.
The pinned helper download in `scripts/electron-stage-helpers.mjs` is a build
dependency and still comes from upstream. See [Phase 1](JC-PHASE-1.md).
