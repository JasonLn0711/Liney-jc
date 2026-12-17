import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { checkPng, digest, limits } from "../contracts/session-v1/wire.mjs";
import type { DatabaseMessage } from "./database";
import { detectImageMime } from "./media-format";

const inputMax = 4 * 1024 * 1024;
const unavailable = () => Error("Preview unavailable");
type Source = { account: string; chatId: string; messageId: string; version: string; key: string };
export function imageSource(account: string, m: DatabaseMessage, key: string): Source {
  return {
    account,
    chatId: m.chatId,
    messageId: m.id,
    key,
    version: digest(
      JSON.stringify([m.kind, m.createdTime, m.isMine, m.senderId, m.raw], (_, v) =>
        typeof v === "bigint" ? String(v) : v,
      ),
    ),
  };
}
function readImage(url: string) {
  if (url.length > Math.ceil(inputMax / 3) * 4 + 32) throw unavailable();
  const prefix = /^data:(image\/(?:jpeg|png));base64,/.exec(url);
  if (!prefix) throw unavailable();
  const b = Buffer.from(url.slice(prefix[0].length), "base64");
  if (
    !b.length ||
    b.length > inputMax ||
    prefix[1] !== detectImageMime(b) ||
    b.toString("base64") !== url.slice(prefix[0].length)
  )
    throw unavailable();
  return b;
}

// Older disk cache entries never receive provenance retroactively. Store only a
// short reference to a verified fetch in the same account's in-memory cache.
export class PreviewBindings {
  private records = new Map<string, Source & { hash: string; ticket: string }>();
  constructor(
    private cache: Map<string, string>,
    private current: (s: Source) => DatabaseMessage | null,
  ) {}
  clear() {
    this.records.clear();
  }
  remember(source: Source, url: string) {
    this.records.delete(source.key);
    try {
      readImage(url).fill(0);
      const record = { ...source, hash: digest(url), ticket: randomUUID() };
      this.records.set(source.key, record);
      if (this.records.size > 48) this.records.delete(this.records.keys().next().value!);
      return this.ticket(source.account, source.chatId, source.messageId, url);
    } catch {
      return undefined;
    }
  }
  private check(source: Source & { hash: string }) {
    const current = this.current(source);
    const cached = this.cache.get(source.key);
    if (
      !cached ||
      !current ||
      current.id !== source.messageId ||
      current.chatId !== source.chatId ||
      imageSource(source.account, current, source.key).version !== source.version ||
      digest(cached) !== source.hash
    )
      return undefined;
    return cached;
  }
  ticket(account: string, chatId: string, id: string, url: string) {
    for (const key of ["talk:" + id, "talk:" + id + ":full"]) {
      const r = this.records.get(key);
      if (r && r.account === account && r.chatId === chatId && r.messageId === id && this.check(r) === url)
        return r.ticket;
    }
  }
  resolve(account: string, chatId: string, id: string, ticket: string) {
    for (const r of this.records.values()) {
      if (r.ticket === ticket && r.account === account && r.chatId === chatId && r.messageId === id) {
        const url = this.check(r);
        if (url) return url;
      }
    }
    throw unavailable();
  }
}

export function renderAttachment(
  url: string,
  signal: AbortSignal,
  binary = process.env.LINEY_JC_IMAGE_BINARY,
): Promise<Buffer> {
  if (!binary || signal.aborted) throw unavailable();
  const input = readImage(url);
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [], { env: {}, cwd: "/", stdio: ["pipe", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    let size = 0,
      failed = false;
    const cancel = () => {
      failed = true;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(cancel, 5000);
    signal.addEventListener("abort", cancel, { once: true });
    child.once("error", () => {
      failed = true;
    });
    child.stdin.on("error", cancel);
    child.stdout.on("error", cancel);
    child.stdout.on("data", (buf: Buffer) => {
      size += buf.length;
      if (size > limits.image) return cancel();
      chunks.push(buf);
    });
    child.once("close", (code) => {
      signal.removeEventListener("abort", cancel);
      clearTimeout(timer);
      input.fill(0);
      const ok = !failed && code === 0 && size >= 57 && size <= limits.image && !signal.aborted;
      const b = ok ? Buffer.concat(chunks) : undefined;
      for (const chunk of chunks) chunk.fill(0);
      if (!b) return reject(unavailable());
      try {
        checkPng(b);
        resolve(b);
      } catch {
        b.fill(0);
        reject(unavailable());
      }
    });
    child.stdin.end(input);
  });
}
