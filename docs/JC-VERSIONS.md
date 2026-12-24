# Liney JC version history

Find your version under **Settings → About**. Each entry pairs the original feature description with the date, package number and engineering summary from the [build ledger](../electron/jc-releases.json). Dates refer to local builds. [Update availability](UPDATE_FEED.md) depends on the release channel.

<a id="jc-1161"></a>

## v1.16.1 · [Copy long selections](../README.md#copy-messages)

2026-12-24 · `1.3.25-jc.21` · [Local Preview](UPDATE_FEED.md#local-jc-1161)

A long drag could leave messages highlighted in green but fail to copy on release. Liney JC now starts the clipboard request when selection begins and supplies the text on release. Press **Esc** to cancel. [Cause and regression tests](JC-AUTOMATION.md#long-drag)

<a id="jc-116"></a>

## v1.16.0 · [Copy images and video files](../README.md#media-copy)

2026-12-24 · `1.3.25-jc.20` · [Local Preview](UPDATE_FEED.md#local-jc-116)

Press **Ctrl+C** in the image viewer to copy a PNG, or focus the video player to copy the complete file. Playback position and zoom do not affect the result. Selected text keeps its usual shortcut. [Paste targets, cleanup and tests](JC-1.16.md#checks)

<a id="jc-115"></a>

## v1.15.0 · [Frequent chats, quotes and reactions](../README.md#chat-shortcuts)

2026-12-24 · `1.3.25-jc.19` · [Local Preview](UPDATE_FEED.md#local-jc-115)

Chats shows up to four conversations ranked by your confirmed sends over a rolling 72 hours. Direct messages, group chats and enabled OpenChats compete for the same slots. Groups need at least two joined members. Pins survive promotion and reappear when the chat leaves the row.

Quoted replies show the original author and a short preview. Click to locate the original, including on the last available history page. Reaction counts distinguish your selection from reactions received on anyone’s messages. [Rules and verification](JC-1.15.md#checks)

## v1.14.2 · OpenChat delivery

2026-12-18 · `1.3.25-jc.18`

Liney JC merges confirmed sends by ID, ignores stale pending copies and checks uncertain OpenChat sends on reconnect without automatically sending them again. Check the conversation before retrying. With read counts enabled, your messages show the available count starting at one. A room may provide only some receipts. The engine stores aggregate counts and keeps the recent reader positions in memory for the session.

## v1.14.1 · [Desktop startup](UPDATE_FEED.md#v1141-preview)

2026-12-18 · `1.3.25-jc.17`

The desktop launcher checks for a running pre-login service and waits for it to stop. Electron can shut down its Worker and Chromium processes before systemd forces cleanup. The installer checks service files in an isolated runtime directory.

## v1.14.0 · [Preview updates](UPDATE_FEED.md)

2026-12-18 · `1.3.25-jc.16`

Check for signed releases, approve a restart and keep your profile. The public feed awaits activation.

**Build notes** — Check signed Preview releases, stage approved updates and protect the existing profile during restart.

[Design and verification](JC-1.14.md) · [Original proposal](JC-1.14-PLAN.md)

## v1.13.0 · [Agent keys](../README.md#agent-keys)

2026-12-17 · `1.3.25-jc.15`

Manage access across chats, exclude private conversations and browse older cached messages.

**Build notes** — Manage one key per agent, choose chats and page through local history.

<img src="images/jc-agent-key.png" width="880" alt="A desktop assistant holds one key connected to a direct chat and a group. A third chat stays locked.">

*The same key opens two selected conversations. The locked chat stays out of search results and history.*

[Pairing, recovery and verification](JC-1.13.md)

## v1.12.0 · [Temporary access](JC-AUTOMATION.md#jc-112)

2026-12-17 · `1.3.25-jc.14`

Pair a tool for one chat using a six-digit code and desktop confirmation. [Setup and rollback on ARM64](JC-AUTOMATION.md#jc-112-profile)

**Build notes** — Pair a local tool for time-limited arrival alerts or a single reviewed PNG in the room preview.

## v1.11.0 · [Draft handoff](JC-AUTOMATION.md#jc-111)

2026-12-17 · `1.3.25-jc.13`

Compare concurrent edits in the existing preview. Take over a draft or check an interrupted save. [Local API v1](JC-LOCAL-API.md)

**Build notes** — Shared Local API v1 contracts and conflict-safe desktop draft handoff.

## v1.10.0 · [Local tools](JC-AUTOMATION.md#jc-110)

2026-12-17 · `1.3.25-jc.12`

Check the CLI without a room key and review access before granting it. Tested locally on Ubuntu ARM64.

**Build notes** — Dual-architecture Preview and local CLI diagnostics.

## v1.9.0 · [Copy messages](../README.md#copy-messages)

2026-12-16 · `1.3.25-jc.11`

Copy one message or hold and drag across several to include names and timestamps.

**Build notes** — Copy a message or hold and drag to copy a timestamped conversation with sender names.

## v1.8.0 · [Forwarding and navigation](JC-AUTOMATION.md#forward-navigation)

2026-12-16 · `1.3.25-jc.10`

Check recipient photos, pick from up to five friends and browse chats with ↑ and ↓ in an empty message box.

**Build notes** — Show recipient photos and three-day friend shortcuts, label Reply and Forward, and browse chats with arrow keys.

## v1.7.0 · [Media previews](JC-AUTOMATION.md#preview-media)

2026-12-16 · `1.3.25-jc.9`

Select the gray eye to see emoji and stickers, enlarge photos or play videos. Preview labels follow your language.

**Build notes** — Preview LINE emoji, stickers, photos and videos in the selected language.

## v1.6.0 · [Local history](JC-AUTOMATION.md#local-history)

2026-12-16 · `1.3.25-jc.8`

Turn on local history to find saved messages and attachments, even after a sender recalls them.

**Build notes** — Retain local incoming message history and review recalled versions.

## v1.5.0 · [Unread preview and drafts](JC-AUTOMATION.md#agent-preview)

2026-12-16 · `1.3.25-jc.7`

Preview and copy messages before marking them read. Choose which chats an agent can read and review its drafts before sending.

**Build notes** — Preview cached messages without read receipts, review drafts and grant local agent access.

## v1.4.0 · [Message controls and export](../README.md#jc-message-actions)

2026-12-15 · `1.3.25-jc.6`

Unsend a message, distinguish Reply from Forward by color, read 24-hour timestamps and save a chat as text.

**Build notes** — Add Unsend to sent messages, move deletion to More, color-code Reply and Forward, show 24-hour times and download chat history.

## v1.3.0 · [Quicker replies](../README.md#jc-message-actions)

2026-12-15 · `1.3.25-jc.5`

Hover to see actions and emoji reactions. Select Reply to start typing immediately.

**Build notes** — Show message actions on hover, display reaction emoji and focus the composer on reply.

## v1.2.1 · English interface

2026-12-15 · `1.3.25-jc.4`

Previously untranslated labels and error messages now appear in English.

**Build notes** — Fix untranslated labels and errors in English.

## v1.2.0 · [Encrypted history](JC-PHASE-3.md)

2026-12-15 · `1.3.25-jc.3`

Your saved chats and cached media are encrypted on this device.

**Build notes** — Encrypt local chat history and cached media.

## v1.1.0 · [Account privacy](JC-PHASE-2.md)

2026-12-15 · `1.3.25-jc.2`

The system keyring protects your session. You can sign out and keep your local data.

**Build notes** — Protect session credentials and improve desktop privacy controls.

## v1.0.0 · [Separate app and profile](JC-PHASE-1.md)

2026-12-15 · `1.3.25-jc.1`

Launch JC alongside Liney with its own settings and chat history.

**Build notes** — Separate JC application identity and local profile.
