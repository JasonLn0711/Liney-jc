// Run on Node, matching the installed SDK and Electron's Unix half-close semantics.
import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, chmodSync, lstatSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { createConnection } from "node:net";
import { crc32, deflateSync } from "node:zlib";
import { DesktopSessions } from "../electron/tool-session.mjs";
import { imageSource, PreviewBindings } from "../engine/attachment-preview";
import { SessionController } from "../engine/session-controller";
import { LineyDatabase } from "../engine/database";
import { receiveImage, watch } from "../automation/session.mjs";
import { sessionSocket, digest } from "../contracts/session-v1/wire.mjs";

function chunk(kind: string, b: Buffer) {
  const size = Buffer.alloc(4),
    check = Buffer.alloc(4);
  size.writeUInt32BE(b.length);
  const data = Buffer.concat([Buffer.from(kind), b]);
  check.writeUInt32BE(crc32(data));
  return Buffer.concat([size, data, check]);
}
function png(w = 30, h = 20) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.alloc((w * 3 + 1) * h, 144);
  for (let y = 0; y < h; y++) pixels[y * (w * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("tEXt", Buffer.from("comment\0PRIVATE_MARKER")),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const dir = mkdtempSync(join(tmpdir(), "jc-session-"));
const path = join(dir, sessionSocket);
const account = "synthetic",
  chatId = "room",
  viewId = "view";
const db = new LineyDatabase(":memory:");
const states: any[] = [];
const cache = new Map<string, string>();
const bindings = new PreviewBindings(cache, (s) => db.sessionImage(s.account, s.chatId, s.messageId));
let allowed = true,
  confirm = true,
  hold = false,
  waitForReply = () => {},
  replyHeld = () => {};
const worker = new SessionController(
  () => ({ account, database: db, canWatch: true }),
  bindings,
  (s) => desktop.update(s),
);
const desktop = new DesktopSessions({
  dir,
  allowed: () => allowed,
  confirm: async () => confirm,
  notify: (s: any) => states.push(s),
  call: async (args: any) => {
    const reply = await worker.handle(args);
    if (hold && args.request?.method === "events.next")
      await new Promise<void>((resume) => {
        waitForReply = resume;
        replyHeld();
      });
    return reply;
  },
});
process.env.LINEY_JC_IMAGE_BINARY = process.env.JC_SESSION_TEST_BINARY || resolve("electron/native/jc-image");
db.upsertChat(account, { id: chatId, name: "Fixture", kind: "dm", unread: 3 });
const source = {
  chatId,
  kind: "dm" as const,
  isMine: false,
  createdTime: 100,
  id: "image",
  contentType: 1,
  text: "",
  raw: { id: "image" },
};
db.upsertMessage(account, source);
function add(id: string) {
  const row = { ...source, id, contentType: 0, text: "PRIVATE_MARKER", createdTime: 1 };
  const fresh = db.commitLiveMessage(account, row);
  worker.arrival({
    account,
    chatId,
    kind: "dm",
    id,
    contentType: 0,
    fresh,
    stable: true,
    mine: false,
    suppressed: false,
  });
}
async function prepare(purpose = "watch", data = png()) {
  let options = {};
  if (purpose === "image") {
    const key = "talk:image";
    const url = "data:image/png;base64," + data.toString("base64");
    cache.set(key, url);
    const ticket = bindings.remember(
      imageSource(account, db.sessionImage(account, chatId, "image")!, key),
      url,
    );
    options = { ticket, messageId: "image" };
  }
  const result = await desktop.request("session.prepare", { chatId, purpose, viewId, ...options });
  const ids = { viewId, generation: result.generation };
  await desktop.request("session.arm", ids);
  const onPair = async (code: string) => {
    assert.match(code, /^\d{6}$/);
    assert.equal(await desktop.request("session.confirm", { ...ids, code, language: "zh-TW" }), true);
  };
  return { dir, onPair, ids, result };
}
function raw(data: string) {
  return new Promise<string>((resolve) => {
    const socket = createConnection(path);
    let reply = "";
    socket.on("data", (chunk) => {
      reply += chunk;
    });
    socket.on("error", () => socket.destroy());
    socket.once("close", () => resolve(reply));
    socket.once("connect", () => socket.end(data));
  });
}
function output(data: object) {
  console.log(JSON.stringify(data));
}
async function smoke() {
  assert(!existsSync(path));
  await assert.rejects(prepare("anything"));
  for (const type of ["symlink", "file", "unsafe"]) {
    if (type === "symlink") symlinkSync("missing", path);
    else if (type === "file") writeFileSync(path, "existing");
    else chmodSync(dir, 0o750);
    await assert.rejects(prepare());
    assert(!worker.active);
    if (type === "unsafe") chmodSync(dir, 0o700);
    else {
      assert(!lstatSync(path).isSocket());
      rmSync(path);
    }
  }
  const { ids, onPair } = await prepare();
  assert.equal(lstatSync(path).mode & 0o777, 0o600);
  await assert.rejects(prepare());
  await assert.rejects(
    desktop.request("session.confirm", { ...ids, code: "000000", language: "en", unexpected: "flag" }),
  );
  for (const malformed of [
    "{}\n{}\n",
    "x".repeat(2049),
    JSON.stringify({
      sessionVersion: 1,
      method: "session.open",
      params: { purpose: "image" },
      proof: "a".repeat(64),
    }) + "\n",
  ]) {
    const response = await raw(malformed);
    if (response) assert.equal(JSON.parse(response).code, "UNAVAILABLE");
  }
  const ctrl = new AbortController();
  const batch: any[] = [];
  await assert.rejects(
    watch({
      dir,
      signal: ctrl.signal,
      onPair: async (code: string) => {
        await onPair(code);
        add("one");
        add("one");
        add("two");
      },
      onBatch: async (events) => {
        batch.push(...events);
        ctrl.abort();
      },
    }),
    { code: "CANCELLED" },
  );
  assert.deepEqual(batch, [
    { seq: 1, type: "message.arrived" },
    { seq: 2, type: "message.arrived" },
  ]);
  assert(!worker.active && !existsSync(path));
  assert(!JSON.stringify(states).includes("PRIVATE_MARKER"));
  confirm = false;
  await assert.rejects(
    watch({
      ...(await prepare()),
      signal: new AbortController().signal,
      onBatch: async () => {
        throw Error();
      },
    }),
  );
  confirm = true;
  const cached = "data:image/png;base64," + png().toString("base64");
  const key = "talk:image";
  cache.set(key, cached);
  const exact = imageSource(account, db.sessionImage(account, chatId, "image")!, key);
  assert.equal(bindings.ticket(account, chatId, "image", cached), undefined);
  const ticket = bindings.remember(exact, cached)!;
  assert.equal(bindings.resolve(account, chatId, "image", ticket), cached);
  for (const [user, room] of [
    [account, "other"],
    ["other", chatId],
  ]) {
    assert.equal(bindings.ticket(user, room, "image", cached), undefined);
    assert.throws(() => bindings.resolve(user, room, "image", ticket));
  }
  assert.equal(bindings.remember(exact, cached.replace("png", "jpeg")), undefined);
  assert.throws(() => bindings.resolve(account, chatId, "image", ticket));
  const selection = await prepare("image");
  const delivered = await receiveImage({ ...selection, signal: new AbortController().signal });
  assert.equal(digest(delivered.bytes), selection.result.image.sha256);
  assert(!delivered.bytes.includes("PRIVATE_MARKER"));
  assert.equal(delivered.width, 30);
  assert.equal(delivered.height, 20);
  assert(!existsSync(path));
  assert.equal(states.at(-1).reason, "WRITTEN");
  const changed = await prepare("image");
  cache.set("talk:image", "data:image/png;base64," + png(24).toString("base64"));
  await assert.rejects(receiveImage({ ...changed, signal: new AbortController().signal }));
  assert(!worker.active && !existsSync(path));
  const race = await prepare();
  const abort = new AbortController();
  const barrier = new Promise<void>((resolve) => {
    replyHeld = resolve;
  });
  let unexpected = 0;
  hold = true;
  const pending = watch({
    ...race,
    signal: abort.signal,
    onPair: async (code) => {
      await race.onPair(code);
      add("race");
    },
    onBatch: async () => {
      unexpected++;
      throw Error("unexpected delivery");
    },
  });
  await barrier;
  allowed = false;
  await desktop.stop("REVOKED");
  waitForReply();
  abort.abort();
  await assert.rejects(pending, { code: "CANCELLED" });
  assert.equal(unexpected, 0);
  allowed = true;
  hold = false;
  assert(!existsSync(path) && !worker.active);
  assert.equal(db.preview(account, chatId).unread, 3);
  await delay(10);
  const handles = () =>
    process
      .getActiveResourcesInfo()
      .filter((k) => /PipeWrap|PipeServerWrap|Timeout/.test(k))
      .sort();
  const before = handles();
  for (let i = 0; i < 100; i++) {
    const { ids } = await prepare();
    assert(existsSync(path) && worker.active);
    await desktop.request("session.stop", { viewId: ids.viewId });
    assert(!existsSync(path) && !worker.active);
  }
  await delay(10);
  assert.deepEqual(handles(), before);
  output({
    checks: "desktop, private endpoint, revocation, SQLite, SDK, sanitized PNG",
    cycles: 100,
    ok: true,
  });
}
// Pause the consumer for two seconds while live commits continue at 100/s.
async function overload() {
  const { onPair } = await prepare();
  let calls = 0;
  let gapAt = 0;
  await assert.rejects(
    watch({
      dir,
      signal: AbortSignal.timeout(12000),
      onPair: async (code) => {
        await onPair(code);
        add("first");
      },
      onBatch: async (events) => {
        calls++;
        assert.deepEqual(events, [{ seq: 1, type: "message.arrived" }]);
        const start = performance.now();
        for (let i = 1; i <= 200; i++) {
          await delay(Math.max(0, start + 10 * i - performance.now()));
          add("fast" + i);
          if (!worker.active && !gapAt) gapAt = i;
        }
      },
    }),
    { code: "GAP", partial: true },
  );
  assert.equal(calls, 1);
  assert.equal(gapAt, 128);
  assert.equal(states.at(-1).reason, "GAP");
  assert(!worker.active && !existsSync(path));
  assert.equal(db.preview(account, chatId).unread, 3);
  output({ submitted: 201, batches: calls, stoppedAt: 1 + gapAt, reason: "GAP" });
}
// Includes the real helper, database lookup, validation and local socket.
// No renderer or human interaction time is included in these two intervals.
async function imageTiming() {
  const prepareMs: number[] = [];
  const pickupMs: number[] = [];
  const data = png(2000, 1000);
  for (let i = 0; i < 50; i++) {
    const started = performance.now();
    const { onPair, result } = await prepare("image", data);
    prepareMs.push(performance.now() - started);
    let picked = 0;
    const delivered = await receiveImage({
      dir,
      signal: AbortSignal.timeout(8000),
      onPair: async (code) => {
        await onPair(code);
        picked = performance.now();
      },
    });
    assert(picked > 0);
    pickupMs.push(performance.now() - picked);
    assert.equal(digest(delivered.bytes), result.image.sha256);
    assert.equal(delivered.width, 1280);
    assert.equal(delivered.height, 640);
    assert(!delivered.bytes.includes("PRIVATE_MARKER"));
    delivered.bytes.fill(0);
    assert(!worker.active && !existsSync(path));
  }
  const summary = (items: number[]) => {
    items.sort((a, b) => a - b);
    return { p95: items[47], max: items[49] };
  };
  output({ passes: 50, prepareMs: summary(prepareMs), pickupMs: summary(pickupMs) });
}
async function load() {
  const ctrl = new AbortController();
  const sent: number[] = [],
    elapsed: number[] = [];
  const begin = performance.now();
  const { onPair } = await prepare();
  let timer;
  try {
    await watch({
      dir,
      signal: ctrl.signal,
      onPair: async (code) => {
        await onPair(code);
        const start = performance.now();
        function tick() {
          const n = sent.length;
          sent.push(performance.now());
          add(String(n));
          if (sent.length < 3000)
            timer = setTimeout(tick, Math.max(0, start + sent.length * 100 - performance.now()));
          if (sent.length % 500 === 0) output({ submitted: sent.length, received: elapsed.length });
        }
        tick();
      },
      onBatch: async (events) => {
        for (const event of events) {
          assert.deepEqual(event, { seq: elapsed.length + 1, type: "message.arrived" });
          elapsed.push(performance.now() - sent[event.seq - 1]);
        }
        if (elapsed.length === 3000) ctrl.abort();
      },
    });
  } catch (error) {
    if (error.code !== "CANCELLED") throw error;
  } finally {
    clearTimeout(timer);
  }
  elapsed.sort((a, b) => a - b);
  assert.equal(elapsed.length, 3000);
  const p95 = elapsed[2849];
  output({ received: elapsed.length, ms: performance.now() - begin, p95, max: elapsed.at(-1) });
  assert(p95 <= 500);
}
// Long-running check kept out of the normal regression suite. This uses the
// real monotonic clock and the complete socket path, including shutdown.
async function expiry() {
  const start = performance.now();
  const { reason, processed } = await watch({
    ...(await prepare()),
    signal: AbortSignal.timeout(910000),
    onBatch: async () => assert.fail("unexpected event"),
  });
  assert.equal(reason, "ended");
  assert.equal(processed, 0);
  const elapsed = performance.now() - start;
  await delay(200);
  assert(elapsed >= 899900 && elapsed < 910000);
  assert(!worker.active && !existsSync(path));
  assert.equal(states.at(-1).reason, "ENDED");
  output({ reason, ms: elapsed, desktop: states.at(-1).reason, released: true });
}
async function idle() {
  const ctrl = new AbortController();
  const enabled = process.argv[2] === "idle";
  let promise;
  const start = performance.now(),
    cpu = process.cpuUsage();
  if (enabled)
    promise = watch({
      ...(await prepare()),
      signal: ctrl.signal,
      onBatch: async () => {
        throw Error();
      },
    }).catch((err) => {
      if (err.code !== "CANCELLED") throw err;
    });
  const rss: number[] = [];
  for (let i = 0; i < 120; i++) {
    await delay(5000);
    if (enabled) assert(worker.active);
    rss.push(process.memoryUsage.rss());
    if ((i + 1) % 24 === 0) output({ samples: rss.length, mode: process.argv[2] });
  }
  const usage = process.cpuUsage(cpu);
  const ms = performance.now() - start;
  output({
    mode: process.argv[2],
    ms,
    cpuPercent: (usage.user + usage.system) / 10 / ms,
    meanRSS: rss.reduce((a, b) => a + b, 0) / rss.length,
    maxRSS: Math.max(...rss),
  });
  ctrl.abort();
  await promise;
}
try {
  if (process.argv[2] === "load") await load();
  else if (process.argv[2] === "overload") await overload();
  else if (process.argv[2] === "image") await imageTiming();
  else if (process.argv[2] === "expiry") await expiry();
  else if (["idle", "control"].includes(process.argv[2])) await idle();
  else await smoke();
} finally {
  await desktop.stop();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
