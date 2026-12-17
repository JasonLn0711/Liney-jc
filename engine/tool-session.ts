import { randomInt, timingSafeEqual } from "node:crypto";
import { digest, failure, limits, success, validateRequest } from "../contracts/session-v1/wire.mjs";

type Purpose = "watch" | "image";
type Phase = "armed" | "pairing" | "confirming" | "watching" | "ready" | "spent" | "closed";
type Entry = { id: string; at: number; seq: number };
type Options = {
  generation: string;
  purpose: Purpose;
  account: string;
  chatId: string;
  kind: "dm" | "group";
  valid: (ids: string[]) => boolean;
  notify: (status: Record<string, unknown>) => void;
  image?: Buffer;
  imageExpires?: number;
  now?: () => number;
  code?: () => string;
};
export type Arrival = {
  account: string;
  chatId: string;
  kind: string;
  id: string;
  contentType: number;
  mine: boolean;
  stable: boolean;
  fresh: boolean;
  suppressed: boolean;
};
const matches = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// One Worker, one active capability. No database transaction spans a wait.
export class ToolSession {
  private phase: Phase = "armed";
  private proof = "";
  private code = "";
  private strikes = 0;
  private seen = new Set<string>();
  private queue: Entry[] = [];
  private acknowledged = 0;
  private delivered = 0;
  private nextBusy = false;
  private waiting?: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private deadline: number;
  private contact: number;
  private window: number;
  private calls = 0;
  private excess = 0;
  private reason = "";
  private now: () => number;

