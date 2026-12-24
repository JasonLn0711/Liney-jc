<img align="right" src="branding/icons/128x128.png" width="82" alt="Liney JC">

# Liney JC

An unofficial LINE desktop client for Ubuntu. Preview messages before marking them read, find saved originals after a recall, and review replies drafted by a local agent.

**Local Preview** [v1.16.1](#copy-messages)　·　**Download** [v1.14.2](https://github.com/JasonLn0711/Liney-jc/releases/tag/v1.3.25-jc.18)　·　**Stable** v1.4.0　·　[Images and videos](#media-copy)　·　[Version history](#jc-versions)　·　[Setup](#setup)

**Fixed in v1.16.1** · When you [drag across messages](#copy-messages), releasing the mouse now copies the selection even after a long scroll.

<a id="media-copy"></a>

## v1.16.0 · Copy an image or a whole video

Open a photo and press **Ctrl+C** to copy the image at its loaded resolution, including any edits. Zooming leaves the copied dimensions unchanged.

For a video, click the player and press **Ctrl+C** while playing or paused. Wait for **Video file copied**, then press **Ctrl+V** in Ubuntu Files or another app that accepts files. Paste within five minutes and before locking your screen or quitting Liney JC.

[Clipboard behavior and privacy](docs/JC-1.16.md#media-copy) · [Local build availability](docs/UPDATE_FEED.md#local-jc-116)

<a id="chat-shortcuts"></a>

## v1.15.0 · Find frequent chats and follow replies

In **Chats → All**, the four conversations you sent the most messages to over the last 72 hours appear above your pins. Direct chats and groups share the same ranking. Groups with only you are excluded. Hover over a photo to see your sent count. The badge shows unread messages.

<img src="docs/images/jc-chat-shortcuts.png" width="880" alt="Four chat shortcuts above the pinned list. Mia’s reply quotes Sam’s question, with reaction counts beneath the original messages.">

*In this example with simulated chats, Hiking Group is fourth with two unread messages. Click the quote in Mia’s reply to jump to Sam’s question.*

A pinned chat keeps its pin while it appears in the row. When it drops out of the top four, it returns to the pinned list. Reactions appear under your messages and other people’s messages. A green outline marks your own reaction.

[Ranking and reply behavior](docs/JC-1.15.md#ranking) · [Local build and download status](docs/UPDATE_FEED.md#local-jc-115)

## v1.14.2 · OpenChat delivery and read counts

A send confirmation and its history entry now share one bubble. After a disconnect, Liney JC checks uncertain OpenChat sends before you decide whether to retry. Read counts reflect the receipts LINE provides and may be incomplete in some rooms.

## v1.14.1 · Desktop startup fix

If Liney JC was running before sign-in, the [managed launcher](docs/UPDATE_FEED.md#v1141-preview) now waits for the background service to stop before opening the desktop.

## v1.14.0 · Keep your profile when you update

<img src="docs/images/jc-preview-update.png" width="880" alt="The Liney JC mascot carries an update package to a verification shield. An arrow leads to the same profile and two database backups.">

*Liney JC verifies the package and asks before restarting. Your chats and settings stay in the same profile.*

Open **Software updates** on the sign-in screen or **Settings → About** after signing in. You can check for updates, review what changed and choose when to restart. Before switching versions, Liney JC verifies a fresh database backup and deletes all but the two newest managed backups.

The public update feed is pending. Follow the [manual installation steps](docs/JC-AUTOMATION.md#ubuntu-升級) for now.

<a id="agent-keys"></a>

## v1.13.0 · One key per agent

Give Codex one key for the chats you choose. Change the selection later without pairing again.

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

**Several messages.** Hold the left mouse button on the first message until it turns green (about 0.35 seconds). Drag up or down, pausing near either edge to scroll. Release on the last message and wait for **Copied** and the message count. Press **Esc** before releasing to keep your clipboard unchanged.

<img src="docs/images/jc-copy-range.png" width="680" alt="Four messages highlighted in green. The banner shows how many messages will be copied on release.">

These four messages paste in chat order with local timestamps and sender names, even when you drag upward.

```text
[2026-12-16 14:08] Avery: Is Friday still good for you?
[2026-12-16 14:09] Alex: Yes. How about 3 pm?
[2026-12-16 14:10] Avery: Perfect. Let’s meet at the library.
[2026-12-16 14:11] Alex: I’ll bring the notes.
```

**Part of a message.** Drag immediately to highlight the words you want, then press **Ctrl+C**. Attachments appear as text labels or filenames in a copied conversation. Recalled messages show a recall notice. [Copying details](docs/JC-AUTOMATION.md#copy-messages)

**Photos and videos.** In [v1.16.0](#media-copy), **Ctrl+C** copies the open image or the focused video file. Check the destination before pasting a photo into a Liney JC chat. Pasting can send the photo immediately. [Earlier behavior in v1.15.0](docs/JC-1.15.md#media-copy)

## JC versions

Find your version in **Settings → About**. [Browse all 21 builds with dates, package numbers and detailed notes](docs/JC-VERSIONS.md).

| Version | Feature | What changed for you |
| --- | --- | --- |
| **v1.16.1** | [Copy long selections](docs/JC-VERSIONS.md#jc-1161) | Release to copy even when a drag lasts over five seconds. Local Preview. |
| **v1.16.0** | [Copy preview media](docs/JC-VERSIONS.md#jc-116) | Copy a PNG image or paste a whole video file. Local Preview. |
| **v1.15.0** | [Frequent chats and replies](docs/JC-VERSIONS.md#jc-115) | Open up to four chats, follow quoted originals and see reaction counts. |
| **v1.14.2** | [OpenChat delivery](docs/JC-VERSIONS.md#v1142--openchat-delivery) | Keep confirmed sends together and show available read counts. |
| **v1.14.1** | [Desktop startup](docs/UPDATE_FEED.md#v1141-preview) | Recover when graphical login skips the pre-login handoff. |
| **v1.14.0** | [Preview updates](docs/UPDATE_FEED.md) | Check for signed releases, approve a restart and keep your profile. The public feed awaits activation. |
| v1.13.0 | [Agent keys](#agent-keys) | Manage access across chats, exclude private conversations and browse older cached messages. |
| v1.12.0 | [Temporary access](docs/JC-AUTOMATION.md#jc-112) | Pair a tool for one chat using a six-digit code and desktop confirmation. [Setup and rollback on ARM64](docs/JC-AUTOMATION.md#jc-112-profile) |
| v1.11.0 | [Draft handoff](docs/JC-AUTOMATION.md#jc-111) | Compare concurrent edits in the existing preview. Take over a draft or check an interrupted save. [Local API v1](docs/JC-LOCAL-API.md) |
| v1.0.0–v1.10.0 | [Early releases](#early-releases) | Separate profiles, encrypted history, message controls, unread previews, copying and local tools. |

<a id="early-releases"></a>

### Before v1.11.0 · From private profiles to local tools

<img src="docs/images/jc-early-releases.png" width="880" alt="Six illustrated features in reading order. A locked profile, message actions, an unread preview, saved media, a copied conversation and a terminal with a draft pencil.">

*The top row follows the first private profile through unread previews. The bottom row shows how to revisit saved media, copy a conversation and work with local tools.*

| Versions | What you could do |
| --- | --- |
| v1.0.0–v1.2.1 | Run JC alongside Liney with a [separate profile](docs/JC-PHASE-1.md). Protect the session with the [system keyring](docs/JC-PHASE-2.md), keep local data after signing out and [encrypt chats and media](docs/JC-PHASE-3.md). The English interface gained missing labels and error messages. |
| v1.3.0–v1.4.0 | Hover to see [message actions](#jc-message-actions) and emoji reactions. Reply immediately, tell Reply and Forward apart by color, unsend a message, read 24-hour timestamps and export a chat as text. |
| v1.5.0 | [Preview and copy unread messages](docs/JC-AUTOMATION.md#agent-preview) without sending a read receipt. Choose which chats an agent can read and review drafts before sending. |
| v1.6.0–v1.7.0 | Enable [local history](docs/JC-AUTOMATION.md#local-history) to revisit saved messages and attachments after a recall. [Preview emoji, stickers, photos and videos](docs/JC-AUTOMATION.md#preview-media) with controls in your language. |
| v1.8.0–v1.9.0 | [Check recipient photos](docs/JC-AUTOMATION.md#forward-navigation), pick from up to five friend shortcuts and move between chats with ↑ and ↓ when the composer is empty. [Copy one message or a range](#copy-messages) with names and timestamps. |
| v1.10.0 | [Check the CLI](docs/JC-AUTOMATION.md#jc-110) without a chat key and review access before granting it. Preview builds cover x86-64 and ARM64, with local testing on Ubuntu ARM64. |

Read the [full version history](docs/JC-VERSIONS.md) or check the [build ledger](electron/jc-releases.json).

### JC message actions

Hover over a message. Choose **Reply** (curved arrow) to quote it in the same chat or **Forward** (three connected dots) to choose recipients. On your own messages, choose red **Unsend** and confirm to recall the message. Choose **More → Delete for me** to remove only your copy.

The **Forward** dialog ranks up to five friends by your share of messages exchanged over the past 72 hours. The [four shortcuts in Chats](#chat-shortcuts) use the number you sent. Selected names and photos stay visible as you search. When a photo is unavailable, initials take its place.

<img src="docs/images/jc-recipients.png" width="380" alt="Forward dialog with Emil and Casey checked in the shortcuts and listed below the search field.">

*Emil and Casey are selected. Choose × beside a name to remove that recipient before sending.*

With the message box empty, press **↑** or **↓** to browse the previous or next chat in the filtered list. Once you start typing, the arrows move the cursor.

Choose **Download chat history** in the conversation header to save available messages in chronological order. The plain text file lists attachments by type or filename. Save it in a private location.

## Setup

Use a reviewed Liney JC package for Ubuntu. Follow the [v1.14.2 installation steps](docs/UPDATE_FEED.md#v1142-preview) to update the launcher and service files. [LINEJS updates](docs/LINEJS_UPSTREAM_AUTOMATION.md) ship with reviewed desktop builds.

Preview updates reuse the same profile. [Switching back to an earlier build](docs/JC-AUTOMATION.md#jc-112-profile) keeps the current data. Check any pending sends before you switch. Before moving an encrypted profile, read the [recovery guide](docs/JC-PHASE-3.md). You’ll need the original system keyring.

[Report a bug](https://github.com/JasonLn0711/Liney-jc/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/JasonLn0711/Liney-jc/issues/new?template=feature_request.yml) · [Build and update policy](docs/UPDATE_FEED.md)

## Credits and license

[JasonLn0711](https://github.com/JasonLn0711) maintains Liney JC, based on [Liney by Cytech Team Development](https://github.com/Cytech-Team/Liney/tree/fda5aa5789446675528ec0c8093ccf5b1c4f0122). JC adds separate profiles, encrypted storage, unread previews and agent and single-chat keys.

[OpenAI Codex](https://github.com/codex) helped implement and test [Ctrl+C in media previews](#media-copy), including copying an image at its loaded resolution or a video as a complete file.

[The Liney License 1.1](LICENSE) applies to Liney and its covered modifications. See [contributor terms](CONTRIBUTING.md), the [corporate contributor agreement](CORPORATE-CONTRIBUTOR-AGREEMENT.md) and [third-party components](docs/JC-PHASE-3-supply-chain.md).
