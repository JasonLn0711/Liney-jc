import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LineyDatabase } from "./database";
import { serveAutomation } from "../electron/automation.mjs";
import { Liney } from "../automation/sdk.mjs";
import { spawn } from "node:child_process";

test("agent cache, human review, revocation and isolated CLI/MCP", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jc-test-"));
  const account = "fixture",
    chatId = "room";
  const db = new LineyDatabase(join(dir, "db"), Buffer.alloc(32, 17));
  db.upsertChat(account, { id: chatId, name: "研究", kind: "dm", unread: 3, lastMessageTime: 42 });
  db.upsertMessage(account, {
    id: "123",
    kind: "dm",
    chatId,
    text: "data only",
    createdTime: 42,
    isMine: false,
    raw: { secret: "not exposed" },
  });
  const server = serveAutomation(dir, (req: any) => db.automate(account, req));
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const grant = (scope: string) =>
      (db.review(account, chatId, "access.set", { scope }) as { token: string }).token;
    const read = Liney.connect({ dir, token: grant("read") });
    expect((await read.messages.list({ chatId }))[0].text).toBe("data only");
    await expect(read.drafts.create({ chatId, text: "no" })).rejects.toThrow();
    const token = grant("draft");
    const api = Liney.connect({ dir, token });
    await expect(read.chats.list()).rejects.toThrow();
    for (const method of [
      "message.send",
      "chat.mark_read",
      "access.set",
      "auth.token",
      "jc.internal.reset",
      "drafts.fake",
    ]) {
      expect(() => db.automate(account, { version: 1, tokens: [token], method, params: { chatId } })).toThrow();
    }
    await expect(api.messages.list({ chatId: "wrong" })).rejects.toThrow();
    expect(JSON.stringify(await api.messages.search({ query: "data" }))).not.toContain("secret");
    const d = await api.drafts.create({ chatId, text: "private draft", replyTo: "123" });
    expect((await api.drafts.show({ chatId, id: d.id })).revision).toBe(1);
    const update = await api.drafts.update({ ...d, text: "revised" });
    await expect(api.drafts.discard(d)).rejects.toThrow();
    expect(db.stats(account).pending).toBe(0);
    expect(db.preview(account, chatId).unread).toBe(3);
    const run = (args: string[], input = "") =>
      new Promise<string>((resolve, reject) => {
        const child = spawn("node", ["automation/liney.mjs", ...args], {
          env: { ...process.env, LINEY_DIR: dir, LINEY_TOKEN: token },
        });
        let output = "";
        child.stdout.on("data", (data) => (output += data));
        child.on("close", (code) => (code ? reject(new Error("cli failed")) : resolve(output)));
        child.stdin.end(input);
      });
    expect(JSON.parse(await run(["chats", "list", "--unread", "--json"]))[0].unread).toBe(3);
    const rpc = await run(
      ["mcp"],
      [
        { id: 1, method: "initialize" },
        { method: "notifications/initialized" },
        { id: 2, method: "tools/list" },
        { id: 3, method: "tools/call", params: { name: "liney_messages_list", arguments: { chatId } } },
        { id: 4, method: "tools/call", params: { name: "liney_message_send", arguments: { chatId } } },
      ]
        .map((msg) => JSON.stringify({ jsonrpc: "2.0", ...msg }))
        .join("\n") + "\n",
    );
    const out = rpc
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).result);
    expect(out[1].tools).toHaveLength(8);
    expect(out[2].content[0].text).toContain("data only");
    expect(out[3].isError).toBe(true);
    const record = {
      localId: d.id,
      chatId,
      kind: "dm" as const,
      contentType: 0,
      text: "approved",
      relatedMessageId: "123",
      status: "queued" as const,
      createdAt: 1,
      updatedAt: 1,
      attempts: 0,
      fingerprint: "test",
    };
    expect(() => db.approveDraft(account, record, d.revision)).toThrow();
    db.approveDraft(account, record, update.revision);
    expect(() => db.approveDraft(account, record, update.revision)).toThrow();
    expect(db.stats(account).pending).toBe(1);
    expect(await api.drafts.list({ chatId })).toHaveLength(0);
    grant("off");
    await expect(api.chats.list()).rejects.toThrow();
    expect(readFileSync(join(dir, "db")).includes("private draft")).toBe(false);
  } finally {
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hidden, recalled and failed messages stay private, human edits take ownership", () => {
  const db = new LineyDatabase(":memory:");
  try {
    const account = "a",
      chatId = "room";
    db.upsertChat(account, { id: chatId, kind: "dm", name: "A", unread: 4 });
    for (const id of ["1", "2", "3", "4"]) {
      db.upsertMessage(account, {
        id,
        chatId,
        kind: "dm",
        createdTime: Number(id),
        isMine: id === "3",
        text: "item " + id,
        unsent: id === "2",
        status: id === "3" ? "error" : "sent",
      });
    }
    db.hideMessageForMe(account, chatId, "dm", "1");
    const { token } = db.review(account, chatId, "access.set", { scope: "draft" }) as { token: string };
    const request = (method: string, params = {}) =>
      db.automate(account, { version: 1, tokens: [token], method, params: { chatId, ...params } });
    expect(request("messages.list")).toMatchObject([{ id: "4" }]);
    expect(request("messages.search", { query: "item" })).toMatchObject([{ id: "4" }]);
    expect(() => request("drafts.create", { replyTo: "2", text: "no" })).toThrow();
    const d = request("drafts.create", { replyTo: "4", text: "AI" }) as { id: string; revision: number };
    expect(db.draftRooms(account)).toEqual([chatId]);
    db.review(account, chatId, "drafts.update", { ...d, text: "human edit" });
    expect(request("drafts.list")).toEqual([]);
    expect(() => request("drafts.discard", { id: d.id, revision: 2 })).toThrow();
    const other = request("drafts.create", { text: "another" });
    expect(() => request("messages.list", { extra: true })).toThrow();
    expect(request("drafts.discard", {id: other.id, revision: other.revision})).toEqual({ discarded: true });
    db.setHiddenItem(account, "chat", chatId, true);
    expect(() => request("messages.list")).toThrow();
    db.setHiddenItem(account, "chat", chatId, false);
    expect(db.preview(account, chatId).unread).toBe(4);
    expect(db.stats(account).pending).toBe(0);
    db.deleteHistory(account);
    expect(db.draftRooms(account)).toEqual([]);
    expect(() => request("chats.list")).toThrow();
  } finally {
    db.close();
  }
});
