import { expect, test } from "bun:test";
import { LineyDatabase } from "../engine/database";

function setup() {
  const db = new LineyDatabase(":memory:");
  function room(id: string, kind: "dm" | "group" | "openchat") {
    db.upsertChat("x", { id, name: id, kind, unread: 2, lastMessageTime: 123 });
  }
  room("A", "dm");
  room("B", "dm");
  room("C", "group");
  room("O", "openchat");
  const manage = (action: string, p = {}) => db.clients("x", "clients." + action, p) as any;
  const state = () => manage("list");
  const profile = state().profile;
  const create = (p = {}) =>
    manage("create", {
      profile,
      name: "Codex",
      scope: "read",
      dm: true,
      group: false,
      include: [],
      exclude: ["B"],
      ...p,
    }).token;
  const call = (token: string, method = "chats.list", params = {}) =>
    db.automate("x", { version: 1, method, params, tokens: [token] });
  return { db, room, manage, state, profile, create, call };
}

test("named policies follow new chats, exclusions and hidden rooms, OpenChat is explicit", () => {
  const { db, room, manage, state, profile, create, call } = setup();
  try {
    const token = create();
    expect(JSON.stringify(state())).not.toContain(token);
    const ids = () => call(token).map((r) => r.id);
    expect(ids()).toEqual(["A"]);
    room("D", "dm");
    expect(ids()).toEqual(["A", "D"]);
    const edit = { profile, ...state().clients[0], group: true, include: ["O"] };
    manage("update", edit);
    expect(() => manage("update", edit)).toThrow();
    expect(ids()).toEqual(["A", "C", "D", "O"]);
    db.setHiddenItem("x", "chat", "A", true);
    expect(ids()).toEqual(["C", "D", "O"]);
    for (const chatId of ["A", "B"]) {
      for (const method of ["messages.history", "messages.list", "drafts.list"])
        expect(() => call(token, method, { chatId })).toThrow();
      expect(() => call(token, "messages.search", { chatId, query: "x" })).toThrow();
    }
    expect(() => call(token, "clients.revoke")).toThrow();
    expect(() => call(token, "drafts.create", { chatId: "C", text: "denied" })).toThrow();
    expect(() => create({ name: "codex" })).toThrow();
    expect(() => create({ name: "other", include: ["missing"] })).toThrow();
    expect(() => db.clients("y", "clients.create", edit)).toThrow();
    expect(() => db.automate("y", { version: 1, tokens: [token], method: "chats.list", params: {} })).toThrow();
    manage("revoke", { profile, ...state().clients[0] });
    expect(() => call(token)).toThrow();
  } finally {
    db.close();
  }
});

test("room keys and named agents never borrow ownership or write scopes", () => {
  const { db, manage, state, profile, create, call } = setup();
  try {
    const a = create({ scope: "draft" }),
      b = create({ name: "Other", scope: "draft" });
    const legacy = (db.review("x", "A", "access.set", { scope: "draft" }) as any).token;
    const chat = { chatId: "A" };
    const draft = call(a, "drafts.create", { ...chat, text: "draft" });
    expect((db.review("x", "A", "preview.get", {}) as any).drafts[0].agentName).toBe("Codex");
    for (const token of [b, legacy]) {
      expect(call(token, "drafts.list", chat)).toEqual([]);
      expect(() => call(token, "drafts.discard", { ...chat, id: draft.id, revision: 1 })).toThrow();
      expect(() =>
        db.automate("x", { version: 1, tokens: [a, token], method: "chats.list", params: {} }),
      ).toThrow();
    }
    expect(() => call(legacy, "messages.history", chat)).toThrow();
    const policy = () => ({ profile, ...state().clients.find((c) => c.name === "Codex") });
    manage("update", { ...policy(), scope: "read" });
    expect(() => call(a, "drafts.update", { ...chat, id: draft.id, revision: 1, text: "edit" })).toThrow();
    const { token } = manage("rotate", policy());
    expect(() => call(a)).toThrow();
    expect(call(token, "drafts.list", chat)).toEqual([]);
    expect((db.review("x", "A", "preview.get", {}) as any).drafts.length).toBe(1);
    db.revokeAgents("x");
    for (const key of [a, b, token, legacy]) expect(() => call(key)).toThrow();
  } finally {
    db.close();
  }
});

test("history pages survive timestamp ties and filter private rows before the limit", () => {
  const { db, create, call } = setup();
  try {
    const token = create();
    for (let i = 0; i < 209; i++) {
      db.upsertMessage("x", {
        id: String(i).padStart(3, "0"),
        chatId: "A",
        kind: "dm",
        text: "visible",
        createdTime: 50 + Math.floor(i / 150),
        isMine: false,
        unsent: i === 201,
        status: i === 202 ? "error" : "sent",
        raw: { private: "never expose" },
      });
    }
    db.hideMessageForMe("x", "A", "dm", "200");
    expect(call(token, "messages.search", { query: "visible" })).toHaveLength(100);
    expect(call(token, "messages.search", { query: "%" })).toHaveLength(0);
    const page = (before?: string) =>
      call(token, "messages.history", { chatId: "A", ...(before ? { before } : {}) });
    const latest = page(),
      middle = page(latest[0].id),
      first = page(middle[0].id);
    expect([latest.length, middle.length, first.length]).toEqual([100, 100, 6]);
    expect(page(first[0].id)).toEqual([]);
    const all = [...first, ...middle, ...latest];
    expect(all.map((m) => Number(m.id))).toEqual(
      Array.from({ length: 209 }, (_, i) => i).filter((i) => i < 200 || i > 202),
    );
    expect(JSON.stringify(all)).not.toContain("never expose");
    expect(() => page("200")).toThrow();
    expect(db.preview("x", "A").unread).toBe(2);
    db.clearHistory("x");
    expect(() => page()).toThrow();
  } finally {
    db.close();
  }
});
