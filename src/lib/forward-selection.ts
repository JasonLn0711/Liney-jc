import type { Chat } from "../data/mock";

export function forwardCandidates(
  chats: Chat[],
  friends: Chat[],
  options: { currentChatId: string; showOpenChat: boolean },
): Chat[] {
  const seen = new Map<string, Chat>();
  for (const chat of [...friends, ...chats]) {
    if (!chat?.id) continue;
    if (chat.id === options.currentChatId) continue;
    if (chat.kind === "openchat" && !options.showOpenChat) continue;
    const existing = seen.get(chat.id);
    if (!existing) seen.set(chat.id, chat);
    else if (!existing.avatarUrl && chat.avatarUrl) seen.set(chat.id, { ...existing, avatarUrl: chat.avatarUrl });
  }
  return [...seen.values()];
}

export function filterForwardCandidates(items: Chat[], query: string): Chat[] {
  const needle = query.trim().toLocaleLowerCase("th");
  if (!needle) return items;
  return items.filter((item) => `${item.name} ${item.subtitle ?? ""}`.toLocaleLowerCase("th").includes(needle));
}

export function toggleForwardTarget(selected: string[], chatId: string): string[] {
  if (!chatId) return selected;
  return selected.includes(chatId) ? selected.filter((id) => id !== chatId) : [...selected, chatId];
}
