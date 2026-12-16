<img align="right" src="branding/icons/128x128.png" width="82" alt="Liney JC">

# Liney JC

An unofficial LINE desktop client for Ubuntu. Preview messages before marking them read, find saved originals after a recall, and review replies drafted by a local agent.

**Daily preview** v1.8.0　·　**Stable** v1.4.0　·　[Version history](#jc-versions)　·　[Setup](#setup)

## Preview a conversation

Select the **gray eye** beside a chat. You can copy text, enlarge a photo or play a video. Choose **Close** to keep the chat unread or **Mark as read** when you’re ready. Selecting the chat name opens the regular conversation.

<img src="docs/images/jc-unread-preview.png" width="720" alt="A preview with an emoji, a sticker and a photo. The footer shows two unread messages, Close and Mark as read.">

*Sample conversation in v1.7.0. The unread count stays visible while you browse.*

- **Local history** · Turn on message retention in Privacy settings. Select **View original** beside a recall notice to see a copy saved on this device.
- **Drafts** · Grant read or draft access per chat. Review and edit a draft on the desktop before sending. [CLI, SDK and MCP guide](docs/JC-AUTOMATION.md#agent-preview)

## JC versions

Find your version in **Settings → About**.

| Version | Feature | What changed for you |
| --- | --- | --- |
| **v1.8.0** | [Forwarding and navigation](docs/JC-AUTOMATION.md#forward-navigation) | Check recipient photos, pick from up to five friends and browse chats with ↑ and ↓ in an empty message box. |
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

When forwarding, the shortcuts rank friends by your share of messages exchanged over the past 72 hours. Selected names and photos stay visible as you search. Select × to remove someone before forwarding.

With the message box empty, press **↑** or **↓** to browse the previous or next chat in the filtered list. Once you start typing, the arrows move the cursor.

Choose **Download chat history** in the conversation header to save available messages in chronological order. The plain text file lists attachments by type or filename. Save it in a private location.

## Setup

Use a reviewed Liney JC package for Ubuntu. Check the package checksum against the [installation guide](docs/JC-AUTOMATION.md#ubuntu-升級) and follow the steps for your version. Updates are manual.

Before moving an encrypted profile, read the [recovery guide](docs/JC-PHASE-3.md). You’ll need the original system keyring.

[Report a bug](https://github.com/JasonLn0711/Liney-jc/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/JasonLn0711/Liney-jc/issues/new?template=feature_request.yml) · [Build and update policy](docs/UPDATE_FEED.md)

## Credits and license

JasonLn0711 maintains Liney JC, based on [Liney by Cytech Team Development](https://github.com/Cytech-Team/Liney/tree/fda5aa5789446675528ec0c8093ccf5b1c4f0122). JC adds separate profiles, encrypted storage, unread previews and room-specific agent access.

[The Liney License 1.1](LICENSE) applies to Liney and its covered modifications. See [contributor terms](CONTRIBUTING.md), the [corporate contributor agreement](CORPORATE-CONTRIBUTOR-AGREEMENT.md) and [third-party components](docs/JC-PHASE-3-supply-chain.md).