  constructor(private options: Options) {
    this.now = options.now ?? (() => performance.now());
    this.contact = this.window = this.now();
    this.deadline = Math.min(this.contact + limits.pair, options.imageExpires ?? Infinity);
    this.schedule();
  }
  get generation() {
    return this.options.generation;
  }
  get chatId() {
    return this.options.chatId;
  }
  get purpose() {
    return this.options.purpose;
  }
  get closed() {
    return this.phase === "closed";
  }
  private remaining() {
    return Math.max(0, Math.ceil(this.deadline - this.now()));
  }
  private schedule() {
    clearTimeout(this.timer);
    if (this.closed) return;
    const wake = Math.min(
      this.deadline,
      this.phase === "watching" ? this.contact + limits.resume : Infinity,
      this.queue.length ? this.queue[0].at + limits.retain : Infinity,
    );
    this.timer = setTimeout(
      () => {
        if (this.check()) this.schedule();
      },
      Math.max(1, Math.ceil(wake - this.now())),
    );
    this.timer.unref?.();
  }
  private signal() {
    this.waiting?.();
  }
  private async wait(ms: number) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiting = undefined;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.waiting = done;
    });
  }
  private changed() {
    this.options.notify(this.status());
    this.signal();
    this.schedule();
  }
  status() {
    return {
      generation: this.generation,
      phase: this.phase,
      purpose: this.purpose,
      remainingMs: this.closed ? 0 : this.remaining(),
      delivered: this.delivered,
      reason: this.reason,
    };
  }
  stop(reason = "STOPPED") {
    if (this.closed) return;
    this.phase = "closed";
    this.reason = reason;
    this.proof = this.code = "";
    this.queue.length = 0;
    this.seen.clear();
    this.options.image?.fill(0);
    this.options.image = undefined;
    this.changed();
  }
  gap() {
    if (this.phase === "watching") this.stop("GAP");
  }
  private check(ids: string[] = []) {
    if (this.closed) return false;
    const time = this.now();
    if (time >= this.deadline) this.stop(this.queue.length ? "GAP" : "ENDED");
    else if (
      this.phase === "watching" &&
      (time - this.contact >= limits.resume || (this.queue.length && time - this.queue[0].at >= limits.retain))
    )
      this.gap();
    else {
      try {
        if (!this.options.valid(ids)) this.stop(ids.length ? "GAP" : "REVOKED");
      } catch {
        this.stop("REVOKED");
      }
    }
    return !this.closed;
  }
  // These two calls are only reachable from the trusted desktop. The second
  // follows the native confirmation, so a late reply cannot revive a lease.
  verify(code: string) {
    if (!this.check() || this.phase !== "pairing") return false;
    if (typeof code !== "string" || !/^\d{6}$/.test(code) || !matches(this.code, digest(code))) {
      if (++this.strikes >= 3) this.stop("BAD_CODE");
      return false;
    }
    this.code = "";
    this.phase = "confirming";
    this.changed();
    return true;
  }
  approve() {
    if (!this.check() || this.phase !== "confirming") throw Error("Unavailable");
    this.phase = this.purpose === "image" ? "ready" : "watching";
    this.contact = this.now();
    this.deadline = Math.min(
      this.contact + (this.purpose === "image" ? limits.receive : limits.watch),
      this.options.imageExpires ?? Infinity,
    );
    this.changed();
    return this.status();
  }
  // Called synchronously after COMMIT. Never throw out to the chat pipeline.
  arrive(row: Arrival) {
    if (
      this.phase !== "watching" ||
      row.account !== this.options.account ||
      row.chatId !== this.chatId ||
      row.kind !== this.options.kind ||
      row.mine ||
      row.suppressed ||
      ![0, 1].includes(row.contentType)
    )
      return;
    if (!row.stable) return this.gap();
    if (!row.fresh) return;
    const key = digest(row.id);
    if (this.seen.has(key)) return;
    if (this.queue.length >= limits.backlog || this.seen.size >= limits.count) return this.gap();
    this.seen.add(key);
    this.queue.push({ seq: this.seen.size, at: this.now(), id: row.id });
    if (this.queue.length === 1) this.schedule();
    this.signal();
  }
  invalidateMessage(chatId: string, id: string) {
    if (chatId !== this.chatId) return;
    if (this.purpose === "image") this.stop("REVOKED");
    else if (this.queue.some((e) => e.id === id)) this.gap();
  }
  private ended() {
    return failure(this.reason === "GAP" ? "GAP" : this.reason === "ENDED" ? "ENDED" : "UNAVAILABLE");
  }
  private async next(after: number) {
    if (this.nextBusy) return failure("BUSY");
    if (this.phase !== "watching" || (after !== this.acknowledged && after !== this.delivered))
      return failure("UNAVAILABLE");
    if (this.now() - this.window >= 1000) {
      this.window = this.now();
      this.calls = 0;
    }
    if (++this.calls > 4) {
      if (++this.excess >= 8) this.gap();
      return failure("RATE_LIMITED");
    }
    this.nextBusy = true;
    try {
      this.contact = this.now();
      if (after === this.delivered && after > this.acknowledged) {
        this.queue.splice(0, after - this.acknowledged);
        this.acknowledged = after;
      }
      this.schedule();
      if (!this.queue.length) await this.wait(Math.min(limits.wait, this.remaining()));
      const count = this.delivered - this.acknowledged || limits.batch;
      const batch = this.queue.slice(0, count);
      if (!this.check(batch.map((e) => e.id))) return this.ended();
      this.contact = this.now();
      this.delivered = this.acknowledged + batch.length;
      this.schedule();
      return success({
        next: this.delivered,
        events: batch.map(({ seq }) => ({ seq, type: "message.arrived" })),
      });
    } finally {
      this.nextBusy = false;
    }
  }
  async dispatch(input: unknown) {
    const { method, params, proof } = validateRequest(input);
    const hashed = digest(proof);
    if (method === "session.open") {
      if (this.phase !== "armed" || params.purpose !== this.purpose || !this.check())
        return failure("UNAVAILABLE");
      const code = this.options.code?.() ?? String(randomInt(1_000_000)).padStart(6, "0");
      this.code = digest(code);
      this.proof = hashed;
      this.phase = "pairing";
      this.changed();
      return success({ code, remainingMs: this.remaining() });
    }
    if (!this.proof || !matches(this.proof, hashed)) return failure("UNAVAILABLE");
    if (!this.check()) return this.ended();
    if (method === "session.stop") {
      this.stop();
      return success({ stopped: true });
    }
    if (method === "session.await") {
      if (this.waiting || this.nextBusy) return failure("BUSY");
      if (this.phase === "pairing" || this.phase === "confirming")
        await this.wait(Math.min(limits.wait, this.remaining()));
      if (!this.check()) return this.ended();
      const state = this.phase === "watching" || this.phase === "ready" ? "active" : "pending";
      return success({ state, remainingMs: this.remaining() });
    }
    if (method === "events.next") return this.next(params.after);
    if (method === "attachments.receive" && this.phase === "ready" && this.options.image) {
      this.phase = "spent";
      const b = this.options.image;
      this.options.image = undefined;
      const result = {
        mime: "image/png",
        width: b.readUInt32BE(16),
        height: b.readUInt32BE(20),
        size: b.length,
        sha256: digest(b),
        data: b.toString("base64"),
      };
      b.fill(0);
      this.changed();
      return success(result);
    }
    return failure("UNAVAILABLE");
  }
}
