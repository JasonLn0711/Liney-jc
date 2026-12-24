import { createWriteStream, statfsSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { handleLineyMediaRequest, isVideoToken } from "./media-protocol.mjs";
import { temporaryProfile, watchTemporaryProfile } from "./privacy.mjs";
import { assertSaveSize, decodeDataUrl, MAX_SAVE_BYTES, sanitizeSuggestedName } from "./save-file.mjs";

const prefix = "liney-media://video/";
const inline = "data:video/mp4;base64,";
const raw = type => 'electron application/osclipboard;format="' + type + '"';

async function videoSource(url, read) {
  if (typeof url === "string" && url.startsWith(prefix) && isVideoToken(url.slice(prefix.length))) {
    const response = await handleLineyMediaRequest({ request: new Request(url), read });
    if (response.ok) return { body: response.body, size: Number(response.headers.get("Content-Length")) };
  }
  // The local history viewer already has the entire attachment in memory.
  if (typeof url === "string" && url.startsWith(inline) && url.length <= inline.length + Math.ceil(MAX_SAVE_BYTES / 3) * 4) {
    const bytes = assertSaveSize(decodeDataUrl(url));
    if (bytes.toString("base64") !== url.slice(inline.length)) throw new Error("Invalid video data");
    return { body: [bytes], size: bytes.length };
  }
  throw new Error("Video unavailable");
}

function videoName(name) {
  const safe = sanitizeSuggestedName(name).replace(/[\u202a-\u202e\u2066-\u2069]/g, "");
  return /^[^.].*\.(mp4|webm|mov|m4v)$/i.test(safe) && Buffer.byteLength(safe) <= 240
    ? safe : "Liney-" + Date.now() + ".mp4";
}

// File managers open the file after paste. Keep one private tmpfs copy, with
// one crash watcher per desktop process, never the encrypted cache path.
export function createMediaClipboard({ clipboard, ClipboardItem, read }) {
  let root, current, pending;
  const cancel = () => pending?.abort();
  function clear() {
    cancel();
    current?.();
  }
  async function copyVideo({ url, filename }) {
    cancel();
    const controller = new AbortController();
    pending = controller;
    let item;
    try {
      const { body, size } = await videoSource(url, read);
      controller.signal.throwIfAborted();
      const fs = statfsSync("/dev/shm");
      if (!Number.isSafeInteger(size) || size <= 0 || size > 250 * 1024 * 1024 ||
          fs.type !== 0x01021994 || size > fs.bavail * fs.bsize) throw new Error("Video unavailable");
      if (!root) {
        root = temporaryProfile({}, "/dev/shm");
        watchTemporaryProfile(root);
      }
      item = temporaryProfile({}, dirname(root.stateDir));
      const target = join(dirname(item.stateDir), videoName(filename));
      const output = createWriteStream(target, { flags: "wx", mode: 0o600 });
      await pipeline(body, output, { signal: controller.signal });
      controller.signal.throwIfAborted();
      if (output.bytesWritten !== size) throw new Error("Incomplete video");
      const uri = pathToFileURL(target).href;
      await clipboard.write([new ClipboardItem({
        [raw("text/uri-list")]: new Blob([uri + "\r\n"]),
        [raw("x-special/gnome-copied-files")]: new Blob(["copy\n" + uri]),
      })]);
      controller.signal.throwIfAborted();
      current?.();
      const expire = () => {
        clearTimeout(timer);
        item.cleanup();
        current = undefined;
      };
      const timer = setTimeout(expire, 5 * 60_000).unref();
      current = expire;
      return true;
    } catch {
      item?.cleanup();
      throw new Error("Could not copy video");
    } finally {
      if (pending === controller) pending = undefined;
    }
  }
  async function copyImage(data) {
    if (!(data instanceof Uint8Array) || Buffer.from(data.subarray(0, 8)).toString("hex") !== "89504e470d0a1a0a")
      throw new Error("Invalid PNG");
    const png = new Blob([assertSaveSize(data)], { type: "image/png" });
    cancel();
    await clipboard.write([new ClipboardItem({ "image/png": png })]);
    current?.();
    return true;
  }
  return { copyVideo, copyImage, cancel, clear };
}
