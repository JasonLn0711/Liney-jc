# Liney JC Phase 3 for Ubuntu 24.04

**Decision on 2026-12-15** · Version 1.3.25-jc.3 is ready for private preview testing with disposable data. The preview encrypts saved chats and cached media and passed the Phase 2 desktop budgets. Keep the current daily profile on Phase 2 until the recovery and live-account checks below pass.

The working tree in Liney-jc owns the implementation, test harnesses and evidence. The local work builds on the Phase 1 and Phase 2 changes based on `fda5aa5`. That commit by itself cannot reproduce the candidate. This preview has no public release, installer activation, independent human sign-off or real LINE account acceptance.

## Plan and implemented controls

| Step | Implementation | Acceptance evidence |
| --- | --- | --- |
| 3.1 Inventory | Combine both lockfiles, patches, Linux helpers, Electron and SQLite3MC. Keep source-rebuild Cargo inventories separate. | [426-component CycloneDX inventory](JC-PHASE-3.cdx.json) passed the [CycloneDX 1.5 JSON schema](https://github.com/CycloneDX/specification/tree/1.5/schema). |
| 3.2 LINEJS | Review login, storage, HTTP, push, calls and object storage. Pin the installed sources. Remove two unused JSR dependencies. | [Source and data-flow review](JC-PHASE-3-supply-chain.md). The JSR audit still skips LINEJS 3.6.14. |
| 3.3 Native helpers | Verify individual digests, review ELF properties and Rust entry points, rebuild five helpers, guard worker startup. | [Comparison and crate lists](JC-PHASE-3-native.json). All compiled. The preview retains the five pinned upstream files pending equivalence testing. |
| 3.4 History | Derive a dedicated SQLite key from a fresh keyring secret. Upgrade through a separately verified encrypted database. | Existing database suite passed with both drivers. Migration, restart, missing keys, corruption and unknown-table tests passed. |
| 3.5 Media | Encrypt previews, videos, attachments and staged uploads. Serve video ranges through private worker requests. Keep new notification avatars in memory. | Authenticated range tests and a worker smoke test covered full playback bytes, cross-chunk seeks, an attachment, sign-out denial and invalid range sizes. |
| 3.6 Privacy and network | Restrict Chromium permissions, disable its HTTP cache and separate private worker methods from renderer IPC. | A separate Python check inspected permissions and disk content, traced the engine and reopened synthetic chats. The desktop smoke verified the renderer could not call private methods. |
| 3.7 UX and acceptance | Run identical desktop and storage harnesses, verify the extracted preview, and record pending human decisions. | [Raw comparison](JC-PHASE-3-bench.json) and [checksums](JC-PHASE-3.sha256). The offline engineering checks passed. |

## User experience and key ownership

| Situation | Expected behavior |
| --- | --- |
| Daily use | GNOME Secret Service holds two independent random 32-byte values per JC namespace. One protects sign-in and E2EE state. One protects history and media. Ordinary message reads, searches and seeks use in-memory keys. |
| Locked wallet, unreadable database or failed upgrade | The worker stays on an in-memory database, with persistent media writes unavailable. The login panel offers retry and a temporary session. Unlock the keyring and retry. Check permissions, disk space and the original keyring if retry fails. Reset deletes history. |
| Temporary session | A random, separate profile uses an ephemeral data key. Normal exit removes the directory. A crash can leave files. The next temporary session has a different key. |
| Sign out | Remove saved authentication and stop exposing cached conversations. Preserve the encrypted local archive and its key. Signing out alone does not erase past messages. |
| Reset this channel | Only the main window's confirmation can initiate an archive reset. Cancel is the default. Confirmation clears the session, removes and verifies the history key, then removes profile data. Key deletion can make remaining files unrecoverable if later cleanup fails. |
| Open an attachment | Decrypt on demand into a private directory on Linux tmpfs. Cleanup runs on lock, logout, exit or after five minutes. An external viewer can retain a copy. Save As exports and files the user selects for upload stay outside the cache policy. |

A screen lock can leave keys in the running process. The design protects specified files at rest. It cannot protect a compromised logged-in desktop, memory, swap, screen captures, system notifications, third-party viewers or previously made backups. Chromium settings, locally pinned chat identifiers, diagnostics, directory names, old attachment names, file sizes and timestamps can disclose metadata. The app does not claim full-profile or whole-disk encryption.

## Storage and recovery

[SQLite3MC's ChaCha20-Poly1305 mode](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_chacha20/) authenticates individual SQLite pages. The [native driver](../native/jc-sqlite.cc) supplies 32 bytes via the C key API and checks the schema before returning a handle. The binding handles synchronous text, numeric and null values used by Liney. Extension loading is disabled. Normal database work retains WAL and secure-delete settings.

[The profile opener](../engine/protected-profile.ts) derives different HKDF-SHA256 keys for SQLite and media using the profile namespace. A keyed profile marker detects missing or mismatched root keys on later launches. [The media store](../engine/protected-media.ts) uses AES-256-GCM with a fresh 128-bit salt per file, a key bound to folder and basename, a 256 KiB chunk size, and a distinct nonce per chunk. Each chunk authenticates its header. The reader verifies the tag before returning bytes, following [Node's authenticated decryption API](https://nodejs.org/api/crypto.html#decipherfinaloutputencoding). File replacement uses a private temporary file, file sync, rename and directory sync.

### Before trying a real profile

1. Keep the working Phase 2 installation and profile intact. Use the preview channel with a disposable account first. The preview, dev and stable channels have separate directories and credential namespaces.
2. Before an authorized upgrade, quit the old process. Preserve an encrypted offline backup of the complete matching data directory, configuration and restorable system keyring. Verify recovery with disposable data. Never put backups or secrets in Git. A copied SQLite file alone is insufficient.
3. Reserve free space for an additional database, journals and the largest cached file. The first open can take longer with a large history or media library. Let it finish before testing chat search, recent messages, pending attachments and video seeking.
4. If recovery is needed, stop the candidate and preserve its files separately. Restore the complete matched backup and keyring into the original channel before reopening the old build. Never point an older client at the encrypted database. Do not reset or create another key to recover an archive.

### Upgrade and interruption behavior

The worker authenticates the saved session or waits for the wallet. It upgrades legacy media one file at a time, then prepares a new encrypted database beside the plaintext one. It checks the source, consolidates WAL, copies recognized tables and columns including row IDs inside an exclusive transaction, verifies row counts and content, and checks integrity and foreign keys again after reopening. SQLite schema statements come from JC. Unsupported schema or integrity failures abort the copy.

The database changes over by same-directory rename after verification. The completion marker is written last. A retry recognizes authenticated media and a database already converted. A failed upgrade can leave a mixture of encrypted and legacy files until a successful retry. The entire profile does not change atomically. Removing a legacy file cannot guarantee physical erasure from an SSD or snapshots. A sign-in reset cannot recover a lost data key.

## Regression results

The [paired test](../scripts/jc-compare.py) ran on Ubuntu 24.04 x86_64 with Electron 45.7.0 under Xvfb. Three fresh runs per build used identical scripts, no LINE account and separate synthetic profiles. Values below are medians. The login measurement stops at a usable control. A separate worker ping checks engine readiness. The React chat test uses a simulated transport, 20 rooms and 100 messages. Treat timing differences as local observations.

| Desktop measure | Phase 2 | Phase 3 | Criterion |
| --- | ---: | ---: | ---: |
| Login control | 169 ms | 176 ms | ≤ 3,000 ms |
| Login and worker ping | 281 ms | 297 ms | ≤ 3,000 ms |
| Idle CPU, one core equals 100% | 0.4% | 0.6% | ≤ 2% |
| Summed working set | 675.6 MiB | 613.0 MiB | ≤ 10% growth |
| Switch chat | 115 ms | 115 ms | ≤ 150 ms |
| Input to enabled send | 16 ms | 16 ms | ≤ 50 ms |
| Send to local echo | 33 ms | 33 ms | ≤ 100 ms |
| Incoming event to display | 35 ms | 36 ms | ≤ 200 ms |
| Programmatic scroll | 60 fps | 60 fps | ≥ 55 fps, local interpretation of the Phase 2 target near 60 |

The Bun storage test used 2,000 messages and a synthetic 512 KiB preview. The harness uses a memory wallet stub to measure storage overhead separately. Reads, search, inserts and preview retrieval use 30 measured repetitions after three warmups. The preview measurement ends at bytes and a data URL. It excludes image decoding and network latency. Storage observations have no pre-existing pass threshold.

| Storage operation | Phase 2 | Phase 3 |
| --- | ---: | ---: |
| First open of a legacy fixture | 0.399 ms | 104.661 ms |
| Reopen | 0.315 ms | 18.228 ms |
| Read 100 messages | 0.112 ms | 0.295 ms |
| Search within the chat | 0.276 ms | 0.312 ms |
| Insert one message | 0.016 ms | 0.070 ms |
| Retrieve cached preview | 0.456 ms | 0.370 ms |

## Verification and open decisions

The full project check passed 509 tests with zero failures. All 17 database tests also passed on the encrypted driver. The regular frontend type-check, build, sandbox, privacy, keyring, reset and offline acceptance checks passed. Lint reported 17 warnings. The additional standalone strict engine type-check still reported 47 diagnostics, down from 48 on the baseline. That check includes existing Bun typing and call-manager issues. Resolve those before treating the engine as strictly typed.

[The black-box verifier](../scripts/jc-acceptance.py) uses stock Python SQLite, a real private GNOME Secret Service and the bundled engine. It found no synthetic plaintext markers on disk and no observed IPv4/IPv6 or listening calls in the traced migration and restart paths. The UI test monitors remote HTTP and WebSocket attempts on the login screens. [The permission tests](../electron/permissions.test.ts) exercise both [Electron permission handlers](https://www.electronjs.org/docs/latest/api/session#sessetpermissioncheckhandlerhandler). Native calls access devices through separate OS interfaces.

The extracted preview DEB started in a disposable home and created an encrypted database. Its test copy used the root-owned Chromium sandbox already available on this Ubuntu host. The test did not install the package, validate its post-install scripts or cover other Linux distributions. AppImage, RPM and Flatpak remain at their earlier verification level.

Before recommending daily use, obtain an independent human review of the native binding, migration, credential lifecycle, LINEJS network boundaries and upstream helper differences. Exercise authorized QR login, restart, push, real media playback and uploads, calls, screen sharing, notification privacy, recovery and a large history on a disposable account. Stop rollout if a secret appears in logs, an unexpected destination receives credentials, recovery loses data, permissions exceed consent or normal tasks exceed the desktop budgets.

### Reproduce on an isolated development checkout

Use the pinned dependencies, an Electron runtime with a working sandbox, Node-API headers, a C/C++ compiler, libsecret development headers, binutils, curl, Python 3.12, strace, D-Bus, GNOME Keyring and Xvfb. The first build needs the pinned source and release archives. Use a separate build directory when a previous client is running. After changing versions, rebuild the engine, frontend and native files together before launching a development checkout. The native staging and build commands replace generated files.

```sh
export PATH="$PWD/node_modules/.bin:$PATH"
bun install --frozen-lockfile
npm run security:verify
bun scripts/jc-sbom.mjs /tmp/jc-candidate.cdx.json
python3 scripts/jc-compare.py /path/to/built-phase2 /tmp/jc-comparison.json
node scripts/electron-build.mjs preview deb
python3 scripts/jc-deb-smoke.py release-electron/LineyJC-Electron-Preview-1.3.25-jc.3-amd64.deb
```

Run the source-rebuild checks in the [supplier review](JC-PHASE-3-supply-chain.md) independently. The ignored local directory `release-electron/qa-phase-3/` holds the baseline input archive, reviewed rebuild outputs with execution disabled and the reduced sidecar manifests. Run `sha256sum -c docs/JC-PHASE-3.sha256` from the repository root on the machine with these artifacts.
