import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "../lib/desktop-api/core";
import { translateText, type AppLanguage } from "../lib/i18n";

type Preview = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement;

// The photo editor sits above the gallery. Inline media belongs to the focused
// control only, so playing a video never takes over copying a message or draft.
function previewTarget(): Preview | null {
  const focused = document.activeElement;
  if (!focused || focused.matches("input, textarea, [contenteditable=true]") || window.getSelection()?.toString()) return null;
  const scope = focused.closest("dialog[open]") ?? document;
  const viewer = scope.querySelector<HTMLCanvasElement>("canvas[data-copy-viewer]")
    ?? scope.querySelector<HTMLImageElement>("img[data-copy-viewer]");
  if (viewer) return viewer;
  if (focused instanceof HTMLVideoElement && focused.hasAttribute("data-copy-video")) return focused;
  if (focused instanceof HTMLImageElement && focused.hasAttribute("data-copy-image")) return focused;
  return focused.matches("button[data-copy-image]") ? focused.querySelector("img") : null;
}

async function imageBytes(source: HTMLImageElement | HTMLCanvasElement) {
  const canvas = source instanceof HTMLCanvasElement ? source : document.createElement("canvas");
  if (source instanceof HTMLImageElement) {
    if (!source.complete || !source.naturalWidth || !source.naturalHeight) throw new Error("Image unavailable");
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image unavailable");
    context.drawImage(source, 0, 0);
  }
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("Image unavailable");
  return new Uint8Array(await png.arrayBuffer());
}

export function MediaClipboard({ language }: { language: AppLanguage }) {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let timer: number;
    let generation = 0;
    const onCopy = async (event: ClipboardEvent) => {
      if (!event.isTrusted || event.defaultPrevented) return;
      const request = ++generation;
      window.clearTimeout(timer);
      setNotice("");
      const media = previewTarget();
      if (!media) return;
      event.preventDefault();
      const video = media instanceof HTMLVideoElement;
      const show = (text: string) => {
        if (request === generation) setNotice(translateText(language, text));
      };
      try {
        if (media.ariaBusy === "true") throw new Error("Loading");
        if (video) {
          show("กำลังคัดลอกวิดีโอ…");
          const copied = await invoke("copy_video", { url: media.currentSrc || media.src, filename: media.dataset.copyVideo });
          if (!copied) throw new Error("Video unavailable");
          show("คัดลอกไฟล์วิดีโอแล้ว วางภายใน 5 นาที");
        } else {
          const data = await imageBytes(media);
          if (request !== generation) return;
          if (!await invoke("copy_image", { data })) throw new Error("Image unavailable");
          show("คัดลอกรูปภาพแล้ว");
        }
      } catch {
        show("คัดลอกไม่สำเร็จ");
      }
      if (request === generation) timer = window.setTimeout(() => setNotice(""), video ? 3500 : 1800);
    };
    // Electron handles Ctrl+C before keydown and dispatches the native copy event.
    window.addEventListener("copy", onCopy);
    return () => {
      generation++;
      window.clearTimeout(timer);
      window.removeEventListener("copy", onCopy);
    };
  }, [language]);

  if (!notice) return null;
  const host = document.activeElement?.closest("dialog[open]") ?? document.body;
  return createPortal(<div className="copy-notice media-copy-notice" role="status">{notice}</div>, host);
}
