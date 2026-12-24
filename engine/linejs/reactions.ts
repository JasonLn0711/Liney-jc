import type { MessageReaction } from "../../src/data/mock";

export const REACTION_CODES: Record<string, number> = {
  UNDO: 1, NICE: 2, LOVE: 3, FUN: 4, AMAZING: 5, SAD: 6, OMG: 7,
};

export function reactionTypeCode(value: unknown): number {
  if (value && typeof value === "object") value = (value as any).predefinedReactionType;
  const text = String(value ?? "").trim().toUpperCase();
  if (/^[1-7]$/.test(text)) return Number(text);
  return Object.hasOwn(REACTION_CODES, text) ? REACTION_CODES[text] : 0;
}

// Missing fields are partial updates. Only an explicit empty list clears a previous snapshot.
export function reactionSummaries(raw: unknown, selfMid: string): MessageReaction[] | undefined {
  if (!Array.isArray(raw)) return;
  const counts = new Map<number, MessageReaction>();
  for (const item of raw) {
    const type = reactionTypeCode(item?.reactionType ?? item?.type);
    if (type < 2) continue;
    const entry = counts.get(type) ?? { type, count: 0 };
    entry.count++;
    const from = item.fromUserMid ?? item.from ?? item.reactor?.mid;
    if (selfMid && (from?.mid ?? from?.id ?? from) === selfMid) entry.mine = true;
    counts.set(type, entry);
  }
  return [...counts.values()].sort((a, b) => a.type - b.type);
}

export function squareReactionSummaries(status: any): MessageReaction[] | undefined {
  const counts = status?.countByReactionType;
  if (!counts || typeof counts !== "object") return status?.totalCount === 0 ? [] : undefined;
  const mine = reactionTypeCode(status.myReaction?.type);
  return Object.entries(counts).flatMap(([key, value]) => {
    const type = reactionTypeCode(key);
    const count = Number(value);
    if (type < 2 || !Number.isSafeInteger(count) || count < 1) return [];
    return [{ type, count, ...(type === mine ? { mine: true } : {}) }];
  }).sort((a, b) => a.type - b.type);
}

export function talkReactionEvent(op: any, selfMid: string) {
  // Some notifications carry just the target and a compact reaction, others the entire message.
  const fields = [op.param1, op.param2, op.param3].map(value => String(value ?? "").trim());
  const data = fields.find(value => value.startsWith("{") && value.length <= 4096);
  let details;
  if (data) {
    try { details = JSON.parse(data); } catch { /* Recover from the room snapshot. */ }
  }
  const messageId = String(op.message?.id ?? op.messageId ?? details?.messageId
    ?? fields.find(value => /^\d{2,}$/.test(value)) ?? "").trim();
  const room = op.chatMid ?? op.chatId ?? details?.chatMid
    ?? fields.find(value => /^[cr][a-f\d]{32}$/i.test(value))
    ?? fields.find(value => value !== selfMid && /^u[a-f\d]{32}$/i.test(value));
  const type = reactionTypeCode(op.reactionType ?? details?.reactionType ?? details?.predefinedReactionType
    ?? details?.type ?? fields.find(value => reactionTypeCode(value)));
  const snapshot = reactionSummaries(op.message?.reactions ?? op.reactions, selfMid);
  return { messageId, room, type, snapshot };
}
