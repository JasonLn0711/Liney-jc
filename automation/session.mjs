// Independent of the persistent Local API. No token, room selector or resume file.
import { randomBytes, randomInt } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  imageBytes,
  limits,
  parseLine,
  sessionSocket,
  validateReply,
  validateRequest,
} from "./session-wire.mjs";

export class SessionError extends Error {
  constructor(code, stage, partial = false) {
    super(code);
    this.name = "SessionError";
    this.code = code;
    this.stage = stage;
    this.partial = partial;
    this.retryable = code === "NOT_CONNECTED" && !partial;
  }
}

function endpoint(dir) {
  try {
    const path = join(dir, sessionSocket);
    if (!isAbsolute(dir) || realpathSync(dir) !== dir || Buffer.byteLength(path) >= 108) throw Error();
    for (const [item, mode] of [
      [dir, 0o700],
      [path, 0o600],
    ]) {
      const stat = lstatSync(item);
      if (
        stat.uid !== process.getuid() ||
        (stat.mode & 0o777) !== mode ||
        !(item === dir ? stat.isDirectory() : stat.isSocket())
      )
        throw Error();
    }
    return path;
  } catch (err) {
    throw new SessionError(err.code === "ENOENT" ? "NOT_CONNECTED" : "LOCAL_SETUP", "connect");
  }
}

function exchange(dir, request, signal, timeout) {
  const { method } = validateRequest(request);
  const image = method === "attachments.receive";
  const cap = image ? limits.imageResponse : limits.response;
  const path = endpoint(dir);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new SessionError("CANCELLED", method));
    if (timeout <= 0) return reject(new SessionError("NOT_CONNECTED", method));
    const socket = createConnection(path);
    const chunks = [];
    let size = 0,
      sent = false,
      finished = false;
    const timer = setTimeout(fail, timeout);
    const cancel = () => fail(true);
    function done() {
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      for (const chunk of chunks) chunk.fill(0);
      socket.destroy();
    }
    function fail(interrupted = false) {
      if (finished) return;
      done();
      const unknown = image && sent;
      reject(
        new SessionError(
          interrupted ? "CANCELLED" : unknown ? "OUTCOME_UNKNOWN" : "NOT_CONNECTED",
          method,
          unknown,
        ),
      );
    }
    signal?.addEventListener("abort", cancel, { once: true });
    socket.on("error", () => fail());
    socket.once("close", () => fail());
    socket.once("connect", () => {
      if (finished) return;
      sent = true;
      socket.end(JSON.stringify(request) + "\n");
    });
    socket.on("data", (chunk) => {
      size += chunk.length;
      if (size > cap) return fail();
      chunks.push(chunk);
    });
    socket.once("end", () => {
      if (finished) return;
      try {
        const data = Buffer.concat(chunks);
        let reply;
        try {
          reply = validateReply(parseLine(data, cap), request);
        } finally {
          data.fill(0);
        }
        done();
        if (!reply.ok) reject(new SessionError(reply.code, method));
        else resolve(reply.result);
      } catch {
        fail();
      }
    });
  });
}

