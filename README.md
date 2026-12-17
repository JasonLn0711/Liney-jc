<img align="right" src="branding/icons/128x128.png" width="82" alt="Liney JC">

# Liney JC

An unofficial LINE desktop client for Ubuntu. Preview messages before marking them read, find saved originals after a recall, and review replies drafted by a local agent.

**Local preview** [v1.13.0](#agent-keys)　·　**Stable** v1.4.0　·　[Copy messages](#copy-messages)　·　[Version history](#jc-versions)　·　[Setup](#setup)

<a id="agent-keys"></a>

## v1.13.0 · One key per agent

Give Codex one key for the chats you choose. Change the selection later without pairing again.

<img src="docs/images/jc-agent-key.png" width="880" alt="A desktop assistant holds one key connected to a direct chat and a group. A third chat stays locked.">

*The same key opens two selected conversations. The locked chat stays out of search results and history.*

1. Open **Settings → Local tools → Add agent**. Name the tool and keep read-only access or allow drafts.
2. Choose individual chats. To include future direct chats or groups, select the category and uncheck any exceptions. Review the list and confirm.
3. [Pair Codex](docs/JC-1.13.md#pair-codex) using the private terminal prompt. The tool can search across approved chats and [page through cached history](docs/JC-1.13.md#history) in batches of up to 100 messages.

You decide when to send a reply. Open **Local tools** to edit access, replace a lost key or revoke it. Anyone with a copy can use the key until you revoke or replace it, sign out or clear history.

## Preview a conversation

Select the **gray eye** beside a chat. You can copy text, enlarge a photo or play a video. Choose **Close** to keep the chat unread or **Mark as read** when you’re ready. Selecting the chat name opens the regular conversation.

<img src="docs/images/jc-unread-preview.png" width="720" alt="A preview with an emoji, a sticker and a photo. The footer shows two unread messages, Close and Mark as read.">

*Sample conversation in v1.7.0. The unread count stays visible while you browse.*

- **Local history** · Turn on message retention in Privacy settings. Select **View original** beside a recall notice to see a copy saved on this device.
- **Drafts** · Select the gray eye to [review a tool’s draft](docs/JC-AUTOMATION.md#jc-111).
- **Local tools** · [Check the CLI](docs/JC-AUTOMATION.md#jc-110) without a chat key. The SDK, CLI and MCP share [nine operations](docs/JC-LOCAL-API.md) for reading cached messages and managing drafts. Only the desktop can approve a send or mark a chat read.

## Copy messages

**One message.** Hover over the message and select the overlapping squares beside **Forward**. The clipboard keeps the text, spacing and line breaks.

![The Copy icon is between Forward and More on the message toolbar.](docs/images/jc-copy-one.png)

**Several messages.** Hold the left mouse button on the first message until it turns green. Drag to the last message and release. Pause near the top or bottom to scroll. Press **Esc** to cancel.

<img src="docs/images/jc-copy-range.png" width="680" alt="Four messages highlighted in green. The banner shows how many messages will be copied on release.">

The same four messages paste with local timestamps and sender names.

```text
[2026-12-16 14:08] Avery: Is Friday still good for you?
[2026-12-16 14:09] Alex: Yes. How about 3 pm?
[2026-12-16 14:10] Avery: Perfect. Let’s meet at the library.
[2026-12-16 14:11] Alex: I’ll bring the notes.
```

**Part of a message.** Drag immediately to highlight the words you want, then press **Ctrl+C**. Attachments appear as text labels or filenames in a copied conversation. Recalled messages show a recall notice. [Copying details](docs/JC-AUTOMATION.md#copy-messages)

## JC versions

Find your version in **Settings → About**.

| Version | Feature | What changed for you |
| --- | --- | --- |
| **v1.13.0** | [Agent keys](#agent-keys) | Manage access across chats, exclude private conversations and browse older cached messages. |
| v1.12.0 | [Temporary access](docs/JC-AUTOMATION.md#jc-112) | Pair a tool for one chat using a six-digit code and desktop confirmation. [Setup and rollback on ARM64](docs/JC-AUTOMATION.md#jc-112-profile) |
| v1.11.0 | [Draft handoff](docs/JC-AUTOMATION.md#jc-111) | Compare concurrent edits in the existing preview. Take over a draft or check an interrupted save. [Local API v1](docs/JC-LOCAL-API.md) |
| v1.10.0 | [Local tools](docs/JC-AUTOMATION.md#jc-110) | Check the CLI without a room key and review access before granting it. Tested locally on Ubuntu ARM64. |
| v1.9.0 | [Copy messages](#copy-messages) | Copy one message or hold and drag across several to include names and timestamps. |
| v1.8.0 | [Forwarding and navigation](docs/JC-AUTOMATION.md#forward-navigation) | Check recipient photos, pick from up to five friends and browse chats with ↑ and ↓ in an empty message box. |
| v1.7.0 | [Media previews](docs/JC-AUTOMATION.md#preview-media) | Select the gray eye to see emoji and stickers, enlarge photos or play videos. Preview labels follow your language. |
| v1.6.0 | [Local history](docs/JC-AUTOMATION.md#local-history) | Turn on local history to find saved messages and attachments, even after a sender recalls them. |
| v1.5.0 | [Unread preview and drafts](docs/JC-AUTOMATION.md#agent-preview) | Preview and copy messages before marking them read. Choose which chats an agent can read and review its drafts before sending. |
| **v1.4.0** | [Message controls and export](#jc-message-actions) | Unsend a message, distinguish Reply from Forward by color, read 24-hour timestamps and save a chat as text. |
| v1.3.0 | [Quicker replies](#jc-message-actions) | Hover to see actions and emoji reactions. Select Reply to start typing immediately. |
| v1.2.1 | English interface | Previously untranslated labels and error messages now appear in English. |
| v1.2.0 | [Encrypted history](docs/JC-PHASE-3.md) | Your saved chats and cached media are encrypted on this device. |
| v1.1.0 | [Account privacy](docs/JC-PHASE-2.md) | The system keyring protects your session. You can sign out and keep your local data. |
| v1.0.0 | [Separate app and profile](docs/JC-PHASE-1.md) | Launch JC alongside Liney with its own settings and chat history. |

### JC message actions

Hover over a message. Choose **Reply** (curved arrow) to quote it in the same chat or **Forward** (three connected dots) to choose recipients. On your own messages, choose red **Unsend** and confirm to recall the message. Choose **More → Delete for me** to remove only your copy.

The five shortcuts rank friends by your share of messages exchanged over the past 72 hours. Selected names and photos stay visible as you search. When a photo is unavailable, initials take its place.

<img src="docs/images/jc-recipients.png" width="380" alt="Forward dialog with Emil and Casey checked in the shortcuts and listed below the search field.">

*Emil and Casey are selected. Choose × beside a name to remove that recipient before sending.*

With the message box empty, press **↑** or **↓** to browse the previous or next chat in the filtered list. Once you start typing, the arrows move the cursor.

Choose **Download chat history** in the conversation header to save available messages in chronological order. The plain text file lists attachments by type or filename. Save it in a private location.

## Setup

Use a reviewed Liney JC package for Ubuntu. Check the package checksum against the [installation guide](docs/JC-AUTOMATION.md#jc-112-profile) and follow the steps for your version. Updates are manual. The [LINEJS update plan](docs/LINEJS_UPSTREAM_AUTOMATION.md) describes proposed checks and rollback steps. Scheduled upgrades are off.

Preview updates reuse the same profile. [Switching back to an earlier build](docs/JC-AUTOMATION.md#jc-112-profile) keeps the current data. Check any pending sends before you switch. Before moving an encrypted profile, read the [recovery guide](docs/JC-PHASE-3.md). You’ll need the original system keyring.

[Report a bug](https://github.com/JasonLn0711/Liney-jc/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/JasonLn0711/Liney-jc/issues/new?template=feature_request.yml) · [Build and update policy](docs/UPDATE_FEED.md)

## Credits and license

JasonLn0711 maintains Liney JC, based on [Liney by Cytech Team Development](https://github.com/Cytech-Team/Liney/tree/fda5aa5789446675528ec0c8093ccf5b1c4f0122). JC adds separate profiles, encrypted storage, unread previews and agent and single-chat keys.

[The Liney License 1.1](LICENSE) applies to Liney and its covered modifications. See [contributor terms](CONTRIBUTING.md), the [corporate contributor agreement](CORPORATE-CONTRIBUTOR-AGREEMENT.md) and [third-party components](docs/JC-PHASE-3-supply-chain.md).
