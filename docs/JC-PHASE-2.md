# Liney JC Phase 2 — Ubuntu 24.04 security and usability

**Decision on 2026-12-15** · Keep 1.3.25-jc.2 in private testing. The local build protects the LINEJS session, keeps daily chat interactions free of wallet prompts and separates sign-out from data deletion. The desktop tests below used synthetic profiles. Keep the original Liney installation and data intact until the account and desktop checks at the end pass.

This work belongs to Liney JC. It builds on the [Phase 1 isolation work](JC-PHASE-1.md) in the working tree based on `fda5aa5`. The Git commit alone does not reproduce either local build. Existing CI publication and automatic app updates remain disabled.

## Implementation and acceptance

| Stage | What changed | Verification and next condition |
| --- | --- | --- |
| 2.0 Baseline | Retained Phase 1 inputs and built comparable test harnesses for the production React bundle and the Electron worker. | [Three runs per build and scenario](JC-PHASE-2-bench.json) with file hashes and the local measurement definitions below. |
| 2.1 Session protection | [JC wallet](../native/jc-wallet.c) and [engine storage](../engine/secure-storage.ts) protect access and refresh tokens, group and personal E2EE keys and future LINEJS fields together. | Real, private GNOME keyring with a synthetic key. Write, reopen, other namespace, lock, unlock after daemon restart and sign-out passed. Damaged files, missing keys, interrupted cleanup and migration have automated tests. |
| 2.2 Sign-in | [Login UI](../src/App.tsx) offers retry, temporary use or quit when storage cannot be opened. An unlocked wallet enables the ordinary sign-in screen. | Traditional Chinese screens rendered in Electron. Existing valid sessions follow the restore path. A real LINE token rotation and QR challenge still need an account test. |
| 2.3 Renderer | [Main process](../electron/main.mjs) enables the sandbox. [Preload](../electron/preload.cjs) exposes no bridge without a positive sandbox signal. Stable and preview Flatpak launchers use Zypak. | Runtime reports and package limitations are below. The AppImage generator has a [pinned patch](../patches/app-builder-lib@26.18.0.patch) to remove an automatic sandbox downgrade. Test the generated launcher on every builder upgrade. |
| 2.4 Supply chain | Electron 45.1.0 → 45.7.0. Removed unused direct WebSocket, Thrift and updater dependencies. The pinned LINEJS 3.6.14 dependency resolves Thrift 0.25.0 and ws 8.23.2. Builder dependencies have explicit overrides in [package.json](../package.json). | Both lockfiles updated. Audit results and registry gaps are below. Review the five inherited binaries independently before daily adoption. |
| 2.5 Data controls | [SQLite history handling](../engine/database.ts) clears previews, pending sends, message and related rows, compacts and checks the WAL checkpoint. [Profile controls](../electron/privacy.mjs) limit reset to the current channel. | Database and WAL sentinel, saved history after logout, channel isolation, symlink replacement, cancelled and confirmed reset, and post-exit cleanup passed with fixtures. |
| 2.6 Privacy | Advanced settings offer optional notification redaction and a five-minute desktop idle lock. The control explicitly says it affects the entire desktop. | Simulated active, locked, unsupported and failed desktop services tested. Confirm real screen protection, notifications and unlock behavior on each target desktop. |
| 2.7 Acceptance | Combined regression, audit, desktop and packaging checks. | Local engineering checks passed as scoped below. Hold the daily-use decision for the human checks. |

## What the user controls