async function run(purpose, options) {
  const {
    signal,
    onPair,
    onBatch,
    onProgress,
    dir = process.env.LINEY_DIR ||
      join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "liney-jc-preview"),
  } = options ?? {};
  if (
    !(signal instanceof AbortSignal) ||
    typeof onPair !== "function" ||
    (purpose === "watch" && typeof onBatch !== "function") ||
    (onProgress !== undefined && typeof onProgress !== "function")
  )
    throw new SessionError("INVALID_INPUT", "setup");
  const proof = randomBytes(32).toString("hex");
  let expiry = performance.now() + limits.pair;
  let stage = "connect",
    processed = 0,
    opened = false,
    clean = false,
    partial = false;
  const remaining = () => Math.ceil(expiry - performance.now());
  const status = (name) => {
    stage = name;
    onProgress?.({ stage, processed });
  };
  const request = (method, params = {}) => {
    const left = remaining();
    // A waiting Worker cannot send ENDED until the lease actually expires.
    // Allow its terminal frame to arrive on that same request. This never
    // extends the payload deadline or starts a new read after expiry.
    const terminalMs = method === "events.next" && left > 0 ? 250 : 0;
    return exchange(
      dir,
      { sessionVersion: 1, proof, method, params },
      signal,
      Math.min(6000, left + terminalMs),
    );
  };
  const pause = async (ms) => {
    if (ms >= remaining()) throw new SessionError("GAP", stage);
    await delay(ms, undefined, { signal });
  };
  const callback = async (fn, arg, max) => {
    if (signal.aborted) throw new SessionError("CANCELLED", stage);
    let timer, abort;
    try {
      await Promise.race([
        new Promise((_, reject) => {
          abort = () => reject(new SessionError("CANCELLED", stage));
          signal.addEventListener("abort", abort, { once: true });
          timer = setTimeout(
            () => reject(new SessionError(stage === "batch" ? "GAP" : "UNAVAILABLE", stage)),
            Math.min(max, remaining()),
          );
        }),
        Promise.resolve().then(() => {
          if (signal.aborted) throw new SessionError("CANCELLED", stage);
          if (remaining() <= 0) throw new SessionError(stage === "batch" ? "GAP" : "UNAVAILABLE", stage);
          return fn(arg);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  };
  try {
    status("connect");
    const start = performance.now();
    const open = await request("session.open", { purpose });
    opened = true;
    expiry = start + open.remainingMs;
    status("pair");
    await callback(onPair, open.code, limits.pair);
    open.code = "";
    status("waiting");
    for (;;) {
      const ready = await request("session.await");
      if (ready.state === "active") {
        expiry =
          performance.now() + Math.min(ready.remainingMs, purpose === "watch" ? limits.watch : limits.receive);
        break;
      }
      if (remaining() <= 0) throw new SessionError("UNAVAILABLE", stage);
    }
    if (purpose === "image") {
      status("receive");
      const image = await request("attachments.receive");
      partial = true;
      status("verify");
      const bytes = imageBytes(image);
      image.data = "";
      if (remaining() <= 0 || signal.aborted) {
        bytes.fill(0);
        throw new SessionError("OUTCOME_UNKNOWN", stage, true);
      }
      clean = true;
      return { mime: image.mime, width: image.width, height: image.height, bytes };
    }
    status("watching");
    for (;;) {
      let batch,
        attempt = 0,
        started;
      for (;;) {
        started = performance.now();
        try {
          batch = await request("events.next", { after: processed });
          break;
        } catch (err) {
          if (err.code === "ENDED") {
            clean = true;
            return { reason: "ended", processed };
          }
          if (signal.aborted) throw err;
          if (!["NOT_CONNECTED", "RATE_LIMITED", "BUSY"].includes(err.code) || attempt >= 3)
            throw new SessionError("GAP", "watching", processed > 0);
          status("reconnecting");
          await pause([500, 1000, 2000][attempt++] + randomInt(80));
        }
      }
      if (remaining() <= 0 || signal.aborted) throw new SessionError("GAP", "watching");
      if (batch.events.length) {
        status("batch");
        partial = true;
        await callback(onBatch, batch.events, limits.resume);
        processed = batch.next;
      }
      status("watching");
      // Leave the Worker enough time to coalesce bursts into the next batch.
      const rest = 255 - (performance.now() - started);
      if (rest > 0) await pause(rest);
    }
  } catch (err) {
    const uncertain = partial || err?.partial === true;
    if (signal.aborted) throw new SessionError("CANCELLED", stage, uncertain);
    if (err instanceof SessionError) throw new SessionError(err.code, err.stage, uncertain);
    throw new SessionError(
      stage === "batch" ? "GAP" : purpose === "image" && partial ? "OUTCOME_UNKNOWN" : "UNAVAILABLE",
      stage,
      uncertain,
    );
  } finally {
    if (opened && !clean) {
      try {
        await exchange(dir, { sessionVersion: 1, proof, method: "session.stop", params: {} }, null, 950);
      } catch {
        /* The desktop also expires the lease. No new pairing or image retry. */
      }
    }
  }
}

export function watch(options) {
  return run("watch", options);
}
export function receiveImage(options) {
  return run("image", options);
}
