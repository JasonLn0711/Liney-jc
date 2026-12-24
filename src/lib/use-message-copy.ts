import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { Chat, Message } from "../data/mock";
import { copyText } from "./chat-history";
import { useAppTranslation } from "./i18n";

// A long drag can outlive Chromium's user activation. Start the write on hold,
// then supply plain text on release or reject it without touching the clipboard.
function prepareDragWrite(signal: AbortSignal) {
  let provide!: (text: string) => void;
  const data = new Promise<Blob>((resolve, reject) => {
    provide = text => resolve(new Blob([text], {type: "text/plain"}));
    signal.addEventListener("abort", () => reject(signal.reason), {once: true});
  });
  const write = navigator.clipboard.write([new ClipboardItem({"text/plain": data})]);
  // Observe both promises even if permission is denied before Chromium reads the data.
  const result = Promise.allSettled([data, write]);
  return async (text: string) => {
    provide(text);
    const [, written] = await result;
    if (written.status === "rejected") throw written.reason;
  };
}

export function useMessageCopy(chat: Chat, messages: Message[] | undefined, self: string) {
  const { language, t } = useAppTranslation();
  const [range, setRange] = useState<[string, string] | null>(null);
  const [notice, setNotice] = useState("");
  const timer = useRef<number>(0);
  const cancel = useRef<(() => void) | null>(null);
  const latest = useRef(messages);
  useLayoutEffect(() => { latest.current = messages; }, [messages]);
  useLayoutEffect(() => () => {
    cancel.current?.();
    window.clearTimeout(timer.current);
    setNotice("");
  }, [chat.id]);

  async function write(rows: Message[], commit = (text: string) => navigator.clipboard.writeText(text)) {
    const transcript = rows.length > 1;
    const text = copyText(rows, language, chat.kind === "dm" ? chat.name : "", self, transcript);
    try {
      await commit(text);
      setNotice(t("คัดลอกแล้ว") + (transcript ? " · " + rows.length : ""));
    } catch {
      setNotice(t("คัดลอกไม่ได้"));
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 1800);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.buttons !== 1 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = event.target as Element;
    if (target.closest("button,a,input,textarea,[role=button],video,audio,.message-tools,.unread-divider")) return;
    const list = target.closest(".virtual-message-list");
    const first = target.closest<HTMLElement>(".message-wrap")?.dataset.copyId ?? "";
    if (!first || !list) return;
    cancel.current?.();
    const stage = event.currentTarget;
    const { pointerId, clientX, clientY } = event;
    const controller = new AbortController();
    const options = {signal:controller.signal, capture:true};
    let y = clientY, last = first, frame = 0;
    let drag: ((text: string) => Promise<void>) | undefined;
    const hold = window.setTimeout(() => {
      if (!stage.isConnected || controller.signal.aborted) return;
      stage.setPointerCapture(pointerId);
      drag = prepareDragWrite(controller.signal);
      window.getSelection()?.removeAllRanges();
      setNotice("");
      setRange([first, first]);
    }, 350);

    function stop() {
      controller.abort();
      window.clearTimeout(hold);
      cancelAnimationFrame(frame);
      if (stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
      if (drag) setRange(null);
      cancel.current = null;
    }
    cancel.current = stop;

    const update = () => {
      const rect = stage.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      const point = Math.max(rect.top + 2, bounds.top + 2, Math.min(y, rect.bottom - 2, bounds.bottom - 2));
      const wrap = document.elementFromPoint(rect.left + rect.width / 2, point)?.closest<HTMLElement>(".message-wrap");
      const id = wrap?.dataset.copyId ?? "";
      if (wrap && id && stage.contains(wrap) && id !== last) {
        last = id;
        setRange([first, last]);
      }
      const dy = y < rect.top + 36 ? -10 : y > rect.bottom - 36 ? 10 : 0;
      const before = stage.scrollTop;
      if (dy) stage.scrollTop += dy;
      if (stage.scrollTop !== before) frame = requestAnimationFrame(update);
    };
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      if (e.buttons !== 1) return stop();
      y = e.clientY;
      // Leave immediate drags to native text selection.
      if (!drag) {
        if (Math.hypot(e.clientX - clientX, y - clientY) > 5) stop();
        return;
      }
      e.preventDefault();
      cancelAnimationFrame(frame);
      update();
    }, options);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      if (!drag || first === last || e.button !== 0) return stop();
      const rows = latest.current ?? [];
      const a = rows.findIndex(m => m.id === first);
      const b = rows.findIndex(m => m.id === last);
      if (a >= 0 && b >= 0) void write(rows.slice(Math.min(a,b), Math.max(a,b)+1), drag);
      stop();
    }, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") stop(); }, options);
    window.addEventListener("blur", stop, {signal:controller.signal});
    window.addEventListener("pointercancel", stop, options);
    stage.addEventListener("lostpointercapture", stop, options);
  }

  const a = range ? messages?.findIndex(m => m.id === range[0]) ?? -1 : -1;
  const b = range ? messages?.findIndex(m => m.id === range[1]) ?? -1 : -1;
  return {
    start, single: (message: Message) => write([message]),
    selected: (i: number) => a >= 0 && b >= 0 && i >= Math.min(a,b) && i <= Math.max(a,b),
    dragging: !!range,
    notice: !range ? notice : a === b ? t("ลากเพื่อเลือกข้อความ") :
      t("ปล่อยเพื่อคัดลอก {{count}} ข้อความ · Esc ยกเลิก", {count: Math.abs(a-b)+1}),
  };
}
