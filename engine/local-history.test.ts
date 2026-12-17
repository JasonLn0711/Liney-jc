import { test, expect, afterEach, beforeEach } from "bun:test";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LineyDatabase, type DatabaseMessage } from "./database";
const key = Buffer.alloc(32, 84),
  a = "test",
  chatId = "room",
  id = "123";
const sentinel = "original-418299-回收檔";
const msg: DatabaseMessage = {
  id,
  chatId,
  text: sentinel,
  senderName: "小晴",
  senderId: "peer",
  createdTime: 1700000000000,
  kind: "dm",
  isMine: false,
};
const enabled = { enabled: true, media: true, all: true, days: 0 };
let db: LineyDatabase, dir: string;
const open = () => new LineyDatabase(join(dir, "fixture"), key);
const api = (method: string, params: Record<string, unknown> = {}) =>
  db.localHistory(a, method, { chatId, id, ...params }) as any;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jc-retention-"));
  db = open();
  db.upsertChat(a, {
    id: chatId,
    kind: "dm",
    name: "測試",
    unread: 3,
    lastMessageTime: msg.createdTime,
    preview: sentinel,
  });
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true });
});
test("opt in, import, edit stamps, recall, replay, restart, zero normal/agent exposure", () => {
  db.upsertMessage(a, { ...msg });
  expect(api("settings").enabled).toBe(false);
  expect(api("status", { ids: [id] })).toEqual([]);
  api("configure", { ...enabled, import: true });
  for (const [text, updatedTime] of [
    ["changed", 2],
    [sentinel, 3],
    ["changed", 2],
  ] as const)
    db.upsertMessage(a, { ...msg, text, updatedTime });
  const versions = api("get").versions;
  expect(versions.map((v: any) => v.body)).toEqual([sentinel, "changed", sentinel]);
  db.markMessageUnsent(a, chatId, id);
  db.upsertMessage(a, { ...msg, raw: { secret: sentinel }, filename: undefined });
  expect(JSON.stringify(db.getMessage(a, chatId, id))).not.toContain(sentinel);
  expect(JSON.stringify(db.listChats(a))).not.toContain(sentinel);
  expect(JSON.stringify(db.review(a, chatId, "preview.get", {}))).not.toContain(sentinel);
  expect(db.preview(a, chatId).messages).toHaveLength(0);
  const { token } = db.review(a, chatId, "access.set", { scope: "draft" }) as { token: string };
  const agent = (method: string) =>
    db.automate(a, { version: 1, tokens: [token], method, params: method === "messages.search" ? { query: sentinel, chatId } : { chatId } });
  expect(agent("messages.search")).toEqual([]);
  expect(agent("messages.list")).toEqual([]);
  expect(() => agent("localhistory.get")).toThrow();
  expect(db.preview(a, chatId).unread).toBe(3);
  db.close();
  db = open();
  expect(api("get").recalled).toBeGreaterThan(0);
  expect(api("get").versions).toEqual(versions);
  const hits = api("search", { filter: "edited", sender: "晴", query: "changed" });
  expect(hits[0].hit).toBe(versions[1].observed);
  expect(JSON.stringify(hits)).not.toContain("changed");
  expect(() => db.localHistory("other", "get", { id, chatId })).toThrow();
  for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file)).includes(sentinel)).toBe(false);
});
test("selected rooms, late delivery, hidden, disabled, self and placeholder exclusions", () => {
  api("configure", { ...enabled, all: false });
  db.upsertMessage(a, { ...msg });
  expect(api("settings").count).toBe(0);
  api("room", { allow: true });
  for (const more of [
    { isMine: true },
    { senderId: a },
    { raw: { lineyE2eeDecodeError: true } },
    { raw: { lineySystemNotification: true } },
    { status: "sending" as const },
  ])
    db.upsertMessage(a, { ...msg, ...more });
  expect(api("settings").count).toBe(0);
  db.markMessageUnsent(a, chatId, id);
  db.upsertMessage(a, { ...msg });
  expect(api("get").versions[0].source).toBe("late");
  expect(db.getMessage(a, chatId, id)?.unsent).toBe(true);
  db.setHiddenItem(a, "chat", chatId, true);
  expect(api("search", { global: true, chatId: "" })).toEqual([]);
  db.hideMessageForMe(a, chatId, "dm", id);
  db.upsertMessage(a, { ...msg });
  expect(() => api("get")).toThrow();
  api("configure", { ...enabled, enabled: false });
  db.upsertMessage(a, { ...msg, id: "999" });
  expect(api("settings").count).toBe(0);
});
test("encrypted attachment dedup, integrity, explicit deletion, expiry and reset", () => {
  api("configure", enabled);
  const data = Buffer.alloc(500000, 17);
  for (const k of [id, "456"]) {
    db.upsertMessage(a, { ...msg, id: k, contentType: 1 });
    db.history.media(a, chatId, k, "thumbnail", "image/png", "thumb.png", data);
    db.markMessageUnsent(a, chatId, k);
  }
  expect(api("settings").bytes).toBe(data.length);
  const digest = api("get").files[0].digest;
  expect(Buffer.from(api("file", { digest }).data, "base64").equals(data)).toBe(true);
  api("remove");
  expect(() => api("file", { digest })).toThrow();
  expect(api("settings").bytes).toBe(data.length);
  const sql = (db as any).db;
  sql.query("UPDATE history_chunks SET data='AA==' WHERE part=0").run();
  expect(() => api("file", { id: "456", digest })).toThrow();
  sql.query("UPDATE history_items SET first_at=1 WHERE id='456'").run();
  expect(api("impact", { days: 30 }).count).toBe(1);
  api("configure", { ...enabled, days: 30 });
  expect(sql.query("SELECT COUNT(*) n FROM history_chunks").get().n).toBe(0);
  db.upsertMessage(a, { ...msg });
  expect(api("settings").count).toBe(0);
  db.clearAccount(a);
  expect(api("settings").enabled).toBe(false);
});
test("retains more than the 12000-message cache limit, paging, group and openchat, clear suppression", () => {
  api("configure", enabled);
  db.upsertMessages(
    a,
    Array.from({ length: 12020 }, (_, i) => ({
      ...msg,
      id: String(i),
      chatId: i % 2 ? "g" : "o",
      kind: i % 2 ? "group" : "openchat",
      createdTime: msg.createdTime + i,
    })),
  );
  expect(db.pruneMessageCache(a).remaining).toBeLessThan(500);
  expect(api("settings").count).toBe(12020);
  db.markMessageUnsent(a, "o", "0");
  expect(api("search", { chatId: "o", filter: "recalled" })[0].id).toBe("0");
  expect(api("search", { chatId: "g", offset: 30 })[0].id).toBe("11959");
  api("clear", { chatId: "o", confirm: true });
  expect(api("settings").count).toBe(6010);
  db.clearHistory(a);
  db.upsertMessage(a, { ...msg, id: "1", chatId: "g", kind: "group" });
  expect(api("settings").count).toBe(0);
}, 60000);
test("DM aliases merge edits with recall and deletion precedence", () => {
  const from = "u" + "a".repeat(32),
    to = "u" + "b".repeat(32);
  api("configure", enabled);
  for (const c of [from, to]) {
    db.upsertChat(a, { id: c, kind: "dm", name: "Alias" });
    db.upsertMessage(a, { ...msg, chatId: c, text: c, updatedTime: c === from ? 2 : 1 });
    db.upsertMessage(a, { ...msg, id: "gone", chatId: c });
  }
  api("remove", { id: "gone", chatId: from });
  db.markMessageUnsent(a, from, id);
  expect(db.mergeTalkIdentity(a, from, to)).toBe(true);
  expect(api("get", { chatId: to }).versions.map((v: any) => v.body)).toEqual([from, to]);
  expect(() => api("get", { chatId: to, id: "gone" })).toThrow();
  expect(db.getMessage(a, to, id)?.unsent).toBe(true);
});
test("no history RPC on plaintext and no placeholder or ambiguous author", () => {
  const temporary = new LineyDatabase(":memory:");
  expect(() => temporary.localHistory(a, "configure", enabled)).toThrow();
  temporary.close();
  api("configure", enabled);
  for (const changes of [{ senderId: "" }, { text: "ข้อความใหม่", raw: { chunks: [] } }, { contentType: 18 }])
    db.upsertMessage(a, { ...msg, ...changes });
  expect(api("settings").count).toBe(0);
  db.upsertMessage(a, { ...msg, raw: { text: "  exact\n  " } });
  db.history.media(a, chatId, id, "file", "", "bad", Buffer.alloc(0));
  expect(api("settings").warning).toBe(true);
  expect(api("get").versions[0].body).toBe("  exact\n  ");
});

test("backfill opt-in, media failure warning, room exception and group departure", () => {
  db.upsertMessage(a, { ...msg, contentType: 1 });
  const seen: string[] = [];
  const backfill = (m: DatabaseMessage) => {
    seen.push(m.id);
    db.history.media(a, m.chatId, m.id, "thumbnail", "image/jpeg", "image", Buffer.from("thumb"));
  };
  db.localHistory(a, "configure", { ...enabled, import: true, media: false }, backfill);
  expect(seen).toEqual([]);
  db.localHistory(a, "configure", { ...enabled, import: true }, backfill);
  expect(seen).toEqual([id]);
  expect(api("get").files[0].variant).toBe("thumbnail");
  const warnings: string[] = [];
  db.history.onWarning = (account) => warnings.push(account);
  for (let i = 0; i < 2; i++) db.history.media(a, chatId, id, "file", "", "missing", Buffer.alloc(0));
  expect(warnings).toEqual([a]);
  api("room", { allow: false });
  db.upsertMessage(a, { ...msg, id: "new" });
  expect(api("roomCount")).toBe(1);
  api("room", { allow: true });
  db.deleteChat(a, chatId);
  db.upsertMessage(a, { ...msg, id: "after" });
  expect(api("roomCount")).toBe(1);
});