| Choice | Effect | What remains |
| --- | --- | --- |
| Daily | The desktop keyring holds a random 32-byte key. The engine retrieves it on open and keeps it in memory during use. Ordinary message reads do not invoke the keyring. | Encrypted session, SQLite history and media cache survive normal restarts. |
| Temporary | Starts a fresh random profile. Login keys stay in memory. SQLite, Chromium and media can write temporary files while running. | Normal exit removes the temporary directory. Separate downloads and files saved outside the profile remain. A forced stop or power loss can leave remnants. |
| Privacy mode | Always hides notification content and avatars. Requests the desktop lock after five idle minutes, checked every five seconds. Enabling requires a supported desktop screen service. | The desktop controls unlock authentication. The engine can stay signed in. This mode has no independent PIN and does not encrypt history. |
| Sign out | Cancels sync and authentication, removes the local session and key and stops serving the previous account's cached chats. | Local history and cached media remain. It can take another mobile key import to read older encrypted content. |
| Clear history | Confirms deletion of the current account's local history, pending sends and shared media cache. New sync events can repopulate data. | Keeps the account signed in and preserves server messages, other accounts' database rows and files saved elsewhere. |
| Reset | A native confirmation defaults to Cancel. Delete and quit removes every local account in this JC channel, keys, settings, autostart, databases and caches. | Other channels, upstream Liney, separately saved files and server data remain. No recovery from the affected profile is promised. |

In daily mode the notification path checks desktop state before showing a preview. A locked or undetectable desktop receives a generic notice. Use an OS lock that requires authentication. Notification history already stored by the desktop is outside the app's control.

## Storage and recovery

