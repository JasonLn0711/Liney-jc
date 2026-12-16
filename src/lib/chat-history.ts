import type { Message } from "../data/mock";
import { translateChatEvent, translateDisplayText, translateText, type AppLanguage } from "./i18n";
import { liveMessagePreview, type MessagePreviewLike } from "./message-presentation";

type Entry = MessagePreviewLike & {
  id: string; chatId?: string; createdTime: number; isMine: boolean;
  senderName?: string; filename?: string; unsent?: boolean; text?: string;
  e2eeDecodeError?: boolean; e2eeKeyMissing?: boolean;
};
export type HistoryPage = { messages: Entry[]; hasMore: boolean };
type Cursor = { beforeMessageId: string; beforeCreatedTime: number };

function lineFor(item: Entry, language: AppLanguage, peer: string, self = "", transcript = true, fallbackTime = "") {
  const date = new Date(item.createdTime);
  const day = [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
  const t = (key: string) => translateText(language, key);
  const sender = item.isMine ? self || t("คุณ") : item.senderName || peer || t("สมาชิก");
  const type = Number(item.contentType ?? 0);
  let body = item.text;
  if (item.unsent) body = "[" + t("ยกเลิกข้อความแล้ว") + "]";
  else if (item.e2eeDecodeError || item.e2eeKeyMissing) body = "[" + t("ไม่สามารถถอดรหัสข้อความ") + "]";
  else if (type === 18 && body) body = translateChatEvent(language, body);
  else if (type || !body) {
    const label = translateDisplayText(language, liveMessagePreview({...item,text:""}));
    const caption = item.text && !["IMAGE","VIDEO","AUDIO","FILE","STICKER","FLEX"].includes(item.text)
      && translateDisplayText(language,item.text) !== label && item.text !== item.filename ? item.text : "";
    body = ["[" + label + "]", item.filename, caption].filter(Boolean).join(" ");
  }
  if (!transcript) return body ?? "";
  const stamp = Number.isFinite(item.createdTime) ? day + " " + date.toTimeString().slice(0,5) : fallbackTime;
  return `[${stamp}] ${sender.replace(/[\r\n]+/g," ")}: ${body}`;
}

export function copyText(rows: Message[], language: AppLanguage, peer: string, self: string, transcript: boolean) {
  return rows.map(row => lineFor({
    ...row, createdTime: row.createdTime ?? NaN, isMine: row.author === "me",
  }, language, peer, self, transcript, row.time)).join("\n");
}

export async function chatHistory(
  chat: { id: string; name: string; kind: string }, language: AppLanguage,
  load: (cursor?: Cursor) => Promise<HistoryPage>, signal: AbortSignal, progress: (count: number) => void,
) {
  const rows = new Map<string, { time: number; line: string }>();
  let cursor: Cursor | undefined;
  for (;;) {
    signal.throwIfAborted();
    const page = await load(cursor);
    signal.throwIfAborted();
    let oldest: Entry | undefined;
    for (const item of page.messages) {
      if (!item.id || !Number.isFinite(item.createdTime) || (item.chatId && item.chatId !== chat.id)) throw Error("Invalid history page");
      if (rows.has(item.id)) continue;
      if (!oldest || item.createdTime < oldest.createdTime || (item.createdTime === oldest.createdTime && item.id < oldest.id)) oldest = item;
      rows.set(item.id, {time:item.createdTime, line:lineFor(item,language,chat.kind === "dm" ? chat.name : "")});
    }
    progress(rows.size);
    if (!page.hasMore) break;
    if (!oldest || (cursor && oldest.createdTime >= cursor.beforeCreatedTime && (oldest.createdTime !== cursor.beforeCreatedTime || oldest.id >= cursor.beforeMessageId))) throw Error("History cursor stalled");
    cursor = {beforeMessageId:oldest.id, beforeCreatedTime:oldest.createdTime};
  }
  const sorted = [...rows].sort(([a,x],[b,y])=>x.time-y.time || (a < b ? -1 : 1));
  const text = [chat.name, "", ...sorted.map(([,item])=>item.line), ""].join("\n");
  return {count:rows.size, data:new TextEncoder().encode(text)};
}
