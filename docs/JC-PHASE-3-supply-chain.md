# Phase 3 component and data-flow review

The private Ubuntu x86_64 candidate uses LINEJS 3.6.14. The two unused JSR type packages have left the dependency graph. The remaining JSR audit gap covers the code that handles authentication, messages and calls. Keep this build in private testing until a second reviewer has examined the pinned code and observed an authorized test-account session.

## Inventory and change controls

| Evidence | Scope and interpretation |
| --- | --- |
| [CycloneDX 1.5 inventory](JC-PHASE-3.cdx.json) | 426 entries. npm contributed 361 name/version pairs, the Bun lock supplied 56 additional versions, and the inventory includes seven Linux files, SQLite3MC and the Electron runtime. This union includes build tools and optional platforms. The npm graph supplies dependency edges. Bun locations identify additional versions. |
| [Source pins](../scripts/jc-linejs-pins.json) | SHA-256 over sorted relative file names and content hashes, excluding nested dependency directories. Covers 498 files in LINEJS and nine in the generated types package. The lockfiles retain registry integrity values. The extracted preview matched 113 LINEJS and two generated JavaScript modules byte for byte. |
| [Helper review](JC-PHASE-3-native.json) | Pinned and independently built files, ELF flags, linked library names, entry point digests and the three Cargo lock inventories. The Rust lists include platform-specific and unused entries. Exact contents of an opaque upstream binary cannot be inferred from a lockfile. |
| [Helper pins](../scripts/jc-helper-pins.json) | Staging verifies the upstream archive and each extracted executable. The build also seals the two local native files. Electron checks all seven regular files and refuses changed hashes, symlinks and group/other write permissions before starting a worker. |

The installed dependency tree came from the frozen Bun lock. npm and Bun resolve some different versions. Review both inventories during upgrades. The generated package contains a smaller runtime subset. The app relies on Ubuntu libraries listed in the native report, the OS keyring, graphics drivers and Chromium sandbox. System package patch levels require separate host maintenance.

