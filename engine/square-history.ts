/**
 * Helpers for OpenChat (Square) history paging.
 *
 * `fetchSquareChatEvents` returns `SquareEvent` items where every event carries
 * its own `syncToken`. LINE reverses the page when `direction` is `BACKWARD`,
 * starting at the supplied token. Keeping the token next to the message lets a
 * later request ask for "everything older than this message" without walking
 * the whole room from the live tail.
 */

export const SQUARE_EVENT_TOKEN_KEY = "lineySquareEventToken";

export type SquareEventEnvelope = {
  message: Record<string, unknown>;
  senderName: string;
  isMine: boolean;
  reactionStatus: unknown;
  eventToken?: string;
};

type SquareEventLike = {
  type?: unknown;
  syncToken?: unknown;
  payload?: {
    receiveMessage?: Record<string, unknown>;
    sendMessage?: Record<string, unknown>;
    notificationMessage?: Record<string, unknown>;
  };
};

const asToken = (value: unknown): string | undefined => {
  const token = typeof value === "string" ? value.trim() : "";
  return token || undefined;
};

/** Pull the message envelope out of a square event, ignoring non-message events. */
export function squareEventEnvelope(event: unknown): SquareEventEnvelope | null {
  const value = event as SquareEventLike | null | undefined;
  const payload = value?.payload;
  const envelope = payload?.receiveMessage ?? payload?.sendMessage ?? payload?.notificationMessage;
  const squareMessage = envelope?.squareMessage as Record<string, unknown> | undefined;
  const message = (squareMessage?.message ?? squareMessage) as Record<string, unknown> | undefined;
  if (!message || typeof message !== "object" || typeof message.id === "undefined") return null;
  const type = String(value?.type ?? "");
  return {
    message,
    senderName: String((envelope as any)?.senderDisplayName ?? ""),
    isMine: type === "SEND_MESSAGE" || type === "1" || Boolean(payload?.sendMessage && !payload.receiveMessage),
    reactionStatus: (envelope as any)?.messageReactionStatus,
    eventToken: asToken(value?.syncToken),
  };
}

/** Copy a message payload with its event token attached for later paging. */
export function withSquareEventToken(
  raw: Record<string, unknown> | null | undefined,
  token: string | undefined,
): Record<string, unknown> {
  const base = raw && typeof raw === "object" ? raw : {};
  if (!token) return base;
  return { ...base, [SQUARE_EVENT_TOKEN_KEY]: token };
}

/** Read the token stored by `withSquareEventToken`. */
export function squareEventToken(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  return asToken((raw as Record<string, unknown>)[SQUARE_EVENT_TOKEN_KEY]);
}

export type SquareHistoryCandidate = { id: string; createdTime: number };

/**
 * Keep only messages older than the pivot, drop duplicates, and return them in
 * ascending conversation order.
 */
export function olderSquareHistory<T extends SquareHistoryCandidate>(
  items: readonly T[],
  pivot: SquareHistoryCandidate,
): T[] {
  const seen = new Set<string>();
  const older: T[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    const time = Number(item.createdTime ?? 0);
    if (time > pivot.createdTime) continue;
    if (time === pivot.createdTime && item.id >= pivot.id) continue;
    seen.add(item.id);
    older.push(item);
  }
  older.sort((left, right) => (
    Number(left.createdTime ?? 0) - Number(right.createdTime ?? 0)
    || left.id.localeCompare(right.id)
  ));
  return older;
}

// Square member IDs differ from Talk profile IDs. Only aggregates leave the engine.
export class SquareReads {
  private rooms = new Map<string, Map<string, bigint>>();

  clear() { this.rooms.clear(); }

  observe(event: { squareChatMid?: unknown; sMemberMid?: unknown; messageId?: unknown } | undefined, room: string) {
    const reader = asToken(event?.sMemberMid);
    const id = event?.messageId;
    if (!room || event?.squareChatMid !== room || !reader || reader.length > 128 ||
        typeof id !== "string" || !/^[1-9]\d{0,19}$/.test(id)) return false;
    let readers = this.rooms.get(room);
    if (!readers) {
      if (this.rooms.size >= 64) this.rooms.delete(this.rooms.keys().next().value!);
      this.rooms.set(room, readers = new Map());
    }
    const boundary = BigInt(id);
    if ((readers.get(reader) ?? 0n) >= boundary) return false;
    if (readers.size >= 5000 && !readers.has(reader)) readers.delete(readers.keys().next().value!);
    readers.set(reader, boundary);
    return true;
  }

  count(room: string, id: string, author: string, reported: unknown = 0) {
    const server = Number.isSafeInteger(reported) && Number(reported) > 0 ? Number(reported) : 0;
    const readers = this.rooms.get(room);
    if (!author || !readers || !/^[1-9]\d{0,19}$/.test(id)) return server;
    let observed = 0;
    const target = BigInt(id);
    for (const [member, boundary] of readers) if (member !== author && boundary >= target) observed++;
    return Math.max(server, observed);
  }
}
