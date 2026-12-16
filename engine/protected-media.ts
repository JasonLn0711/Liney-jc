import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import {
  closeSync, constants, fsyncSync, fstatSync, openSync, readSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname } from "node:path";

// Each file has a fresh derived key. Only a whole authenticated chunk can
// contribute bytes to a range response, even for a one-byte seek.
export const CHUNK = 256 * 1024;
const MAGIC = Buffer.from("JC3GCM01");
const HEADER = 32; // magic, random 128-bit salt, uint64 length
const TAG = 16;
const LIMIT = 512 * 1024 * 1024;

function requireValid(value: unknown): asserts value {
  if (!value) throw new Error("Protected media unavailable");
}

function block(fd: number, at: number, length: number) {
  const out = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const n = readSync(fd, out, offset, length - offset, at + offset);
    requireValid(n > 0);
    offset += n;
  }
  return out;
}

function iv(index: number) {
  const nonce = Buffer.alloc(12);
  nonce.writeUInt32BE(index, 8);
  return nonce;
}

function derive(key: Buffer, path: string, header: Buffer) {
  requireValid(key.length === 32);
  const label = "LineyJC/media/1/" + basename(dirname(path)) + "/" + basename(path);
  return Buffer.from(hkdfSync("sha256", key, header.subarray(8, 24), label, 32));
}

export function syncDirectory(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export class ProtectedMedia {
  constructor(private readonly key: Buffer) {}

  private seal(path: string, size: number, source: (offset: number, length: number) => Uint8Array) {
    requireValid(size > 0 && size <= LIMIT);
    const header = Buffer.concat([MAGIC, randomBytes(16), Buffer.alloc(8)]);
    header.writeBigUInt64BE(BigInt(size), 24);
    const key = derive(this.key, path, header);
    const temp = path + ".jc-tmp-" + randomBytes(12).toString("hex");
    const fd = openSync(temp, "wx", 0o600);
    try {
      try {
        writeFileSync(fd, header);
        for (let pos = 0; pos < size; pos += CHUNK) {
          const cipher = createCipheriv("aes-256-gcm", key, iv(pos / CHUNK));
          cipher.setAAD(header);
          writeFileSync(fd, cipher.update(source(pos, Math.min(CHUNK, size - pos))));
          cipher.final();
          writeFileSync(fd, cipher.getAuthTag());
        }
        fsyncSync(fd);
      } finally { closeSync(fd); key.fill(0); }
      renameSync(temp, path);
      syncDirectory(dirname(path));
    } finally { rmSync(temp, { force: true }); }
  }

  write(path: string, bytes: Uint8Array) {
    this.seal(path, bytes.length, (p, n) => bytes.subarray(p, p + n));
  }

  private read(path: string, start: number, length: number, probe: boolean) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    let key: Buffer | undefined;
    try {
      const info = fstatSync(fd);
      requireValid(info.isFile() && info.nlink === 1 && info.size >= HEADER);
      const header = block(fd, 0, HEADER);
      requireValid(header.subarray(0, 8).equals(MAGIC));
      const size = Number(header.readBigUInt64BE(24));
      requireValid(size > 0 && size <= LIMIT && info.size === HEADER + size + Math.ceil(size / CHUNK) * TAG);
      requireValid(Number.isSafeInteger(start) && start >= 0 && start < size && Number.isSafeInteger(length) && length > 0);
      const end = Math.min(size, start + length);
      key = derive(this.key, path, header);
      const result: Buffer[] = [];
      for (let i = Math.floor(start / CHUNK); i * CHUNK < end; i++) {
        const offset = i * CHUNK;
        const n = Math.min(size - offset, CHUNK);
        const record = block(fd, HEADER + i * (CHUNK + TAG), n + TAG);
        const cipher = createDecipheriv("aes-256-gcm", key, iv(i));
        cipher.setAAD(header);
        cipher.setAuthTag(record.subarray(n));
        const bytes = cipher.update(record.subarray(0, n));
        cipher.final();
        if (!probe) result.push(bytes.subarray(Math.max(0, start - offset), Math.min(n, end - offset)));
      }
      return { size, bytes: result.length === 1 ? result[0] : Buffer.concat(result) };
    } finally { key?.fill(0); closeSync(fd); }
  }

  preview(path: string, max: number) {
    const result = this.read(path, 0, max, false);
    requireValid(result.size <= max);
    return result.bytes;
  }
  size(path: string) { return this.read(path, 0, 1, true).size; }
  bytes(path: string, start = 0, length = LIMIT) { return this.read(path, start, length, false).bytes; }

  // Invoked only during the one-time upgrade. A restart authenticates files
  // already converted before continuing with untouched Phase 2 entries.
  migrate(path: string) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = fstatSync(fd);
      requireValid(info.isFile() && info.nlink === 1);
      if (info.size >= MAGIC.length && block(fd, 0, MAGIC.length).equals(MAGIC)) {
        this.read(path, 0, LIMIT, true);
        return;
      }
      this.seal(path, info.size, (offset, len) => block(fd, offset, len));
    } finally { closeSync(fd); }
  }
}
