# Local API v1 · Liney JC

Generated from contracts/local-v1. Use the SDK, CLI or MCP over the private socket. See [the automation guide](JC-AUTOMATION.md#local-api-v1) for authentication, errors and rollback.

| Operation | Required | Optional | Result | Scope | Behavior |
| --- | --- | --- | --- | --- | --- |
| chats.list | – | unreadOnly | Chat[] | read | Latest first. Ties follow grant order. Unread is a room count. |
| messages.list | chatId | limit | Message[] | read | Last 1–100 cached rows (default 50), then exclude recalled or unsent rows. Oldest first. |
| messages.history | chatId | before, limit | Message[] | read | Named agent only. Up to 100 visible cached messages, oldest first. Use the first ID as before until empty. |
| messages.search | query | chatId | Match[] | read | Literal cache search. Latest 100 across rooms. Ties follow grant order, then descending message ID. |
| drafts.list | chatId | – | Draft[] | owner | Own drafts in creation order. |
| drafts.show | chatId, id | – | Draft | owner | One visible draft. |
| drafts.create | chatId, text | replyTo | Draft | create | Up to 20 drafts per room. Optional target must be in the last 100 visible cache candidates. |
| drafts.update | chatId, id, revision, text | – | Draft | edit | Replace own text at the expected revision. Reply target stays fixed. |
| drafts.discard | chatId, id, revision | – | Discard | edit | Remove one owned draft at the expected revision. |

## Wire results

~~~ts
export type Chat = { id: string; name: string; kind: "dm" | "group" | "openchat"; unread: number; latest: number };
export type Message = { id: string; text: string; isMine: boolean; createdTime: number; senderName?: string; contentType?: number };
export type Match = { chatId: string; id: string; text: string; isMine: boolean; createdTime: number; senderName?: string };
export type Draft = { chatId: string; id: string; revision: number; text: string; replyTo: string | null };
export type Discard = { discarded: true };
~~~

Use nonempty string IDs and positive safe integer revisions. Draft text is trimmed, limited to 5000 UTF-16 units and excludes NUL. Use stdin for private text. Classification as owner requires the current grant. Both create and edit require draft scope. Human handoff removes tool visibility. Never retry an unconfirmed mutation automatically.