The existing media helper accepted its original item kinds and rejected the JC namespace in an isolated GNOME test. JC now uses its own [libsecret](https://gnome.pages.gitlab.gnome.org/libsecret/) schema, one profile attribute per channel, and a pipe for the key. It never tries unqualified upstream wallet names. Profile directories and files use private permissions. The worker encrypts a single snapshot with AES-256-GCM, a fresh 12-byte nonce, a 16-byte tag and profile-bound authenticated data. It reads the encrypted stage back before replacement. A missing or invalid key prevents opening the vault.

### Recovery

1. If the wallet is locked, unlock the desktop keyring and select **Retry**. With no Secret Service, choose **Use temporarily** or quit. The ordinary profile stays separate.
2. For a failed migration, keep the original JC data and configuration together. Old JC token files, session JSON and the paired fallback files can be imported. Unmigrated older files can still contain readable material. Do not delete them or create a replacement key manually. Repair the wallet or permissions and retry. A damaged vault needs the matching backup and key or an explicit reset.
3. If wallet removal fails, a pending-sign-out marker prevents normal restore until cleanup can be retried. Unlock the wallet and retry. A failed cleanup can be partial.
4. To stop using JC, quit it and open the original client using its existing launcher. Keep the JC profile separate. Phase 1 cannot open a Phase 2 encrypted session.

The session protection covers LINEJS state. SQLite history, media, exported files, a compromised desktop session, process memory, backups and forensic recovery from storage are separate risks. Use device encryption and normal desktop account protection. The tests verify logical removal and specific sentinel bytes. They do not establish physical erasure.

## Local usability results

Study `jc-ubuntu-ux-20261215` used Ubuntu 24.04.5 x86_64, Xvfb, Node 24.18.1 and Bun 1.4.4. Both builds used their own Electron version and the same scripts. Each cell is the median of three runs. The thresholds are proposed engineering checks. The sample is too small to infer a speed improvement.

| Measure | Phase 1 | Phase 2 | Proposed target |
| --- | ---: | ---: | ---: |
| Fresh process to login control | 165 ms | 159 ms | ≤ 3 s |
| Login control and worker ping | 284 ms | 273 ms | ≤ 3 s |
| Idle CPU, one core = 100% | 0.4% | 0.4% | ≤ 2% |
| Summed working set | 593.4 MiB | 606.9 MiB | ≤ 10% growth, observed +2.3% |
| Switch to second chat | 115 ms | 115 ms | ≤ 150 ms |
| Text insertion to enabled send button | 17 ms | 17 ms | ≤ 50 ms |
| Send click to local echo | 34 ms | 33 ms | ≤ 100 ms |
| Synthetic incoming event to visible message | 35 ms | 35 ms | ≤ 200 ms |
| Programmatic scroll | 60 fps | 60 fps | Around 60 fps |

[Startup](../scripts/jc-bench.py) uses fresh profiles, a disconnected session bus and the application worker. It times Electron process uptime through an enabled login control and the next frame, then confirms a worker ping. It allows two seconds to settle before sampling CPU ticks for five seconds and summing Electron working sets, which can double-count shared pages. The filesystem cache was not flushed. These runs do not represent a large signed-in database.

[Chat tests](../scripts/jc-chat-bench.mjs) run the built React UI and preload against a synthetic IPC transport. HTTP and WebSocket traffic is blocked. The fixture has 20 chats and 100 messages per requested chat. The script waits for rendered rows, inserts Traditional Chinese text, clicks send, injects one message and scrolls for 60 animation frames. Input excludes physical keyboard and IME time. Message timings exclude LINE network delivery and ACK. The local scenarios have execution status `LIVE_FULL_COMPLETED` for their stated targets. Live account performance and human acceptance remain unmeasured.

## Regression and package evidence

`npm run security:verify` passed against the local build with the required Ubuntu development headers available. The complete test run reported 502 passing tests in 103 files, 4,510 assertions and zero failures. The focused suites repeat selected tests. Lint reported 17 warnings and zero errors. The normal TypeScript frontend build passed. An additional strict engine check with an ad hoc compiler configuration produced 48 diagnostics on each version, with the same messages after removing source positions. The engine build bundles TypeScript without enforcing that separate check.

The storage tests use no personal LINE account. During initial test development the RPC fixture attempted session restoration with its synthetic token and received an authentication failure. The final RPC fixture signs out before reconnecting. It verifies that the signed-out RPC cannot read the previous account's cached messages and that history is still in SQLite. The profile test runs a scratch copy of the app with a private bus and replaces the native dialog response only in that copy. It checks cancel and confirmation, including Chromium writes after exit. Notification and idle tests simulate the service. The local GNOME status query returned a valid response. No test intentionally locked the user's desktop.

### Sandbox and builds

- The smoke checks require the login view, bridge, six helpers, worker response and zero observed CSP violations. They check [Electron's renderer sandbox indicator](https://www.electronjs.org/docs/latest/api/process) in the preload and reject an absent or false value. This signal describes the renderer, not the privileges of the main process, worker or native helpers.
- Ubuntu 24 restricted the unpacked Chromium sandbox. For local development and disposable copies of the extracted DEB, RPM and AppImage, tests used the existing root-owned sandbox helper from `/usr/share/code/chrome-sandbox`. The shipped packages contain their own helper. No system setting or helper permissions were changed. The native checks included select all, copy, cut and paste with X11 input. The AppImage check starts its extracted **AppRun** after inspecting it for sandbox-disabling flags. Clean host installation, the AppImage FUSE mount and native sandbox provisioning still need on-device validation.
- The stable Flatpak test used [Electron BaseApp and Zypak](https://docs.flatpak.org/en/latest/electron.html) 25.08 and GNOME Platform 50. It ran the real bundle from an isolated Flatpak user directory on a private bus with network access and desktop secrets denied. The preload reported a sandboxed renderer and the worker replied. This route used no external Chromium helper. Native input shortcuts were skipped in this Flatpak check. The local bundle was assembled with `flatpak build-init`, the extracted DEB payload, the stable wrapper and metadata, `build-finish`, `build-export` and `build-bundle`. The installed Platform was used for both SDK and runtime slots in this packaging-only check. The full manifest build using GNOME SDK and flatpak-builder remains a CI check.
- The [package checksums](JC-PHASE-2.sha256) identify private x86_64 test outputs in `release-electron/`. The AppImage was rebuilt after the launcher correction. The other formats use the same engine and frontend from before that packaging-only patch. The stable channel name identifies a profile. The binaries have no public release or release approval.

### Dependency review

The original production audit reported three high-severity entries in the obsolete Thrift and ws versions. The final Bun production and full audits reported no known advisories among 49 and 340 checked packages respectively. The npm production and full audits reported zero. The JSR endpoint returned HTTP 404 for Bun audit, excluding `@jsr/evex__linejs` 3.6.14, `@jsr/evex__linejs-types` 3.5.0 and `@jsr/evex__loose-types` 1.0.1. An [OSV batch query](https://google.github.io/osv.dev/post-v1-querybatch/) for their npm alias names and versions returned no matches. Alias coverage remains uncertain. Review the three upstream sources and the pinned [native archive and hash](../scripts/electron-stage-helpers.mjs) before daily adoption. These five imported executables remain upstream binaries. Only the additional JC wallet helper is built from this repository's C source.

## Reproduce

Use the JC checkout on Linux x86_64. Build requirements include Node 24, npm, Bun 1.4.4, a C compiler, pkg-config, libsecret-1-dev, file and patchelf. Local verification also uses Python 3, Xvfb, xauth, D-Bus, gdbus, gnome-keyring and a working Chromium sandbox. Native package verification adds rpm, rpm2cpio, cpio and xdotool. The Ubuntu developer headers and extra input utilities for this run came from Ubuntu packages extracted into a private scratch directory. This checkout retains the headers and copyright notice from Noble libsecret-1-dev 0.21.4-1build3 in the ignored `.cache/electron-native/noble-libsecret/` directory. The downloaded package matched the SHA-256 digest in Ubuntu's local apt metadata. The builder uses these local headers with the installed libsecret runtime only when the system development package is unavailable. A fresh checkout requires the normal development prerequisites. Do not disable the sandbox to make an unsupported launcher start.

```sh
bun install --frozen-lockfile
npm run security:verify
npm run bench:desktop
node scripts/electron-build.mjs stable deb AppImage rpm
LINEY_RELEASE_CHANNEL=stable bash scripts/verify-linux-packages.sh
```

For the normal Flatpak pipeline, provision GNOME SDK and Platform 50, Electron2 BaseApp 25.08 and flatpak-builder, then run `npm run build:flatpak -- stable`. Local build timestamps and the packaging method affect hashes. Verify the retained local outputs from the repo root with `sha256sum -c docs/JC-PHASE-2.sha256`.

The local, ignored `release-electron/qa-phase-2/` directory contains the two synthetic Traditional Chinese login captures, a redacted smoke summary and `phase1-bench-inputs.tar.gz`. The archive retains the baseline source and compiled UI and worker, excluding installed dependencies and staged native helpers. Restore those from its frozen lockfile and `npm run electron:helpers` before using it. Verify local evidence with `sha256sum -c release-electron/qa-phase-2/checksums.sha256`.

For a comparison, pass the path to a separately built Phase 1 tree to `python3 scripts/jc-bench.py` and `sh scripts/jc-chat-bench.sh`. Both accept the build directory as the first argument. Retain both result sets and their conditions. Use fresh disposable fixtures for reset tests. Do not copy existing LINE profiles.

## Daily-use decision

Keep the original client available. Use an authorized test account and a disposable JC profile for the next review. Stop if a test requests a real user's credentials, prompts for somebody else's data, changes another profile or exposes message contents on the lock screen.

| Test | Pass condition | Current evidence |
| --- | --- | --- |
| Wallet and account | First sign-in succeeds, two restarts reuse valid credentials without an extra QR, and interrupted restore recovers after unlock. | Wallet round trip passed. Real account, key rotation and unlock prompt pending. |
| Messaging | Read existing encrypted direct and group chats. Send and receive text, images and a file without a duplicate, missing message or unexpected prompt. | Synthetic UI and engine tests only. |
| Text and layout | Traditional Chinese composition, candidate selection, Enter, Shift+Enter, emoji and clipboard work at normal and HiDPI scales on X11 and Wayland. | Xvfb shortcut and inserted-text tests passed. Physical IME, display scaling and Wayland pending. |
| Desktop privacy | Check visible and redacted notifications, old notification history, actual lock and unlock, tray close and explicit quit. Confirm that the desktop requires authentication. | OS state query and simulated decisions only. |
| Recovery | Suspend and resume, lose network during a send, reconnect, inspect outbox ordering and verify no full sync or unexpected sign-out. | Unit-level recovery coverage. Desktop sequence pending. |
| Cleanup | Independently review translated warnings. Check cancel, temporary exit, history clear, logout and reset on throwaway data. Check other channels remain unchanged. | Automated fixture checks passed. Human wording and real desktop behavior pending. |
| Release | Rebuild from a clean environment, validate native sandbox setup and Flatpak permissions, review skipped dependencies and helper sources. | Local artifacts only. No deployment or publication. |

SQLite and media encryption, a complete source rebuild of the five upstream helpers and public distribution require separate decisions. No production account or account migration is part of this local verification.