For SQLite, the build takes the amalgamation and headers from the pinned source archive for [better-sqlite3-multiple-ciphers 13.2.0](https://www.npmjs.com/package/better-sqlite3-multiple-ciphers/v/13.2.0). [The build script](../scripts/jc-sqlite.sh) verifies SHA-256 before extraction, compiles SQLite3MC 2.7.1 with SQLite 3.54.1, disables extension loading, forces memory-backed temporary storage and includes the license. The local binding uses Node-API in the engine worker. A local manifest detects drift within a trusted installation. Someone who controls both that installation and the manifest can replace both. Distribution still needs signed provenance.

## LINEJS review

The review covered the installed JavaScript for the paths below, package metadata, declared imports, and the JC integration. It does not establish the correctness of the unofficial protocol or the cryptography implemented upstream.

| Boundary | Data and destination | Control or review finding |
| --- | --- | --- |
| [Adapter](../engine/linejs/adapter.ts), `client/mod.js`, `base/core/mod.js` | Credentials and device information move from the desktop to the engine. The client takes an explicit storage object. | JC supplies protected storage. A separate QR key-import flow uses memory storage. The optional upstream file storage implementation exists in the package. JC does not select it. |
| `base/login/mod.js`, `base/service/auth`, `base/e2ee` | QR and password verification, token rotation, E2EE device and group keys. | Login updates persist in the session vault. The engine rejects password fields in persistent storage. The unlocked process handles plaintext and secret material. |
| `base/request/mod.js`, `base/core/node_fetch.js` | The default gateway is `legy.line-apps.com`. HTTPS requests can carry the `x-line-access` header. Node uses an Undici dispatcher. | The adapter disables the optional LEGY envelope by default for compatibility. HTTPS transport and per-message E2EE are separate layers. Inspect authenticated redirects and destination policy on the next approved test run. |
| `base/push/conn.js`, `base/core/mod.js` | HTTPS push traffic carries notifications and sync updates. Raw frames can enter LINEJS log events. | Keep raw log listeners disabled. The review found no JC subscription that persists those events. Treat any new upstream logging as a change requiring review. |
| `base/obs/mod.js` and the media paths in [engine/main.ts](../engine/main.ts) | Uploads and downloads use LINE object storage, including `obs.line-apps.com`. Cached payloads enter the media store. | Archive keys stay in the worker. Explicit exports and user-selected upload originals remain separate. Viewing a file in another application can leave copies outside JC. |
| `client/features/call/`, [native call manager](../engine/call-manager.ts) | Calls can use UDP media, relay endpoints, local audio/video and desktop capture. The ICE module declares `stun.l.google.com` and `stun1.l.google.com`. | These are possible destinations in code. The offline tests initiated no calls. Verify negotiated destinations, user consent and actual device release before recommending calls. |
| Link and sticker previews, [renderer CSP](../electron/csp.mjs) | The engine fetches sticker metadata and can retrieve user-linked public sites. The renderer can load HTTPS assets. | Link redirects undergo address checks. The policy allows HTTPS beyond LINE domains. A preview can disclose the user's IP to a third party. Test redirected previews separately from LINE service traffic. |

The old `@jsr/evex__linejs-types@3.5.0` supplied generated definitions and referenced `@jsr/evex__loose-types@1.0.1`, whose JavaScript entry contained comments. Neither is required by the installed core or app. The active module imports `@evex-dev/linejs-types@3.6.14` from npm. Both old entries were removed from the manifest and both locks. Package checks verify their absence.

Bun reported no known vulnerabilities in 49 production checks and 340 full checks. Each skipped `@jsr/evex__linejs` after an HTTP 404 from the registry audit endpoint. npm reported zero findings. Source pins, tests and npm's result leave the JSR advisory gap open. On changes, review the upstream diff and advisories, confirm endpoint and logging behavior, then refresh the pins deliberately. Never accept a hash change solely to make the build pass.

## Linux helper review and rebuild

The upstream [v0.1.3 source](https://github.com/Cytech-Team/Liney/tree/944776737777e12d042f64be88c90ec45e957a62) and [release](https://github.com/Cytech-Team/Liney/releases/tag/v0.1.3) are separate inputs. All five pinned ELF files are x86_64 position-independent executables with RELRO, immediate binding and non-executable stacks. These flags describe the files and give no assurance about every path through them.

| File | Reviewed capability | What still needs device testing |
| --- | --- | --- |
| `liney-media` | V4L camera, H.264 encode/decode and legacy keyring commands. JC uses its own restricted libsecret client for both keys. | Camera start/stop, decoder handling and the impact of removing legacy keyring support in a future local build. |
| `liney-audio` | CPAL device selection, playback, recording and call tones. | Microphone release on cancel, timeout and crash. |
| `liney-screen` | Desktop portal and PipeWire capture with OpenH264 encoding. | Consent, cancellation and portal revocation. |
| `liney-screen-wayland` | Direct Wayland capture using the vendored libwayshot code and supported compositor protocols. | Confirm how the compositor mediates access and what the user sees. |
| `liney-screen-x11` | X11 target discovery, XShm and image capture fallback. | Both binaries passed target discovery on synthetic Xvfb. Real window selection and capture remain untested. |

The [rebuild](../scripts/jc-rebuild.py) used Rust 1.95.0, locked Cargo builds and unchanged Rust sources. For the three Tauri sidecars it excludes the desktop shell, its build script and unrelated dependencies. The script rejects any crate version, source or checksum outside the original lock before compiling. The X11 and Wayland projects use their original manifests. The test used Ubuntu Noble PipeWire and SPA development headers extracted privately with their system runtime libraries.

All five builds succeeded. All five hashes differ from the upstream executables. Compiler, paths, feature selection and build environment can affect these bytes. The preview retains the pinned upstream set. Keep local rebuilds separate until a second reviewer checks the Rust sources, dependency selections, device access and equivalent output. Use an isolated build host with the required Rust, Clang, ALSA, D-Bus, Wayland and PipeWire development tools.

```sh
python3 scripts/jc-rebuild.py /path/to/new-build-directory
python3 scripts/jc-native-review.py /path/to/new-build-directory > review.json
```

The local checkout must contain the pinned Git object. The scripts do not switch branches, install the rebuilt helpers or contact LINE.
