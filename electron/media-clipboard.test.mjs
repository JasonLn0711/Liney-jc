import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHUNK, ProtectedMedia } from "../engine/protected-media";
import { createMediaClipboard } from "./media-clipboard.mjs";

const url = "liney-media://video/" + "a".repeat(64);
const inline = "data:video/mp4;base64,AAAAEGZ0eXBpc29tAAAAAA==";
function fixture(read) {
  const writes = [];
  const clipboard = { write: async ([item]) => writes.push(item.formats) };
  class ClipboardItem { constructor(formats) { this.formats = formats; } }
  const file = async () => fileURLToPath((await writes.at(-1)['electron application/osclipboard;format="text/uri-list"'].text()).trim());
  return { ...createMediaClipboard({ clipboard, ClipboardItem, read }), file, writes, clipboard };
}

test("copies the entire protected attachment privately and preserves it after a failed replacement", async () => {
  const root = mkdtempSync(join(tmpdir(), "jc-copy-"));
  const storage = new ProtectedMedia(Buffer.alloc(32, 7));
  const path = join(root, "encrypted.mp4");
  const bytes = Buffer.alloc(CHUNK + 10, 42);
  storage.write(path, bytes);
  const media = fixture((method, { start, length }) =>
    method === "jc.internal.size" ? storage.size(path) : storage.bytes(path, start, length));
  try {
    await media.copyVideo({ url, filename: "../fake.desktop" });
    const copy = await media.file();
    expect(basename(copy)).toMatch(/^Liney-\d+\.mp4$/);
    expect(statSync(dirname(copy)).mode & 0o777).toBe(0o700);
    expect(statSync(copy).mode & 0o777).toBe(0o600);
    expect(readFileSync(copy).equals(bytes)).toBe(true);
    media.clipboard.write = async () => { throw Error("busy"); };
    await expect(media.copyVideo({ url: inline })).rejects.toThrow();
    expect(existsSync(copy)).toBe(true);
    media.clear();
    expect(existsSync(copy)).toBe(false);
    expect(storage.bytes(path).equals(bytes)).toBe(true);
  } finally {
    media.clear();
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects paths, remote URLs, broken data, short streams and non-PNG bytes before clipboard writes", async () => {
  const media = fixture(method => method === "jc.internal.size" ? 4 : Buffer.alloc(3));
  for (const source of ["file:///tmp/movie.mp4", "https://example.org/v.mp4", url + "?x", inline + "!", url])
    await expect(media.copyVideo({ url: source })).rejects.toThrow();
  await expect(media.copyImage(Buffer.from("x"))).rejects.toThrow();
  expect(media.writes).toEqual([]);
});

test("local history copies MP4 bytes and a lock or new edit cancels pending reads", async () => {
  const media = fixture(() => 4);
  try {
    await media.copyVideo({ url: inline, filename: "短片.mp4" });
    const file = await media.file();
    expect(readFileSync(file).toString("base64")).toBe(inline.split(",")[1]);
    for (const interrupt of [media.cancel, media.clear]) {
      const pending = media.copyVideo({ url });
      interrupt();
      await expect(pending).rejects.toThrow();
    }
    expect(media.writes).toHaveLength(1);
    expect(existsSync(file)).toBe(false);
  } finally { media.clear(); }
});
