import { afterEach, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LineyDatabase } from "./database";
import { Database } from "./runtime/sqlite";
import { CHUNK, ProtectedMedia } from "./protected-media";
import { databaseKey, eraseDataKey, openProfile } from "./protected-profile";

const roots: string[] = [];
const marker = "JC-SYNTHETIC-PRIVATE-聊天-7698012";
const ns = "liney-jc-test";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "jc-history-"));
  roots.push(dir);
  const wallet = {
    available: true, saved: "",
    get: () => wallet.saved || null,
    set: (_: string, value: string) => { wallet.saved = value; return true; },
    clear: () => { wallet.saved = ""; return true; },
  };
  return { dir, wallet, path: join(dir, "liney.sqlite") };
}
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function seed(db: LineyDatabase) {
  db.upsertMessage("account", { id: "msg", chatId: "c", kind: "dm", text: marker,
    createdTime: 1700000000000, isMine: false, status: "sent" });
}

test("upgrade, write, search and restart keep chat and media off plaintext disk including WAL", () => {
  const { dir, path, wallet } = fixture();
  const old = new LineyDatabase(path);
  seed(old);
  old.close();
  const folders = ["media", "video-cache", "media-upload-tmp", "file-cache", "notification-avatars"];
  for (const name of folders) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, "test"), marker);
  }
  const first = openProfile(dir, ns, wallet);
  expect(first.database.getMessage("account", "c", "msg")?.text).toBe(marker);
  expect(first.database.searchMessages("account", "c", "聊天")).toHaveLength(1);
  seed(first.database);
  expect(existsSync(path + "-wal")).toBe(true);
  for (const name of readdirSync(dir, {recursive:true})) {
    const file = join(dir, String(name));
    if (!statSync(file).isFile()) continue;
    expect(statSync(file).mode & 0o077).toBe(0);
    expect(readFileSync(file).includes(marker)).toBe(false);
    expect(readFileSync(file).includes(wallet.saved)).toBe(false);
  }
  first.database.close();
  const second = openProfile(dir, ns, wallet);
  for (const name of folders) expect(second.media.bytes(join(dir, name, "test")).toString()).toBe(marker);
  expect(second.database.getMessage("account", "c", "msg")?.text).toBe(marker);
  second.database.close();
  expect(() => new LineyDatabase(path)).toThrow();
  expect(() => new Database(path, { key: randomBytes(32) })).toThrow();
  expect(() => new Database(path, { key: Buffer.alloc(0) })).toThrow();
  expect(() => new Database(path, { key: databaseKey(Buffer.from(wallet.saved, "base64"), ns + "2") })).toThrow();
});

test("missing or mismatched keys, swapped profiles and damaged ciphertext stay closed", () => {
  const { dir, path, wallet } = fixture();
  openProfile(dir, ns, wallet).database.close();
  const saved = wallet.saved;
  const bytes = readFileSync(path);
  expect(() => openProfile(dir, ns + "2", wallet)).toThrow();
  eraseDataKey(wallet);
  expect(() => openProfile(dir, ns, wallet)).toThrow();
  expect(wallet.saved).toBe("");
  wallet.saved = randomBytes(32).toString("base64");
  expect(() => openProfile(dir, ns, wallet)).toThrow();
  expect(readFileSync(path).equals(bytes)).toBe(true);
  wallet.saved = saved;
  bytes[150] ^= 0x40;
  writeFileSync(path, bytes);
  expect(() => openProfile(dir, ns, wallet)).toThrow();
  expect(readFileSync(path).equals(bytes)).toBe(true);
});

test("failed migration preserves unknown tables and history, retry handles preconverted media", () => {
  const { dir, path, wallet } = fixture();
  const original = new LineyDatabase(path);
  seed(original);
  original.close();
  const raw = new Database(path);
  raw.exec("CREATE TABLE future_version(x); INSERT INTO future_version VALUES(28)");
  raw.close();
  mkdirSync(join(dir, "media"));
  const media = join(dir, "media", "old.preview");
  writeFileSync(media, marker);
  expect(() => openProfile(dir, ns, wallet)).toThrow();
  const unchanged = new Database(path);
  expect(unchanged.query("SELECT x FROM future_version").get().x).toBe(28);
  unchanged.exec("DROP TABLE future_version");
  unchanged.close();
  expect(readFileSync(media).includes(marker)).toBe(false);
  const next = openProfile(dir, ns, wallet);
  expect(next.media.bytes(media).toString()).toBe(marker);
  expect(next.database.getMessage("account", "c", "msg")?.text).toBe(marker);
  next.database.close();
});

test("locked startup and failed wallet writes never persist a new database", () => {
  const { dir, wallet, path } = fixture();
  const locked = openProfile(dir, ns, null);
  seed(locked.database);
  locked.database.close();
  expect(() => locked.media.write(join(dir, "file"), Buffer.from(marker))).toThrow();
  wallet.available = false;
  expect(() => openProfile(dir, ns, wallet)).toThrow();
  wallet.available = true;
  wallet.set = () => false;
  expect(() => openProfile(dir, ns, wallet)).toThrow();
  expect(existsSync(path)).toBe(false);
  expect(readdirSync(dir)).toHaveLength(0);
});

test("chunk boundaries, truncation, modification, path swaps, symlinks and wrong keys", () => {
  const { dir } = fixture();
  const store = new ProtectedMedia(randomBytes(32));
  const path = join(dir, "clip.mp4");
  const other = join(dir, "swap.mp4");
  const bytes = randomBytes(2 * CHUNK + 37);
  store.write(path, bytes);
  const first = readFileSync(path);
  store.write(path, bytes);
  expect(first.equals(readFileSync(path))).toBe(false);
  expect(store.bytes(path, CHUNK - 30, 70).equals(bytes.subarray(CHUNK - 30, CHUNK + 40))).toBe(true);
  expect(store.bytes(path, 2 * CHUNK).equals(bytes.subarray(2 * CHUNK))).toBe(true);
  copyFileSync(path, other);
  expect(() => store.bytes(other)).toThrow();
  expect(() => new ProtectedMedia(randomBytes(32)).bytes(path)).toThrow();
  first[first.length - 1] ^= 0x80;
  writeFileSync(path, first);
  expect(() => store.bytes(path, 2 * CHUNK, 1)).toThrow();
  writeFileSync(path, first.subarray(0, first.length - 1));
  expect(() => store.bytes(path)).toThrow();
  symlinkSync(path, join(dir, "liney.sqlite"));
  expect(() => openProfile(dir, ns, null, true)).toThrow();
});

test("ordinary engine SQL works on the encrypted driver across transactions and cleanup", () => {
  const { path, dir, wallet } = fixture();
  const { database } = openProfile(dir, ns, wallet);
  seed(database);
  database.pruneMessageCache("account", { maxTotal: 200, maxPerChat: 10, keepPerChat: 5 });
  expect(database.listMessages("account","c", 20)).toHaveLength(1);
  database.close();
  expect(readFileSync(path).subarray(0,16).toString()).not.toContain("SQLite format");
});
