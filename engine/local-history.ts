import { createHash } from "node:crypto";
import type { Database } from "./runtime/sqlite";
import type { DatabaseMessage } from "./database";

const defaults = { enabled: false, all: true, media: false, days: 0, rooms: {} as Record<string, boolean> };
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const chunk = 192 * 1024;
const cap = 1024 ** 3;
const key = "account_id=? AND chat_id=? AND id=?";
const visible = "removed=0 AND first_at>0";
const tables = ["history_items", "history_versions", "history_files", "history_chunks", "history_policy"];
type Params = Record<string, unknown>;
export class LocalHistory {
  private warnings = new Set<string>();
  private warn(account: string) {
    if (!this.warnings.has(account)) {
      this.warnings.add(account);
      this.onWarning?.(account);
    }
  }
  onWarning?: (account: string) => void;
  constructor(
    private db: Database,
    private encrypted: boolean,
  ) {
    db.exec(`
    CREATE TABLE IF NOT EXISTS history_policy(account_id TEXT PRIMARY KEY,settings TEXT);
    CREATE TABLE IF NOT EXISTS history_items(account_id TEXT,chat_id TEXT,id TEXT,server_id TEXT,kind TEXT,sender TEXT,sent_at INTEGER,first_at INTEGER DEFAULT 0,recalled INTEGER DEFAULT 0,removed INTEGER DEFAULT 0,PRIMARY KEY(account_id,chat_id,id));
    CREATE INDEX IF NOT EXISTS history_time ON history_items(account_id,first_at);
    CREATE INDEX IF NOT EXISTS history_server ON history_items(account_id,chat_id,server_id);
    CREATE TABLE IF NOT EXISTS history_versions(account_id TEXT,chat_id TEXT,id TEXT,observed INTEGER,stamp INTEGER,body TEXT,filename TEXT,media_type INTEGER,reply TEXT,source TEXT,PRIMARY KEY(account_id,chat_id,id,observed));
    CREATE TABLE IF NOT EXISTS history_files(account_id TEXT,chat_id TEXT,id TEXT,digest TEXT,variant TEXT,mime TEXT,name TEXT,size INTEGER,PRIMARY KEY(account_id,chat_id,id,digest,variant));
    CREATE INDEX IF NOT EXISTS history_digest ON history_files(account_id,digest);
    CREATE TABLE IF NOT EXISTS history_chunks(account_id TEXT,digest TEXT,part INTEGER,data TEXT,PRIMARY KEY(account_id,digest,part));`);
  }
  policy(a: string): typeof defaults {
    const row = this.db.query("SELECT settings FROM history_policy WHERE account_id=?").get(a);
    return row ? JSON.parse(row.settings) : { ...defaults, rooms: {} };
  }
  private set(a: string, value: typeof defaults) {
    this.db.query("INSERT OR REPLACE INTO history_policy VALUES(?,?)").run(a, JSON.stringify(value));
  }
  pause(a: string, c: string) {
    const p = this.policy(a);
    if (p.enabled) this.set(a, { ...p, rooms: { ...p.rooms, [c]: false } });
  }
  private enabled(a: string, c: string, media = false) {
    if (!this.encrypted || !a || a === "signed-out") return false;
    const p = this.policy(a);
    return p.enabled && (!media || p.media) && (Object.hasOwn(p.rooms, c) ? p.rooms[c] : p.all);
  }
  private item(a: string, c: string, id: string) {
    return this.db
      .query("SELECT * FROM history_items WHERE account_id=? AND chat_id=? AND (id=? OR server_id=?)")
      .get(a, c, id, id);
  }
  recall(a: string, c: string, id: string) {
    if (!id) return;
    const k = this.item(a, c, id)?.id ?? id;
    this.db
      .query(
        "INSERT INTO history_items(account_id,chat_id,id,recalled) VALUES(?,?,?,?) ON CONFLICT(account_id,chat_id,id) DO UPDATE SET recalled=excluded.recalled WHERE recalled=0",
      )
      .run(a, c, k, Date.now());
  }
  capture(a: string, m: DatabaseMessage, source = "sync") {
    const c = m.chatId,
      raw = m.raw as
        | {
            text?: string;
            chunks?: unknown;
            lineySystemNotification?: boolean;
            lineyE2eeDecodeError?: unknown;
            updatedTime?: unknown;
            contentMetadata?: Record<string, string>;
          }
        | undefined;
    const id = m.serverId || m.id;
    if (m.unsent || String(raw?.contentMetadata?.UNSENT).toLowerCase() === "true") {
      this.recall(a, c, id);
      return true;
    }
    const row = this.item(a, c, id) ?? (id !== m.id ? this.item(a, c, m.id) : null);
    if (row?.kind && row.kind !== m.kind) return !!row.recalled;
    const recalled = !!row?.recalled;
    if (
      row?.removed ||
      !m.senderId ||
      m.contentType === 18 ||
      m.isMine ||
      m.senderId === a ||
      !id ||
      id === "undefined" ||
      !c ||
      (m.status && m.status !== "sent") ||
      raw?.lineySystemNotification ||
      raw?.lineyE2eeDecodeError ||
      !this.enabled(a, c)
    )
      return recalled;
    const body = String(
        raw?.contentMetadata?.ALT_TEXT ||
          (typeof raw?.text === "string" && raw.text.trim() ? raw.text : m.text) ||
          "",
      ),
      file = m.filename || "",
      type = m.contentType ?? 0;
    if (
      !type &&
      !file &&
      (!body.trim() ||
        (!raw?.text && (body === "ข้อความใหม่" || body === "ข้อความเข้ารหัส — ไม่สามารถถอดรหัสได้")))
    )
      return recalled;
    if (
      this.db
        .query("SELECT 1 FROM hidden_messages WHERE account_id=? AND chat_id=? AND message_id IN (?,?)")
        .get(a, c, id, m.id)
    )
      return recalled;
    const args = [a, c, row?.id ?? m.id],
      now = Date.now();
    this.db
      .query(
        `INSERT INTO history_items(account_id,chat_id,id,server_id,kind,sender,sent_at,first_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(account_id,chat_id,id) DO UPDATE SET first_at=CASE WHEN first_at=0 THEN excluded.first_at ELSE first_at END,server_id=excluded.server_id,kind=excluded.kind,sender=excluded.sender,sent_at=excluded.sent_at`,
      )
      .run(...args, id, m.kind, m.senderName || m.senderId || "", m.createdTime, now);
    const stamp = Number(m.updatedTime ?? raw?.updatedTime) || 0;
    const last = this.db
      .query("SELECT * FROM history_versions WHERE " + key + " ORDER BY observed DESC LIMIT 1")
      .get(...args);
    if (last && last.body === body && last.filename === file && last.media_type === type) return recalled;
    if (
      this.db
        .query(
          "SELECT 1 FROM history_versions WHERE " +
            key +
            " AND stamp=? AND body=? AND filename=? AND media_type=?",
        )
        .get(...args, stamp, body, file, type)
    )
      return recalled;
    this.db
      .query("INSERT INTO history_versions VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(
        ...args,
        Math.max(now, (last?.observed || 0) + 1),
        stamp,
        body,
        file,
        type,
        m.replyToId || "",
        recalled ? "late" : source,
      );
    return recalled;
  }
  sweep(a: string) {
    this.db
      .query(
        "DELETE FROM history_chunks WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM history_files f WHERE f.account_id=history_chunks.account_id AND f.digest=history_chunks.digest)",
      )
      .run(a);
  }
  remove(a: string, c: string, id: string) {
    const k = this.item(a, c, id)?.id ?? id;
    this.db
      .query(
        "INSERT INTO history_items(account_id,chat_id,id,removed) VALUES(?,?,?,1) ON CONFLICT(account_id,chat_id,id) DO UPDATE SET removed=1,sender=NULL,first_at=0,sent_at=NULL",
      )
      .run(a, c, k);
    this.db.query("DELETE FROM history_versions WHERE " + key).run(a, c, k);
    this.db.query("DELETE FROM history_files WHERE " + key).run(a, c, k);
  }
  clear(a: string, reset = false) {
    if (reset) {
      for (const t of tables) this.db.query("DELETE FROM " + t + " WHERE account_id=?").run(a);
    } else this.purge(a, Number.MAX_SAFE_INTEGER);
    this.warnings.delete(a);
  }
  private purge(a: string, before: number, c = "") {
    const where = `account_id=? AND ${visible} AND first_at<=? AND (?='' OR chat_id=?)`;
    if (!this.db.query("SELECT 1 FROM history_items WHERE " + where + " LIMIT 1").get(a, before, c, c)) return;
    for (const t of ["history_files", "history_versions"])
      this.db
        .query(
          `DELETE FROM ${t} WHERE (account_id,chat_id,id) IN (SELECT account_id,chat_id,id FROM history_items WHERE ${where})`,
        )
        .run(a, before, c, c);
    this.db
      .query("UPDATE history_items SET removed=1,sender=NULL,sent_at=NULL,first_at=0 WHERE " + where)
      .run(a, before, c, c);
    this.sweep(a);
  }
  expire(a: string) {
    const days = this.policy(a).days;
    if (days) this.purge(a, Date.now() - days * 86400000);
  }
  merge(a: string, from: string, to: string) {
    const p = this.policy(a);
    if (Object.hasOwn(p.rooms, from)) {
      p.rooms[to] = p.rooms[from] && p.rooms[to] !== false;
      delete p.rooms[from];
      this.set(a, p);
    }
    for (const r of this.db.query("SELECT * FROM history_items WHERE account_id=? AND chat_id=?").all(a, from)) {
      const old = this.item(a, to, r.id);
      if (old?.removed || r.removed) this.remove(a, to, r.id);
      else if (old)
        this.db
          .query(
            `UPDATE history_items SET recalled=CASE WHEN recalled=0 THEN ? ELSE recalled END, first_at=CASE WHEN first_at=0 THEN ? WHEN ?>0 THEN min(first_at,?) ELSE first_at END,sender=coalesce(sender,?),sent_at=coalesce(sent_at,?) WHERE ${key}`,
          )
          .run(r.recalled, r.first_at, r.first_at, r.first_at, r.sender, r.sent_at, a, to, r.id);
      if (old && !old.removed && !r.removed) {
        for (const v of this.db
          .query("SELECT * FROM history_versions WHERE " + key + " ORDER BY observed")
          .all(a, from, r.id)) {
          if (
            this.db
              .query(
                "SELECT 1 FROM history_versions WHERE " +
                  key +
                  " AND stamp=? AND body=? AND filename=? AND media_type=?",
              )
              .get(a, to, r.id, v.stamp, v.body, v.filename, v.media_type)
          )
            continue;
          let observed = v.observed;
          while (
            this.db
              .query("SELECT 1 FROM history_versions WHERE " + key + " AND observed=?")
              .get(a, to, r.id, observed)
          )
            observed++;
          this.db
            .query("INSERT INTO history_versions VALUES(?,?,?,?,?,?,?,?,?,?)")
            .run(a, to, r.id, observed, v.stamp, v.body, v.filename, v.media_type, v.reply, v.source);
        }
        this.db.query("DELETE FROM history_versions WHERE " + key).run(a, from, r.id);
      }
      for (const t of ["history_items", "history_versions", "history_files"]) {
        if (!old?.removed && !r.removed)
          this.db.query("UPDATE OR IGNORE " + t + " SET chat_id=? WHERE " + key).run(to, a, from, r.id);
        this.db.query("DELETE FROM " + t + " WHERE " + key).run(a, from, r.id);
      }
    }
    this.sweep(a);
  }
  private usage(a: string, before = Number.MAX_SAFE_INTEGER) {
    const count = this.db
      .query(`SELECT count(*) n FROM history_items WHERE account_id=? AND ${visible} AND first_at<=?`)
      .get(a, before).n;
    const bytes = this.mediaSize(a, before);
    const textBytes = this.db
      .query(
        "SELECT coalesce(sum(length(CAST(body||filename AS BLOB))),0) n FROM history_versions JOIN history_items USING(account_id,chat_id,id) WHERE account_id=? AND first_at<=?",
      )
      .get(a, before).n;
    return { count, bytes, textBytes, cap, warning: this.warnings.has(a) };
  }
  private mediaSize(a: string, before = Number.MAX_SAFE_INTEGER) {
    return this.db
      .query(
        "SELECT coalesce(sum(size),0) n FROM (SELECT DISTINCT digest,size FROM history_files JOIN history_items USING(account_id,chat_id,id) WHERE account_id=? AND first_at<=?)",
      )
      .get(a, before).n;
  }
  media(a: string, c: string, id: string, variant: string, mime: string, name: string, bytes: Buffer) {
    if (!this.enabled(a, c, true)) return;
    const row = this.item(a, c, id);
    if (!row?.first_at || row.removed || row.recalled) return;
    if (!bytes.length || bytes.length > 50 * 1024 ** 2) {
      this.warn(a);
      return;
    }
    const digest = hash(bytes);
    this.db.exec("SAVEPOINT archive_file");
    try {
      if (!this.db.query("SELECT 1 FROM history_files WHERE account_id=? AND digest=?").get(a, digest)) {
        if (this.mediaSize(a) + bytes.length > cap) throw Error("Full");
        for (let i = 0; i < bytes.length; i += chunk)
          this.db
            .query("INSERT INTO history_chunks VALUES(?,?,?,?)")
            .run(a, digest, i / chunk, bytes.subarray(i, i + chunk).toString("base64"));
      }
      this.db
        .query("INSERT OR IGNORE INTO history_files VALUES(?,?,?,?,?,?,?,?)")
        .run(a, c, row.id, digest, variant, mime, name, bytes.length);
      this.db.exec("RELEASE archive_file");
    } catch {
      this.warn(a);
      this.db.exec("ROLLBACK TO archive_file; RELEASE archive_file");
    }
  }
  request(a: string, method: string, p: Params, backfill: () => void) {
    if (!this.encrypted || !a || a === "signed-out") throw Error("Locked");
    this.expire(a);
    if (method === "expire") return true;
    const c = String(p.chatId ?? ""),
      id = String(p.id ?? "");
    const policy = this.policy(a);
    const days = Number(p.days);
    if (method === "impact" || method === "configure") {
      if (![0, 30, 90, 365].includes(days)) throw Error("Duration");
      if (method === "impact") return this.usage(a, days ? Date.now() - days * 86400000 : 0);
      if (typeof p.enabled !== "boolean" || typeof p.media !== "boolean" || typeof p.all !== "boolean")
        throw Error("Invalid policy");
      this.set(a, { ...policy, enabled: p.enabled, media: p.media, all: p.all, days });
      this.expire(a);
      if (p.enabled && p.import === true) backfill();
      return true;
    }
    if (method === "room" && c) {
      if (["__proto__", "constructor", "prototype"].includes(c)) throw Error("Scope");
      if (typeof p.allow === "boolean") policy.rooms[c] = p.allow;
      else if (p.allow === null) delete policy.rooms[c];
      else throw Error("Scope");
      this.set(a, policy);
      return true;
    }
    if (method === "roomCount" && c)
      return this.db
        .query("SELECT count(*) n FROM history_items WHERE account_id=? AND chat_id=? AND " + visible)
        .get(a, c).n;
    if (method === "settings") return { ...policy, ...this.usage(a) };
    if (method === "clear" && p.confirm === true) {
      this.purge(a, Number.MAX_SAFE_INTEGER, c);
      this.warnings.delete(a);
      return true;
    }
    if (method === "status" && c && Array.isArray(p.ids) && p.ids.length <= 200)
      return p.ids.map(String).filter((k) => this.item(a, c, k)?.first_at);
    if (method === "search") {
      const q = String(p.query ?? "").slice(0, 256),
        sender = String(p.sender ?? "").slice(0, 100);
      const filter = p.filter === "recalled" ? "AND recalled>0" : p.filter === "edited" ? "AND count(*)>1" : "";
      if (!c && p.global !== true) throw Error("Scope");
      return this.db
        .query(
          `SELECT h.chat_id chatId,h.id,h.sender,h.sent_at sent,h.recalled,h.first_at firstAt,count(*) versions,max(CASE WHEN instr(lower(v.body||char(10)||v.filename),lower(?))>0 THEN v.observed ELSE 0 END) hit,
      (SELECT name FROM chats WHERE account_id=h.account_id AND chat_id=h.chat_id) room
      FROM history_items h JOIN history_versions v USING(account_id,chat_id,id)
      WHERE h.account_id=? AND ${visible} AND (?='' OR h.chat_id=?) AND instr(lower(sender),lower(?))>0 AND sent_at>=? AND sent_at<?
      AND NOT EXISTS(SELECT 1 FROM hidden_items WHERE account_id=h.account_id AND scope IN ('chat','friend') AND item_id=h.chat_id)
      GROUP BY h.account_id,h.chat_id,h.id HAVING hit>0 ${filter} ORDER BY sent DESC,h.chat_id,h.id LIMIT 31 OFFSET ?`,
        )
        .all(
          q,
          a,
          c,
          c,
          sender,
          Number(p.from) || 0,
          Number(p.to) || Number.MAX_SAFE_INTEGER,
          Math.max(0, Math.trunc(Number(p.offset) || 0)),
        );
    }
    const r = this.item(a, c, id);
    if (!c || !id || !r?.first_at || r.removed) throw Error("Unavailable");
    const args = [a, c, r.id];
    if (method === "remove") {
      this.remove(a, c, r.id);
      this.sweep(a);
      return true;
    }
    if (method === "get") {
      const versions = this.db
        .query(
          "SELECT observed,stamp,body,filename,media_type type,source FROM history_versions WHERE " +
            key +
            " ORDER BY observed DESC",
        )
        .all(...args);
      if (versions.every((v: { stamp: number }) => v.stamp > 0))
        versions.sort((x: { stamp: number }, y: { stamp: number }) => y.stamp - x.stamp);
      return {
        sent: r.sent_at,
        firstAt: r.first_at,
        recalled: r.recalled,
        sender: r.sender,
        expires: policy.days ? r.first_at + policy.days * 86400000 : 0,
        versions,
        files: this.db.query("SELECT digest,variant,mime,name,size FROM history_files WHERE " + key).all(...args),
      };
    }
    if (method === "file") {
      const digest = String(p.digest);
      const f = this.db.query("SELECT * FROM history_files WHERE " + key + " AND digest=?").get(...args, digest);
      if (f) {
        const parts = this.db
          .query("SELECT data FROM history_chunks WHERE account_id=? AND digest=? ORDER BY part")
          .all(a, digest);
        const data = parts.map((v: { data: string }) => v.data).join("");
        if (hash(Buffer.from(data, "base64")) === digest) return { mime: f.mime, name: f.name, data };
      }
    }
    throw Error("Unavailable");
  }
}
