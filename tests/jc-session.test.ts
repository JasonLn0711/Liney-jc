import { test, expect } from "bun:test";
import { LineyDatabase } from "../engine/database";
import { ToolSession } from "../engine/tool-session";
import { SessionController } from "../engine/session-controller";
import { PreviewBindings, imageSource } from "../engine/attachment-preview";
import { parseLine, validateRequest, validateReply, success } from "../automation/session-wire.mjs";

const proof = "a".repeat(64);
const request = (method: string, params: object = {}, key = proof) => ({
  sessionVersion: 1,
  method,
  params,
  proof: key,
});
function fixture(purpose: "image" | "watch" = "watch", valid = (_ids: string[]) => true) {
  let time = 0;
  const states: any[] = [];
  const session = new ToolSession({
    account: "a",
    chatId: "r",
    kind: "dm",
    purpose,
    generation: "one",
    valid,
    notify: (s) => states.push(s),
    now: () => time,
    code: () => "009456",
    image: purpose === "image" ? Buffer.alloc(40) : undefined,
  });
  const call = (method: string, params: object = {}, key = proof) =>
    session.dispatch(request(method, params, key));
  const arrival = (id: string, extra = {}) =>
    session.arrive({
      account: "a",
      chatId: "r",
      kind: "dm",
      id,
      contentType: 0,
      mine: false,
      stable: true,
      fresh: true,
      suppressed: false,
      ...extra,
    });
  async function pair() {
    expect((await call("session.open", { purpose })).result.code).toBe("009456");
    expect(session.verify("009456")).toBe(true);
    session.approve();
  }
  return {
    session,
    states,
    call,
    arrival,
    pair,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
test("wire rejects duplicate names, non-UTF8, oversized frames and desktop fields", () => {
  const good = JSON.stringify(request("events.next", { after: 0 })) + "\n";
  expect(validateRequest(parseLine(Buffer.from(good), 2048)).method).toBe("events.next");
  for (const bytes of [
    Buffer.from(good + good),
    Buffer.from(good.replace('"after":', '"after":1,"after":')),
    Buffer.from(good.replace("after", "\\u0061fter")),
    Buffer.from([255, 10]),
    Buffer.alloc(2049),
  ]) {
    expect(() => parseLine(bytes, 2048)).toThrow();
  }
  for (const invalid of [
    request("access.set"),
    request("events.next", { after: 1.2 }),
    request("attachments.receive", { path: "private" }),
    request("session.open", { purpose: "watch", chatId: "b" }),
    request("drafts.create"),
    request("message.send"),
    request("preview.media"),
    request("chat.mark_read"),
    { ...request("session.stop"), sessionVersion: 2 },
  ])
    expect(() => validateRequest(invalid)).toThrow();
  expect(() =>
    validateReply(
      success({ next: 1, events: [{ type: "message.arrived", seq: 1, text: "data" }] }),
      request("events.next", { after: 0 }),
    ),
  ).toThrow();
});
test("proof, code, expiry, approval and revocation are separate checks", async () => {
  const { session, states, call } = fixture();
  expect((await call("session.open", { purpose: "image" })).ok).toBe(false);
  expect((await call("session.open", { purpose: "watch" })).ok).toBe(true);
  expect((await call("session.open", { purpose: "watch" })).ok).toBe(false);
  expect((await call("events.next", { after: 0 })).ok).toBe(false);
  expect((await call("session.stop", {}, "b".repeat(64))).ok).toBe(false);
  for (let i = 0; i < 3; i++) expect(session.verify("123456")).toBe(false);
  expect(session.closed).toBe(true);
  expect(JSON.stringify(states)).not.toContain("009456");
  expect(JSON.stringify(states)).not.toContain(proof);
  const other = fixture();
  await other.call("session.open", { purpose: "watch" });
  other.advance(60000);
  expect(other.session.verify("009456")).toBe(false);
  expect(() => other.session.approve()).toThrow();
});
test("real cache only admits visible, committed, first arrivals in the selected room", async () => {
  const db = new LineyDatabase(":memory:");
  const { session, call, pair, arrival } = fixture("watch", (ids) => db.sessionVisible("a", "r", "dm", ids));
  try {
    db.upsertChat("a", { id: "r", kind: "dm", name: "fixture", unread: 3 });
    const row = { id: "123", kind: "dm" as const, chatId: "r", createdTime: 1, isMine: false, text: "secret" };
    const old = db.review("a", "r", "access.set", { scope: "draft" }) as { token: string };
    await pair();
    expect((await call("events.next", { after: 0 }, old.token)).ok).toBe(false);
    expect(db.commitLiveMessage("a", row)).toBe(true);
    expect(db.commitLiveMessage("a", row)).toBe(false);
    for (const flags of [
      { mine: true },
      { chatId: "s" },
      { account: "b" },
      { kind: "group" },
      { contentType: 7 },
      { suppressed: true },
      { fresh: false },
    ])
      arrival("invalid", flags);
    arrival("123");
    arrival("123");
    expect((await call("events.next", { after: 0 })).result).toEqual({
      next: 1,
      events: [{ seq: 1, type: "message.arrived" }],
    });
    db.hideMessageForMe("a", "r", "dm", "123");
    expect((await call("events.next", { after: 0 })).ok).toBe(false);
    expect(session.closed).toBe(true);
    expect(db.preview("a", "r").unread).toBe(3);
    expect(db.stats("a").pending).toBe(0);
  } finally {
    session.stop();
    db.close();
  }
});
test("only an acknowledged complete batch advances a cursor, stalled readers get a gap", async () => {
  const { pair, call, arrival, session, advance } = fixture();
  await pair();
  for (let i = 0; i < 19; i++) arrival(String(i));
  const first = await call("events.next", { after: 0 });
  expect(first.result.next).toBe(16);
  expect(await call("events.next", { after: 0 })).toEqual(first);
  expect((await call("events.next", { after: 12 })).ok).toBe(false);
  advance(29000);
  expect((await call("events.next", { after: 16 })).result.next).toBe(19);
  advance(31000);
  expect((await call("events.next", { after: 19 })).code).toBe("GAP");
  expect(session.closed).toBe(true);
  const limited = fixture();
  await limited.pair();
  for (let i = 0; i < 128; i++) limited.arrival(String(i));
  expect(limited.session.closed).toBe(false);
  limited.arrival("129");
  expect(limited.session.status().reason).toBe("GAP");
});
test("parallel pulls, unknown ID, in-flight cancellation and single image redemption", async () => {
  const watch = fixture();
  await watch.pair();
  const wait = watch.call("events.next", { after: 0 });
  expect((await watch.call("events.next", { after: 0 })).code).toBe("BUSY");
  watch.arrival("no-origin", { stable: false });
  expect((await wait).code).toBe("GAP");
  const image = fixture("image");
  await image.pair();
  expect((await image.call("events.next", { after: 0 })).ok).toBe(false);
  const results = await Promise.all([image.call("attachments.receive"), image.call("attachments.receive")]);
  expect(results.filter((r) => r.ok).length).toBe(1);
  image.session.stop();
});

test("the oldest unacknowledged item expires even when the consumer stays connected", async () => {
  const f = fixture();
  await f.pair();
  f.arrival("one");
  const initial = await f.call("events.next", { after: 0 });
  for (const dt of [29000, 29000, 1999]) {
    f.advance(dt);
    expect(await f.call("events.next", { after: 0 })).toEqual(initial);
  }
  f.advance(1);
  expect((await f.call("events.next", { after: 0 })).code).toBe("GAP");
  expect(f.session.closed).toBe(true);
});

test("delivery history is bounded even when every batch is acknowledged promptly", async () => {
  const f = fixture();
  await f.pair();
  for (let after = 0; after < 4096; after += 16) {
    f.advance(1001);
    for (let n = 1; n <= 16; n++) f.arrival(String(after + n));
    const { result } = await f.call("events.next", { after });
    expect(result.next).toBe(after + 16);
    expect(result.events.length).toBe(16);
  }
  f.arrival("1");
  expect(f.session.closed).toBe(false);
  f.arrival("4097");
  expect(f.session.status().reason).toBe("GAP");
});

test("pending callbacks cannot extend a watch, a pairing or a single image pickup", async () => {
  const watch = fixture();
  await watch.pair();
  const waiting = watch.call("events.next", { after: 0 });
  watch.advance(900000);
  expect((await watch.call("session.await")).code).toBe("ENDED");
  expect((await waiting).code).toBe("ENDED");
  expect(watch.session.closed).toBe(true);
  const unconfirmed = fixture();
  await unconfirmed.call("session.open", { purpose: "watch" });
  expect(unconfirmed.session.verify("009456")).toBe(true);
  unconfirmed.advance(60000);
  expect(() => unconfirmed.session.approve()).toThrow();
  const image = fixture("image");
  await image.pair();
  image.advance(30000);
  expect((await image.call("attachments.receive")).code).toBe("ENDED");
  expect(image.session.closed).toBe(true);
});

test("a sustained rate violation closes the lease, removed items invalidate their room only", async () => {
  const f = fixture();
  await f.pair();
  f.arrival("one");
  for (let i = 0; i < 4; i++) expect((await f.call("events.next", { after: 0 })).ok).toBe(true);
  for (let i = 0; i < 8; i++) expect((await f.call("events.next", { after: 0 })).code).toBe("RATE_LIMITED");
  expect(f.session.status().reason).toBe("GAP");
  const other = fixture();
  await other.pair();
  other.arrival("same-id");
  other.session.invalidateMessage("different-room", "same-id");
  expect(other.session.closed).toBe(false);
  other.session.invalidateMessage("r", "same-id");
  expect(other.session.status().reason).toBe("GAP");
});

test("image retrieval requires the exact visible primary key and an unambiguous room", () => {
  const db = new LineyDatabase(":memory:");
  try {
    const image = {
      id: "shared",
      chatId: "room",
      kind: "dm" as const,
      createdTime: 2,
      text: "",
      contentType: 1,
      isMine: false,
    };
    for (const account of ["owner", "another"]) {
      db.upsertChat(account, { id: "room", name: "Room", kind: "dm" });
      db.upsertMessage(account, image, "alias");
    }
    expect(db.sessionImage("owner", "room", "alias")).toBeNull();
    expect(db.sessionImage("owner", "room", "shared")?.id).toBe("shared");
    db.hideMessageForMe("another", "room", "dm", "shared");
    expect(db.sessionImage("another", "room", "shared")).toBeNull();
    expect(db.sessionImage("owner", "room", "shared")?.id).toBe("shared");
    db.upsertChat("owner", { id: "other", name: "Other", kind: "dm" });
    db.upsertMessage("owner", { ...image, chatId: "other" });
    expect(db.sessionImage("owner", "room", "shared")).toBeNull();
    expect(db.sessionImage("owner", "other", "shared")).toBeNull();
  } finally {
    db.close();
  }
});

test("revocation during image processing wipes late results and leaves a newer lease intact", async () => {
  const database = new LineyDatabase(":memory:");
  let account = "owner";
  const chatId = "room";
  const messageId = "image";
  const key = "talk:" + messageId;
  const url =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUAAAAECAIAAADJUWIXAAAAEElEQVR4nGNITEpGRgwk8gHfNhb5TovIgAAAAABJRU5ErkJggg==";
  const cache = new Map([[key, url]]);
  const bindings = new PreviewBindings(cache, (s) => database.sessionImage(s.account, s.chatId, s.messageId));
  let complete!: (value: Buffer) => void;
  let cancelled = false;
  const worker = new SessionController(
    () => ({ account, database, canWatch: true }),
    bindings,
    () => {},
    async (_url, signal) => {
      signal.addEventListener("abort", () => {
        cancelled = true;
      });
      return new Promise<Buffer>((done) => {
        complete = done;
      });
    },
  );
  try {
    database.upsertChat(account, { id: chatId, name: "Synthetic", kind: "dm" });
    database.upsertMessage(account, {
      id: messageId,
      chatId,
      kind: "dm",
      createdTime: 3,
      text: "",
      contentType: 1,
      isMine: false,
    });
    const ticket = bindings.remember(
      imageSource(account, database.sessionImage(account, chatId, messageId)!, key),
      url,
    );
    expect(ticket).toBeTruthy();
    const pending = worker.handle({
      action: "prepare",
      generation: "first",
      purpose: "image",
      chatId,
      messageId,
      ticket,
    });
    worker.stop("REVOKED", "first");
    expect(cancelled).toBe(true);
    await worker.handle({ action: "prepare", generation: "second", purpose: "watch", chatId });
    const late = Buffer.from("late-image");
    complete(late);
    await expect(pending).rejects.toThrow();
    expect(late.every((x) => x === 0)).toBe(true);
    worker.stop("STOPPED", "first");
    expect(worker.active).toBe(true);
    await worker.handle({ action: "arm", generation: "second" });
    const dispatch = (method: string, params = {}) =>
      worker.handle({ action: "dispatch", generation: "second", request: request(method, params) });
    expect((await dispatch("session.open", { purpose: "watch" })).ok).toBe(true);
    account = "different";
    expect((await dispatch("session.await")).ok).toBe(false);
    expect(worker.active).toBe(false);
  } finally {
    worker.stop();
    database.close();
  }
});
