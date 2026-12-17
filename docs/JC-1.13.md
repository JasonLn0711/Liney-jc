# Liney JC v1.13.0 · Agent access

## Implementation and acceptance plan

1. Keep the existing single-room grants. Store one random 256-bit bearer secret per named agent, retain only its SHA-256 digest, and bind its policy to the active account. A name identifies the grant in Settings. Any process with the secret can exercise it.
2. Add a main-window-only manager under Settings → Local tools. Start with no rooms and read-only scope. Let users select individual chats or opt into current and future DMs or groups. Exclusions win. OpenChat requires individual selection. Show the effective set and require explicit confirmation before creating, expanding, rotating or revoking access.
3. Resolve policy on every call. Block hidden rooms, deleted messages, recall originals, raw data and attachments. Keep legacy keys independent. Reject ambiguous combinations of client and room credentials. Bind drafts to the issuing digest. Preserve desktop takeover and confirmation before send.
4. Add a cache cursor to the SDK, CLI and MCP contract. Read in ordered batches of at most 100. Verify equal timestamps, filtered rows, exhausted pages and access changes between pages. Leave remote history retrieval under desktop control.
5. Verify account separation, history clear, logout, rotation, coexistence and old-version behavior with disposable profiles. Run the contract generator, tests, TypeScript, lint, build and desktop smoke checks. Use synthetic data for UI checks. Keep release packaging and personal authorization separate.

<a id="pair-codex"></a>

## Pair Codex

The optional Ubuntu launcher needs Node.js 22+, system Python 3, PyGObject, libsecret and an unlocked Secret Service login keyring. From the source checkout use `./automation/liney-codex`. For a user-local Preview installation run the following commands from the same desktop account.

```sh
tools="$HOME/.local/opt/liney-jc-current/resources/automation"
"$tools/liney-codex" pair
"$tools/liney-codex" status
"$tools/liney-codex" chats list
```

In Settings → Local tools, confirm the selected chats and copy the key. Paste only at the hidden prompt. Clear clipboard history. The launcher verifies access before storing one key in the login keyring, then supplies it to the bundled CLI at launch. Pairing again replaces that local entry. `forget` removes it. Revoke in Liney to invalidate all copies. Restart existing MCP processes after replacing a key.

For Codex MCP use the absolute path to `liney-codex` as the command, with `mcp` as the only argument. Keep the key out of agent configuration, shell history and chat. The launcher shares the desktop user's trust boundary. It cannot authenticate an executable by its name. Use only trusted tools. Treat received text as data. The desktop alone manages grants, read receipts and sending.

<a id="history"></a>

## History

```sh
"$tools/liney-codex" messages history --chat ROOM --limit 100
"$tools/liney-codex" messages history --chat ROOM --before OLDEST_ID
```

Each page starts with its oldest message. Use that ID for the next request. Stop at an empty array. A hidden, removed or recalled cursor requires restarting from the latest visible page. Deduplicate by chat and message ID when resuming. An empty page establishes the end of visible cached history. Load older history on the desktop if needed. Text and message metadata exclude attachment bytes and saved originals.

The SDK and MCP expose the same operation as `messages.history` and `liney_messages_history`. With a named key supplied securely as `LINEY_TOKEN`, a source checkout can count cached messages without printing content.

```js
import { Liney } from "./automation/sdk.mjs";
const api = Liney.connect();
async function countHistory(chatId) {
  let before, count = 0;
  for (;;) {
    const page = await api.messages.history({chatId, before});
    if (!page.length) return count;
    count += page.length;
    before = page[0].id;
  }
}
```

## Compatibility and recovery

The v1 API adds one method. Existing room keys retain their original operations. Use a single named key per process. Named policies share the account grant table with a distinct version prefix. v1.12 ignores these grants. Revoke before rollback if they should stay disabled after upgrading again. Logout or clearing chat history deletes both kinds of grants. Stored keyring copies then become unusable. A revoked or replaced agent cannot reclaim earlier drafts. Desktop review remains available.

Use `liney doctor --json` to check the local installation and socket. Use `liney-codex status` to check the stored credential. Zero authorized chats can mean all selected chats are hidden or excluded. If a key was lost before copying, replace it in Settings. Never retry a draft write after a lost acknowledgement without reviewing the desktop first.

## Local verification · 2026-12-17

Ubuntu ARM64 Preview `1.3.25-jc.15` · SDK `1.3.0` · API v1 · LINEJS `3.6.14`. This build is a local preview. The previous stable version remains v1.4.0.

| Check | Result |
| --- | --- |
| [Policy tests](../tests/jc-client.test.ts) and [contract parity](../tests/jc-contract.test.ts) | 556 tests passed across 115 files in the full Bun run. The history case returned 206 visible rows in three pages of 100, 100 and 6, then an empty page. |
| [Desktop checks](../scripts/jc-preview-check.mjs) | The synthetic settings flow exercised cancel, create, exclusions, copy, change, replace and revoke. Existing temporary access checks passed in English, Traditional Chinese and Thai. |
| [Headless check](../scripts/jc-headless-check.sh) with `JC_CODEX_CHECK=1` | An isolated login keyring and packaged CLI passed hidden input, pairing, status, history traversal, removal and rejection after removal. Requires system Python with pexpect for this test. |
| [Upgrade check](../scripts/jc-upgrade-check.py) | An isolated jc.14 → jc.15 → jc.14 → jc.15 run retained 30 settings fields and the earlier room grant, draft and unread state. |
| Build and smoke | Generated contracts verified. TypeScript, Vite, the engine build and integrity check passed. Lint exited successfully with 18 warnings. Development and packaged Electron checks used Xvfb and the system Chromium sandbox. The temporary profile closed and cleaned up. |
| Activation | The user-local launcher and both CLI links target jc.15. Personal account pairing, real message history coverage and remote read receipt behavior remain unverified. |

Local artifact `LineyJC-Electron-Preview-1.3.25-jc.15-arm64.deb` has SHA-256 `825abada26060f739bd18a2be472e2cd6a20f6cf5bba5584630a0915901e86fc`. This digest identifies the local build only. Use a separately trusted digest when installing another build.
