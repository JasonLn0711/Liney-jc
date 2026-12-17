import { randomUUID } from "node:crypto";
import { chmodSync, lstatSync, realpathSync, unlinkSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import {
  exact,
  failure,
  imageBytes,
  limits,
  parseLine,
  sessionSocket,
  validateReply,
  validateRequest,
} from "./session-wire.mjs";

function requireValid(condition) {
  if (!condition) throw Error("Session unavailable");
}
const privateItem = (stat, mode) => stat.uid === process.getuid() && (stat.mode & 0o777) === mode;
const field = (s) => typeof s === "string" && s.length > 0 && s.length <= 128 && !/\p{Cc}/u.test(s);
const usable = (dir) => {
  const info = lstatSync(dir);
  requireValid(info.isDirectory() && privateItem(info, 0o700) && realpathSync(dir) === dir);
};

// The primary desktop owns this directory. Only remove an unchanged, stale
// socket. A timeout, a live peer or any other kind of file blocks activation.
async function vacant(dir, path) {
  usable(dir);
  requireValid(Buffer.byteLength(path) < 108);
  const old = lstatSync(path, { throwIfNoEntry: false });
  if (!old) return;
  requireValid(old.isSocket() && privateItem(old, 0o600));
  const inactive = await new Promise((resolve) => {
    const probe = createConnection(path);
    const done = (value) => {
      probe.destroy();
      resolve(value);
    };
    probe.setTimeout(300, () => done(false));
    probe.once("error", (err) => done(err.code === "ECONNREFUSED"));
    probe.once("connect", () => done(false));
  });
  requireValid(inactive);
  usable(dir);
  const now = lstatSync(path);
  requireValid(now.isSocket() && privateItem(now, 0o600) && now.dev === old.dev && now.ino === old.ino);
  unlinkSync(path);
}

export class DesktopSessions {
  constructor({ dir, allowed, call, confirm, notify }) {
    this.dir = dir;
    this.allowed = allowed;
    this.call = call;
    this.confirm = confirm;
    this.notify = notify;
  }
  current(t) {
    return this.task === t && this.allowed(t.purpose) && performance.now() < t.deadline;
  }
  report(t, phase, reason = "") {
    this.notify({
      viewId: t.viewId,
      generation: t.generation,
      purpose: t.purpose,
      phase,
      reason,
      remainingMs: Math.max(0, Math.ceil(t.deadline - performance.now())),
      delivered: t.delivered,
    });
  }
  update(state) {
    const t = this.task;
    if (!t || state.generation !== t.generation) return;
    if (state.phase === "closed") return this.stop(state.reason, true);
    if (state.phase !== t.phase) {
      t.deadline = performance.now() + state.remainingMs;
      t.phase = state.phase;
    }
    this.report(t, state.phase);
  }
  stop(reason = "STOPPED", fromWorker = false) {
    const t = this.task;
    if (!t) return;
    this.task = undefined; // Invalidate first, including preparation and native confirmation.
    t.listening = false;
    if (t.writing) reason = "OUTCOME_UNKNOWN";
    clearInterval(t.monitor);
    if (t.server) t.server.close();
    for (const socket of t.sockets) {
      // Pending authenticated requests may still return a terminal control
      // frame. The output gate below cannot release a payload after this point.
      if (!socket.dispatched || t.writing || !fromWorker) socket.destroy();
    }
    t.deadline = 0;
    this.report(t, "stopping");
    const finish = (result) => this.report(t, "closed", result);
    if (fromWorker) return finish(reason);
    return this.call({ generation: t.generation, action: "stop" }, 1000).then(
      () => finish(reason),
      () => finish(reason === "OUTCOME_UNKNOWN" ? reason : "CLEANUP"),
    );
  }
  async request(method, args) {
    if (method === "session.prepare") {
      const image = args?.purpose === "image";
      requireValid(
        !this.task &&
          exact(args, "purpose", "chatId", "viewId", ...(image ? ["messageId", "ticket"] : [])) &&
          field(args.chatId) &&
          field(args.viewId) &&
          (image ? field(args.messageId) && field(args.ticket) : args.purpose === "watch") &&
          this.allowed(args.purpose),
      );
      const generation = randomUUID();
      const t = (this.task = {
        generation,
        viewId: args.viewId,
        purpose: args.purpose,
        chatId: args.chatId,
        sockets: new Set(),
        phase: "preparing",
        delivered: 0,
        deadline: performance.now() + limits.snapshot,
      });
      try {
        const summary = await this.call({ ...args, action: "prepare", generation }, 7000);
        requireValid(this.current(t) && summary.generation === generation && summary.purpose === t.purpose);
        t.name = String(summary.name)
          .replace(/[\p{Cc}\p{Cf}]/gu, " ")
          .slice(0, 100);
        if (image) {
          imageBytes({ ...summary.image, mime: "image/png" }).fill(0);
          const { sha256, width, height, size } = summary.image;
          t.image = { sha256, width, height, size };
        }
        t.phase = "prepared";
        t.monitor = setInterval(() => {
          if (this.task !== t) return;
          if (!this.allowed(t.purpose)) return this.stop("REVOKED");
          if (performance.now() > t.deadline + 500) return this.stop("ENDED");
          if (t.phase === "watching" && t.last && performance.now() - t.last > 6500 && !t.detached) {
            t.detached = true;
            this.report(t, "detached");
          }
        }, 500);
        t.monitor.unref?.();
        return {
          ...summary,
          name: t.name,
          remainingMs: Math.max(0, Math.ceil(t.deadline - performance.now())),
        };
      } catch {
        if (this.task === t) void this.stop("UNAVAILABLE");
        throw Error("Session unavailable");
      }
    }
    const t = this.task;
    if (method === "session.stop") {
      requireValid(exact(args, "viewId") && field(args.viewId));
      if (t && t.viewId === args.viewId) await this.stop();
      return true;
    }
    requireValid(t && this.current(t) && t.viewId === args?.viewId && args.generation === t.generation);
    const generation = t.generation;
    if (method === "session.arm") {
      requireValid(exact(args, "generation", "viewId") && t.phase === "prepared");
      t.phase = "arming";
      try {
        const state = await this.call({ generation, action: "arm" });
        requireValid(this.current(t));
        t.deadline = performance.now() + state.remainingMs;
        t.phase = "armed";
        await this.listen(t);
        requireValid(this.current(t));
        this.report(t, "armed");
        return true;
      } catch {
        if (this.task === t) void this.stop("UNAVAILABLE");
        throw Error("Session unavailable");
      }
    }
    requireValid(
      method === "session.confirm" &&
        exact(args, "generation", "viewId", "code", "language") &&
        typeof args.code === "string" &&
        /^\d{6}$/.test(args.code) &&
        ["en", "zh-TW", "th"].includes(args.language) &&
        t.phase === "pairing" &&
        !t.verifying,
    );
    t.verifying = true;
    try {
      const verified = await this.call({ generation, action: "verify", code: args.code });
      if (!verified) return false;
      requireValid(this.current(t) && t.phase === "confirming");
      const agreed = await this.confirm({ name: t.name, image: t.image, language: args.language });
      requireValid(this.current(t));
      if (!agreed) {
        await this.stop();
        return true;
      }
      t.last = performance.now();
      await this.call({ generation, action: "approve" });
      return true;
    } catch {
      if (this.task === t) void this.stop("UNAVAILABLE");
      throw Error("Session unavailable");
    } finally {
      t.verifying = false;
    }
  }
  async listen(t) {
    const path = join(this.dir, sessionSocket);
    await vacant(this.dir, path);
    requireValid(this.current(t));
    const server = (t.server = createServer({ allowHalfOpen: true }, (socket) => this.connect(t, socket)));
    server.maxConnections = 2;
    await new Promise((resolve, reject) => {
      server.once("close", () => reject(Error("Closed")));
      server.on("error", () => {
        if (this.task === t) void this.stop("UNAVAILABLE");
        reject(Error("Session unavailable"));
      });
      server.listen(path, resolve);
    });
    requireValid(this.current(t));
    chmodSync(path, 0o600);
    const info = lstatSync(path);
    requireValid(info.isSocket() && privateItem(info, 0o600));
    t.listening = true;
  }
  connect(t, socket) {
    if (!t.listening || !this.current(t) || t.sockets.size >= 2) return socket.destroy();
    t.sockets.add(socket);
    const input = [];
    let length = 0;
    let timer = setTimeout(() => socket.destroy(), 2000);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      clearTimeout(timer);
      t.sockets.delete(socket);
      if (t.writing === socket && this.task === t) void this.stop("OUTCOME_UNKNOWN");
    });
    socket.on("data", (bytes) => {
      length += bytes.length;
      if (length > limits.request) return socket.destroy();
      input.push(bytes);
    });
    // Require the client to half-close, even if an LF has already arrived.
    socket.once("end", async () => {
      clearTimeout(timer);
      timer = setTimeout(() => socket.destroy(), 6500);
      let request;
      try {
        requireValid(!socket.destroyed && this.current(t));
        request = validateRequest(parseLine(Buffer.concat(input), limits.request));
        socket.dispatched = true;
        const reply = validateReply(
          await this.call({ generation: t.generation, action: "dispatch", request }, 5700),
          request,
        );
        const image = request.method === "attachments.receive" && reply.ok;
        const next = request.method === "events.next" && reply.ok;
        const terminal = !reply.ok || request.method === "session.stop";
        if (image) requireValid(!t.written && reply.result.sha256 === t.image?.sha256 && t.phase === "spent");
        const data = JSON.stringify(reply) + "\n";
        requireValid(Buffer.byteLength(data) <= (image ? limits.imageResponse : limits.response));
        if (socket.destroyed || (!terminal && !this.current(t))) {
          if (image && this.task === t) void this.stop("OUTCOME_UNKNOWN");
          return socket.destroy();
        }
        // No yield between the generation/visibility check and socket.end.
        if (image) {
          t.written = true;
          t.writing = socket;
        }
        socket.end(data, (err) => {
          if (this.task !== t) return;
          if (image) {
            t.writing = undefined;
            void this.stop(err ? "OUTCOME_UNKNOWN" : "WRITTEN");
          } else if (next && !err) {
            t.last = performance.now();
            if (t.detached || t.delivered !== reply.result.next) {
              t.detached = false;
              t.delivered = reply.result.next;
              this.report(t, "watching");
            }
          }
        });
      } catch {
        if (request?.method === "attachments.receive" && socket.dispatched) {
          if (this.task === t) void this.stop("OUTCOME_UNKNOWN");
          return socket.destroy();
        }
        if (!socket.destroyed && !socket.writableEnded)
          socket.end(JSON.stringify(failure("UNAVAILABLE")) + "\n");
      }
    });
  }
}
