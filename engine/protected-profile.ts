import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import {
  closeSync, constants, existsSync, lstatSync, openSync, readFileSync, readSync,
  readdirSync, renameSync, rmSync, chmodSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "./runtime/sqlite";
import { LineyDatabase } from "./database";
import { ProtectedMedia, syncDirectory } from "./protected-media";
import { atomicWriteJson, type LineyKeyring } from "./secure-storage";

const KEY = "data-key";
const dirs = ["media", "video-cache", "media-upload-tmp", "file-cache", "notification-avatars"];
type Wallet = Pick<LineyKeyring, "available" | "get" | "set" | "clear">;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Protected history unavailable");
}

function regular(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info) check(info.isFile() && info.nlink === 1 && info.uid === process.getuid!());
  return info;
}

function plaintext(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const header = Buffer.alloc(16);
    return readSync(fd, header, 0, 16, 0) === 16 && header.equals(Buffer.from("SQLite format 3\0"));
  } finally { closeSync(fd); }
}

function verify(db: Database, schema: "main" | "legacy") {
  check(db.query("PRAGMA " + schema + ".integrity_check").get()?.integrity_check === "ok");
  check(!db.query("PRAGMA " + schema + ".foreign_key_check").get());
}

// The caller owns the single-instance lock. Populate a fresh, encrypted
// schema using only local table and column names. Never execute legacy DDL.
function migrateDatabase(path: string, key: Buffer) {
  const next = path + ".jc-upgrade";
  for (const tail of ["", "-journal", "-shm", "-wal"]) {
    if (regular(next + tail)) rmSync(next + tail);
  }
  new LineyDatabase(next, key).close();
  const db = new Database(next, { key });
  try {
    db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=OFF");
    db.query("ATTACH DATABASE ? AS legacy KEY ''").run(path);
    check(db.query("PRAGMA legacy.journal_mode=DELETE").get()?.journal_mode === "delete");
    db.exec("BEGIN EXCLUSIVE");
    verify(db, "legacy");
    const tables = (schema: string) => db.query("SELECT name FROM " + schema +
      ".sqlite_schema WHERE type='table' ORDER BY name").all().map((row: {name:string}) => row.name);
    const allowed = new Set(tables("main"));
    check(!db.query("SELECT 1 FROM legacy.sqlite_schema WHERE type IN ('trigger','view')").get());
    for (const table of tables("legacy")) {
      check(allowed.has(table) && /^[a-z_]+$/.test(table));
      const columns = (schema: string) => db.query("PRAGMA " + schema + ".table_xinfo(" + table + ")")
        .all().map((row: { name: string }) => row.name);
      const known = new Set(columns("main"));
      const old: string[] = columns("legacy");
      check(old.length && old.every(c => /^[a-z0-9_]+$/.test(c) && known.has(c)));
      const names = ["rowid", ...old].map(c => '"' + c + '"').join(",");
      const source = "SELECT " + names + " FROM legacy." + table;
      db.exec("INSERT INTO main." + table + "(" + names + ") " + source);
      check(!db.query(source + " EXCEPT SELECT " + names + " FROM main." + table + " LIMIT 1").get());
      check(db.query("SELECT (SELECT count(*) FROM main." + table +
        ") = (SELECT count(*) FROM legacy." + table + ") AS equal").get().equal === 1);
    }
    db.exec("COMMIT; DETACH DATABASE legacy");
  } finally { db.close(); }
  const reopened = new Database(next, { key });
  try { verify(reopened, "main"); } finally { reopened.close(); }
  for (const file of [next, path]) {
    for (const tail of ["-wal", "-shm", "-journal"]) check(!regular(file + tail));
  }
  renameSync(next, path);
  syncDirectory(dirname(path));
}

export function databaseKey(root: Buffer, namespace: string) {
  return Buffer.from(hkdfSync("sha256", root, namespace, "LineyJC/database/1", 32));
}

export function eraseDataKey(wallet: Wallet | null) {
  if (wallet) check(wallet.clear(KEY) && wallet.get(KEY) === null && wallet.available);
}

export function openProfile(dir: string, namespace: string, wallet: Wallet | null, temporary = false) {
  const path = join(dir, "liney.sqlite");
  const marker = join(dir, "protected-v3.json");
  if (!wallet && !temporary) {
    return { database: new LineyDatabase(":memory:"), media: new ProtectedMedia(Buffer.alloc(0)) };
  }
  const sealed = !!regular(marker);
  const info = regular(path);
  for (const tail of ["-wal", "-shm", "-journal"]) {
    if (regular(path + tail)) check(info);
  }
  const legacy = !!info && plaintext(path);
  if (sealed) check(info && info.size >= 512 && !legacy);
  let value = wallet?.get(KEY);
  if (!value) {
    check(!sealed && (!info || legacy) && (!wallet || wallet.available));
    value = randomBytes(32).toString("base64");
    if (wallet) check(wallet.set(KEY, value));
  }
  const root = Buffer.from(value, "base64");
  check(root.length === 32 && root.toString("base64") === value);
  const key = databaseKey(root, namespace);
  const media = new ProtectedMedia(Buffer.from(hkdfSync("sha256", root, namespace, "LineyJC/media/1", 32)));
  const verifier = createHmac("sha256", root).update("LineyJC/profile/3/" + namespace).digest("hex");
  root.fill(0);
  try {
    if (sealed) check(JSON.parse(readFileSync(marker, "utf8")).verifier === verifier);
    for (const folder of dirs) {
      const base = join(dir, folder);
      const parent = lstatSync(base, { throwIfNoEntry: false });
      if (!parent) continue;
      check(parent.isDirectory() && parent.uid === process.getuid!());
      chmodSync(base, 0o700);
      if (!sealed) for (const name of readdirSync(base)) {
        const entry = join(base, name);
        const item = regular(entry);
        check(item);
        if (/\.jc-tmp-[a-f0-9]{24}$/.test(name) || !item.size) continue;
        media.migrate(entry);
      }
    }
    if (legacy) migrateDatabase(path, key);
    if (!existsSync(path)) closeSync(openSync(path, "wx", 0o600));
    const database = new LineyDatabase(path, key);
    try {
      if (!sealed) atomicWriteJson(marker, { version: 3, verifier });
      return { database, media };
    } catch (error) { database.close(); throw error; }
  } finally { key.fill(0); }
}
