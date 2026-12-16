# Liney JC development isolation

Version 1.3.25-jc.1 · 2026-12-15 · upstream source baseline fda5aa5789446675528ec0c8093ccf5b1c4f0122

This private derivative of [Liney](https://github.com/Cytech-Team/Liney) retains the [TLL-1.1 license](../LICENSE) and Cytech Team Development attribution. Phase 1 covers independent operation with synthetic test data. Use the login screen as the stopping point until credential storage and the packaged sandbox pass the next security review.

## Implementation and checks

| Order | Change | Acceptance check |
| --- | --- | --- |
| 1 | Give JC its own package, desktop launcher, autostart entry and application ID. | Verify DEB package, executable and desktop entry paths. Confirm the Flatpak manifest ID differs from upstream. |
| 2 | Resolve the profile once before the instance lock and pass it to the engine worker. | Start each channel with upstream variables set. Check the JC database and configuration directory. |
| 3 | Isolate keyring items, fallback files, the call device ID and diagnostic logs. | Verify the namespace with the mock wallet. Check that old profile fixtures survive startup untouched. |
| 4 | Remove runtime feed selection, update timers and install commands. | Verify the managed update state and absence of packaged app-update.yml. |
| 5 | Exercise the login screen, bridge and engine with automatic restore enabled. | Require the login dialog, engine pong, all five staged helpers and zero CSP violations. |

## Profiles

| Channel | Directory under XDG data and config roots | Credential namespace | Linux executable |
| --- | --- | --- | --- |
| Development | liney-jc-dev | liney-jc-dev | local Electron |
| Preview | liney-jc-preview | liney-jc-preview | liney-jc-preview |
| Stable | liney-jc | liney-jc | liney-jc |
| Standalone RPC | liney-jc-engine, configuration under its config subdirectory | liney-jc-engine | Bun |

The desktop IDs are `io.github.jasonln0711.LineyJC` and `io.github.jasonln0711.LineyJC.Preview`. Flatpak uses the JC ID with stable and preview branches. The stable channel name describes the package layout. Security approval is pending.

The default roots are `~/.local/share` and `~/.config`. A private `LINEY_JC_TEST_ROOT` redirects data and configuration into a disposable parent and adds a path-derived suffix to wallet names. Original Liney data, config and credential override variables are ignored. Keep each profile on its own directory. Profile separation guards against accidental reuse. Processes running as the same OS user may still access each other's files.

## Reproduce the checks

Use Node 22 or later, Bun 1.4.4, file, patchelf, Xvfb and a working Linux Chromium sandbox. On a fresh checkout, install the frozen dependencies, then initialize only the local tools needed for development.

```sh
bun install --frozen-lockfile --ignore-scripts
node node_modules/bun/install.js
node node_modules/electron/install.js
npm run doctor
npm run electron:helpers
npm run verify:release
npm run electron:smoke
```

The helper stage downloads a pinned upstream archive and verifies SHA-256. Review that dependency separately before trusting a production release. The release verification command builds local assets and runs the tests. It does not publish a package.

The smoke test uses a temporary XDG tree, a disconnected session bus and synthetic legacy files. It runs under Xvfb, skips native keyboard input and exits automatically. For interactive inspection use `npm run dev` after building. For local Vite development only, use `LINEY_JC_DEV_URL=http://localhost:5173` with a trusted local server.

## Ubuntu 24.04 validation

The development host required a sandbox helper. The ignored Electron dependency directory uses a symlink to the system-managed, root-owned VS Code helper at `/usr/share/code/chrome-sandbox`. The bundled helper was retained as `chrome-sandbox.original`. Reinstalling dependencies may replace this local adjustment. The same substitution applies only to temporary extracted DEB test copies. Keep sandboxing enabled. The local patchelf binary came from the Ubuntu noble package 0.18.0-1.1build1.

The full suite passed 501 tests across 102 files with 4,309 assertions. Lint reported 17 warnings and zero errors. The synthetic profile check monitored four original profile names under each of the data, configuration, cache and state roots with Linux inotify. Development, extracted preview and extracted stable each started with a fresh set of 16 fixtures. No access events were recorded. The two DEBs passed package name, desktop entry, update metadata and application file permission checks. Flatpak received static manifest checks only. RPM and AppImage still need builds. Wallet tests use a simulated backend. The normal user keyring, real account login and message exchange require separate validation.

## Rollback and next decision

Quit JC and return to the original application using its existing desktop entry. Keep JC profiles separate. Review any JC data before deleting it. No upstream profile migration is part of Phase 1.

Keep automatic publication disabled. Before using a real account, review E2EE key handling, encrypted fallback key custody, dependencies, Flatpak sandboxing and native helper provenance. See the [update policy](UPDATE_FEED.md).
