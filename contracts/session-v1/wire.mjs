// Separate from Local API v1. Do not register these methods as MCP tools.
import { createHash } from "node:crypto";
export const sessionSocket = "agent-session.sock";
export const limits = Object.freeze({
  request: 2048,
  response: 8192,
  imageResponse: 1400000,
  image: 1048576,
  batch: 16,
  backlog: 128,
  count: 4096,
  wait: 4000,
  pair: 60000,
  watch: 900000,
  resume: 30000,
  retain: 60000,
  receive: 30000,
  snapshot: 120000,
});
const check = (value) => {
  if (!value) throw new Error("Invalid session frame");
};
export const hex = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
export const digest = (data) => createHash("sha256").update(data).digest("hex");
export function exact(obj, ...fields) {
  return (
    obj !== null &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === fields.length &&
    fields.every((f) => Object.hasOwn(obj, f))
  );
}
const int = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
export function parseLine(bytes, max) {
  check(bytes.length <= max && bytes.indexOf(10) === bytes.length - 1 && bytes.length > 1);
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const obj = JSON.parse(text);
  // All property names are ASCII and all wire values are unescaped by construction.
  // Reject escapes and duplicate names, including names collapsed by JSON.parse.
  check(!text.includes("\\") && !text.includes("\r"));
  const stack = [obj];
  let names = 0;
  while (stack.length) {
    const value = stack.pop();
    if (value && typeof value === "object") {
      if (!Array.isArray(value)) names += Object.keys(value).length;
      for (const item of Object.values(value)) stack.push(item);
    }
  }
  // Cursor and version numbers are canonical decimal integers.
  check(!/[.eE+-]/.test(text.replace(/"[^"]*"|true|false/g, "")));
  check(names === (text.match(/"[^"]*"\s*:/g) ?? []).length);
  return obj;
}
export function validateRequest(frame) {
  check(
    exact(frame, "sessionVersion", "method", "params", "proof") &&
      frame.sessionVersion === 1 &&
      hex(frame.proof),
  );
  const p = frame.params;
  switch (frame.method) {
    case "session.open":
      check(exact(p, "purpose") && ["image", "watch"].includes(p.purpose));
      break;
    case "events.next":
      check(exact(p, "after") && int(p.after, 0, limits.count));
      break;
    case "attachments.receive":
    case "session.stop":
    case "session.await":
      check(exact(p));
      break;
    default:
      check(false);
  }
  return frame;
}
// A digest alone does not prove the child emitted our restricted PNG subset.
// Verify lengths, CRCs, RGB layout and the end of the stream without decoding.
let crcTable;
function crc(bytes) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  let value = 0xffffffff;
  for (const b of bytes) value = (value >>> 8) ^ crcTable[(value ^ b) & 255];
  return (value ^ 0xffffffff) >>> 0;
}
export function checkPng(b) {
  check(b.length >= 57 && b.length <= limits.image && b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a");
  let offset = 8,
    data = 0,
    chunks = 0;
  while (offset + 12 <= b.length) {
    const n = b.readUInt32BE(offset);
    const tag = b.toString("latin1", offset + 4, offset + 8);
    const end = offset + 8 + n;
    check(++chunks <= 4096 && end + 4 <= b.length && crc(b.subarray(offset + 4, end)) === b.readUInt32BE(end));
    if (offset === 8) {
      check(
        tag === "IHDR" &&
          n === 13 &&
          b.subarray(24, 29).toString("hex") === "0802000000" &&
          int(b.readUInt32BE(16), 1, 1280) &&
          int(b.readUInt32BE(20), 1, 1280),
      );
    } else if (tag === "IDAT") data += n;
    else {
      check(tag === "IEND" && !n && data > 0 && end + 4 === b.length);
      return;
    }
    offset = end + 4;
  }
  check(false);
}
export function imageBytes(r) {
  check(
    exact(r, "mime", "width", "height", "size", "sha256", "data") &&
      r.mime === "image/png" &&
      int(r.width, 1, 1280) &&
      int(r.height, 1, 1280) &&
      int(r.size, 33, limits.image) &&
      typeof r.data === "string" &&
      r.data.length === 4 * Math.ceil(r.size / 3) &&
      hex(r.sha256),
  );
  const b = Buffer.from(r.data, "base64");
  check(
    b.length === r.size &&
      b.toString("base64") === r.data &&
      digest(b) === r.sha256 &&
      b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      b.readUInt32BE(16) === r.width &&
      b.readUInt32BE(20) === r.height,
  );
  checkPng(b);
  return b;
}
export const failure = (code) => ({ sessionVersion: 1, ok: false, code });
export const success = (result) => ({ sessionVersion: 1, ok: true, result });
export function validateReply(frame, request) {
  check(frame?.sessionVersion === 1);
  if (frame.ok === false) {
    check(
      exact(frame, "sessionVersion", "ok", "code") &&
        ["UNAVAILABLE", "BUSY", "RATE_LIMITED", "GAP", "ENDED", "OUTCOME_UNKNOWN"].includes(frame.code),
    );
    return frame;
  }
  check(exact(frame, "sessionVersion", "ok", "result") && frame.ok === true);
  const r = frame.result;
  switch (request.method) {
    case "session.open":
      check(
        exact(r, "code", "remainingMs") &&
          typeof r.code === "string" &&
          /^\d{6}$/.test(r.code) &&
          int(r.remainingMs, 1, limits.pair),
      );
      break;
    case "session.await":
      check(
        exact(r, "state", "remainingMs") &&
          ["pending", "active"].includes(r.state) &&
          int(r.remainingMs, 1, limits.watch),
      );
      break;
    case "events.next":
      check(
        exact(r, "events", "next") &&
          Array.isArray(r.events) &&
          r.events.length <= limits.batch &&
          r.events.every(
            (e, i) =>
              exact(e, "seq", "type") && e.seq === request.params.after + i + 1 && e.type === "message.arrived",
          ) &&
          int(r.next, 0, limits.count) &&
          r.next === request.params.after + r.events.length,
      );
      break;
    case "attachments.receive":
      imageBytes(r).fill(0);
      break;
    case "session.stop":
      check(exact(r, "stopped") && r.stopped === true);
      break;
    default:
      check(false);
  }
  return frame;
}
