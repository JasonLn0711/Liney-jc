import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lineyEngine } from "../lib/engine";
import { invoke } from "../lib/desktop-api/core";
import { translateDisplayText,useAppTranslation } from "../lib/i18n";
import "./LocalHistory.css";

type Key = { chatId: string; id: string };
type Hit = Key & { sender: string; room: string; sent: number; hit: number; recalled: number; versions: number };
type FileInfo = { digest: string; variant: string; mime: string; name: string; size: number };
type Entry = {
  sender: string;
  sent: number;
  firstAt: number;
  recalled: number;
  expires: number;
  versions: { body: string; filename: string; observed: number; source: string; type: number }[];
  files: FileInfo[];
};
type Policy = {
  enabled: boolean;
  media: boolean;
  days: number;
  all: boolean;
  rooms: Record<string, boolean>;
  count: number;
  bytes: number;
  textBytes: number;
  cap: number;
  warning: boolean;
};
const call = <T,>(action: string, params: Record<string, unknown> = {}) =>
  lineyEngine.request<T>("localhistory." + action, params, 60000);
const closeHistory = () => window.dispatchEvent(new Event("history-close"));
const refresh = () => window.dispatchEvent(new Event("history-refresh"));
const time = (n: number) => (n ? new Date(n).toLocaleString(undefined, { hour12: false }) : "—");
const size = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.ceil(n / 1024) + " KB");
export function HistoryLock() {
  useEffect(() => {
    const off = lineyEngine.on((e) => {
      if (
        (e.type === "auth.persistence" && e.mode === "locked") ||
        ["event.history.lock", "auth.logged_out", "engine.closed", "event.message.removed"].includes(e.type ?? "")
      ) {
        closeHistory();
        refresh();
      }
      if (e.type === "event.history.unlock") refresh();
    });
    const hide = () => {
      if (document.hidden) closeHistory();
      else refresh();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      off();
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  return null;
}
function Attachment({ item, file }: { item: Key; file: FileInfo }) {
  const { t } = useAppTranslation();
  const [url, show] = useState("");
  const [failed, fail] = useState(false);
  function focusAttachment(event: React.SyntheticEvent<HTMLElement>) {
    const preview = event.currentTarget;
    if (document.activeElement === preview.previousElementSibling) preview.focus({ preventScroll: true });
  }
  async function open() {
    try {
      const result = await call<{ mime: string; data: string }>("file", { ...item, digest: file.digest });
      const mime = /^(image\/(jpeg|png|gif|webp|avif)|video\/mp4|audio\/(aac|ogg|mp4|mpeg|wav))$/i.test(
        result.mime,
      )
        ? result.mime
        : "application/octet-stream";
      const src = "data:" + mime + ";base64," + result.data;
      if (file.variant === "file" || mime.startsWith("application"))
        await invoke("save_file", { suggestedName: file.name, url: src });
      else show(src);
    } catch {
      fail(true);
    }
  }
  return (
    <section>
      <button onClick={url ? () => show("") : open}>
        {file.variant === "thumbnail" ? t("ดูภาพย่อ") : file.variant === "file" ? t("บันทึกเป็น") : t("ดูไฟล์แนบ")}{" "}
        · {file.name} · {size(file.size)}
      </button>
      {failed && <small role="alert">{t("ไฟล์ไม่พร้อมใช้งาน")}</small>}
      {url &&
        (url.startsWith("data:image") ? (
          <img src={url} alt={file.name} tabIndex={0} onLoad={focusAttachment} data-copy-image aria-keyshortcuts="Control+C" title={t("คัดลอกรูปภาพ (Ctrl+C)")} />
        ) : url.startsWith("data:audio") ? (
          <audio controls src={url} />
        ) : (
          <video controls src={url} onLoadedMetadata={focusAttachment} data-copy-video={file.name} aria-keyshortcuts="Control+C" title={t("คัดลอกไฟล์วิดีโอ (Ctrl+C)")} />
        ))}
    </section>
  );
}
function Body({ text }: { text: string }) {
  const { t } = useAppTranslation();
  const ref = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false),
    [full, setFull] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() =>
      setLong(el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * 6 + 1),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <p ref={ref} className={full ? "" : "lh-clamp"} dir="auto">
        {text}
      </p>
      {long && <button onClick={() => setFull(!full)}>{full ? t("ย่อ") : t("แสดงทั้งหมด")}</button>}
      <button
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setNotice(t("คัดลอกแล้ว")),
            () => setNotice(t("คัดลอกไม่ได้")),
          )
        }
      >
        {t("คัดลอกต้นฉบับ")}
      </button>{" "}
      <small role="status">{notice}</small>
    </>
  );
}
function Original({ item, hit, close }: { item: Key; hit?: number; close: () => void }) {
  const { t,language } = useAppTranslation();
  const [entry, set] = useState<Entry>(),
    [error, fail] = useState(false),
    [confirm, ask] = useState(false);
  const [details, expand] = useState("hit" in item);
  const { chatId, id } = item;
  useEffect(() => {
    let active = true;
    call<Entry>("get", { chatId, id }).then(
      (e) => {
        if (active) set(e);
      },
      () => {
        if (active) fail(true);
      },
    );
    return () => {
      active = false;
    };
  }, [chatId, id]);
  useEffect(() => {
    if (!entry?.expires) return;
    const timer = setInterval(() => {
      if (Date.now() >= entry.expires) {
        close();
        refresh();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [entry, close]);
  if (error) return <small role="alert">{t("ไม่พบข้อมูลในเครื่อง")}</small>;
  if (!entry) return <small>…</small>;
  const selected = entry.versions.find((v) => v.observed === hit) ?? entry.versions[0];
  return (
    <section className="lh-body">
      <strong>
        {selected !== entry.versions[0]
          ? t("พบในรุ่นเก่า มีการแก้ไขภายหลัง")
          : selected.source === "late"
            ? t("ได้รับหลังการยกเลิก")
            : entry.recalled
              ? t("เนื้อหาก่อนยกเลิก")
              : t("เวอร์ชันล่าสุดในเครื่อง")}
      </strong>
      {selected.body && <Body text={selected.type?translateDisplayText(language,selected.body):selected.body} />}
      {selected.filename && <p>{selected.filename}</p>}
      {!!selected.type && !entry.files.length && <small>{t("ไม่มีไฟล์แนบในเครื่อง")}</small>}
      {entry.files.map((f) => (
        <Attachment key={f.digest + f.variant} item={item} file={f} />
      ))}
      <button aria-expanded={details} onClick={() => expand(!details)}>
        {details ? t("ซ่อนรายละเอียด") : t("ดูรายละเอียด")}
      </button>
      {details && (
        <div className="lh-details">
          <small>
            {entry.sender} · {t("ส่งเมื่อ")} {time(entry.sent)}
          </small>
          <small>
            {t("ได้รับครั้งแรก")} {time(entry.firstAt)}
          </small>
          {!!entry.recalled && (
            <small>
              {t("ได้รับการยกเลิก")} {time(entry.recalled)}
            </small>
          )}
          {entry.versions.length > 1 &&
            entry.versions.map((v, i) => (
              <section key={v.observed}>
                <strong>
                  {i === 0 ? t("ล่าสุด") : t("เวอร์ชันก่อนหน้า")} · {time(v.observed)}
                </strong>
                {v === selected ? <small>{t("แสดงด้านบน")}</small> : <Body text={(v.type?translateDisplayText(language,v.body):v.body) || v.filename} />}
              </section>
            ))}
          {confirm ? (
            <>
              <p>{t("ลบทุกเวอร์ชันและไฟล์แนบอย่างถาวรหรือไม่")}</p>
              <button onClick={() => ask(false)}>{t("ยกเลิก")}</button>
              <button
                className="lh-danger"
                onClick={() =>
                  call("remove", { chatId, id }).then(
                    () => {
                      close();
                      refresh();
                    },
                    () => fail(true),
                  )
                }
              >
                {t("ยืนยันการลบ")}
              </button>
            </>
          ) : (
            <button className="lh-danger" onClick={() => ask(true)}>
              {t("ลบประวัติในเครื่อง")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
export function HistoryInline({
  chatId,
  id,
  edited = false,
  onView,
}: {
  chatId: string;
  id: string;
  edited?: boolean;
  onView: () => void;
}) {
  const { t } = useAppTranslation();
  const [open, toggle] = useState(false),
    [available, set] = useState<boolean>();
  const uid = useId();
  useEffect(() => {
    let active = true;
    const close = () => toggle(false);
    const check = () =>
      call<string[]>("status", { chatId, ids: [id] }).then(
        (ids) => {
          if (active) set(ids.includes(id));
        },
        () => {
          if (active) set(undefined);
        },
      );
    const update = () => {
      close();
      void check();
    };
    update();
    window.addEventListener("history-close", close);
    window.addEventListener("history-refresh", update);
    return () => {
      active = false;
      window.removeEventListener("history-close", close);
      window.removeEventListener("history-refresh", update);
    };
  }, [chatId, id, edited]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        toggle(false);
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [open]);
  return (
    <div className="lh" onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      {edited ? t("แก้ไขแล้ว") : t("↶ ยกเลิกการส่งข้อความแล้ว")}
      {available ? (
        <button
          aria-controls={uid}
          aria-expanded={open}
          onClick={() => {
            onView();
            closeHistory();
            toggle(!open);
          }}
        >
          {open ? t("ซ่อนต้นฉบับ") : edited ? t("ดูเวอร์ชัน") : t("ดูต้นฉบับ")}
        </button>
      ) : !edited && available === false ? (
        <small> · {t("ไม่ได้บันทึกต้นฉบับ")}</small>
      ) : null}
      <div id={uid}>{open && <Original item={{ chatId, id }} close={() => toggle(false)} />}</div>
    </div>
  );
}

function Preferences({ close }: { close: () => void }) {
  const { t } = useAppTranslation();
  const [policy, set] = useState<Policy>(),
    [load, include] = useState(false),
    [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  useEffect(() => {
    call<Policy>("settings").then(set, () => fail(true));
  }, []);
  if (error) return <p role="alert">{t("ไม่พบข้อมูลในเครื่อง")}</p>;
  if (!policy) return <p>…</p>;
  const p = policy;
  async function save(clear = false) {
    wait(true);
    try {
      if (clear) {
        if (!window.confirm(t("ลบประวัติและไฟล์แนบทั้งหมดในเครื่องถาวรหรือไม่"))) return;
        await call("clear", { confirm: true });
      } else {
        const impact = await call<Policy>("impact", { days: p.days });
        if (
          impact.count &&
          !window.confirm(
            t("รายการที่จะลบถาวร") + " " + impact.count + " · " + size(impact.bytes + impact.textBytes),
          )
        )
          return;
        await call("configure", { enabled: p.enabled, media: p.media, days: p.days, all: p.all, import: load });
      }
      refresh();
      close();
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset disabled={busy}>
      <p>
        {t("เก็บข้อความที่ได้รับแม้ผู้ส่งจะยกเลิก เข้ารหัสในเครื่องนี้เท่านั้น ตัวแทน AI อ่านประวัตินี้ไม่ได้")}
      </p>
      <label>
        <input type="checkbox" checked={p.enabled} onChange={(e) => set({ ...p, enabled: e.target.checked })} />
        {t("บันทึกข้อความที่ได้รับ")}
      </label>
      {p.enabled && (
        <>
          <select
            aria-label={t("ขอบเขต")}
            value={String(p.all)}
            onChange={(e) => set({ ...p, all: e.target.value === "true" })}
          >
            <option value="true">{t("ทุกห้องรวมถึงห้องใหม่")}</option>
            <option value="false">{t("เฉพาะห้องที่เลือก")}</option>
          </select>
          <small>{t("เลือกข้อยกเว้นจากการค้นหาในห้อง")}</small>
          <label>
            <input type="checkbox" checked={load} onChange={(e) => include(e.target.checked)} />
            {t("รวมข้อความในแคชที่ยังอ่านได้")}
          </label>
          <label>
            <input type="checkbox" checked={p.media} onChange={(e) => set({ ...p, media: e.target.checked })} />
            {t("เก็บไฟล์ที่ได้รับแล้ว สูงสุด 50 MB ต่อไฟล์ รวม 1 GB")}
          </label>
        </>
      )}
      <label>
        {t("ระยะเวลา")}{" "}
        <select value={p.days} onChange={(e) => set({ ...p, days: Number(e.target.value) })}>
          {[0, 30, 90, 365].map((n) => (
            <option key={n} value={n}>
              {n ? n + " " + t("วัน") : t("จนกว่าจะลบเอง")}
            </option>
          ))}
        </select>
      </label>
      <p>
        {p.count} · {t("ข้อความ")} {size(p.textBytes)} · {t("ไฟล์แนบ")} {size(p.bytes)} / {size(p.cap)}
      </p>
      {p.warning && <p role="alert">{t("บางไฟล์บันทึกไม่ได้ โปรดตรวจพื้นที่และขนาดไฟล์")}</p>}
      <button className="lh-danger" disabled={!p.count} onClick={() => save(true)}>
        {t("ล้างประวัติในเครื่องทั้งหมด")}
      </button>
      <button className="lh-primary" onClick={() => save()}>
        {t("บันทึก")}
      </button>
    </fieldset>
  );
}
type Room = { chatId: string; ids: string[]; jump: (index: number) => void; guard?: () => void };
function Search({ room, close }: { room: Room; close: () => void }) {
  const { t } = useAppTranslation();
  const [query, q] = useState(""),
    [sender, s] = useState(""),
    [date, d] = useState(""),
    [filter, f] = useState("recalled"),
    [global, g] = useState(false);
  const [hits, list] = useState<Hit[]>([]),
    [item, select] = useState<Hit>(),
    [error, fail] = useState(false),
    [offset, page] = useState(0),
    [revision, reload] = useState(0);
  const [p, set] = useState<Policy>();
  const index = room.chatId === item?.chatId ? room.ids.indexOf(item.id) : -1;
  useEffect(() => {
    const reset = () => {
      select(undefined);
      reload((v) => v + 1);
    };
    window.addEventListener("history-refresh", reset);
    return () => window.removeEventListener("history-refresh", reset);
  }, []);
  useEffect(() => {
    let live = true;
    call<Policy>("settings").then(
      (v) => {
        if (live) set(v);
      },
      () => fail(true),
    );
    return () => {
      live = false;
    };
  }, [revision]);
  useEffect(() => {
    let live = true;
    const start = new Date(date + "T00:00:00");
    const from = date ? start.getTime() : 0,
      to = date ? start.setDate(start.getDate() + 1) : 0;
    const timer = setTimeout(() => {
      call<Hit[]>("search", {
        chatId: global ? "" : room.chatId,
        global,
        query,
        sender,
        filter,
        from,
        to,
        offset,
      }).then(
        (v) => {
          if (live) list(v);
        },
        () => {
          if (live) fail(true);
        },
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [date, query, sender, global, filter, offset, room.chatId, revision]);
  if (error) return <p role="alert">{t("ไม่พบข้อมูลในเครื่อง")}</p>;
  return (
    <div className={"lh-grid" + (item ? " selected" : "")}>
      <div className="lh-list">
        <div
          className="lh-fields"
          onChange={() => {
            page(0);
            select(undefined);
          }}
        >
          <input
            type="search"
            autoComplete="off"
            placeholder={t("คำค้น")}
            aria-label={t("คำค้น")}
            value={query}
            onChange={(e) => q(e.target.value)}
          />
          <input
            autoComplete="off"
            placeholder={t("ผู้ส่ง")}
            aria-label={t("ผู้ส่ง")}
            value={sender}
            onChange={(e) => s(e.target.value)}
          />
          <input type="date" aria-label={t("วันที่")} value={date} onChange={(e) => d(e.target.value)} />
          <select aria-label={t("สถานะ")} value={filter} onChange={(e) => f(e.target.value)}>
            <option value="recalled">{t("ยกเลิกการส่งแล้ว")}</option>
            <option value="edited">{t("เคยแก้ไข")}</option>
            <option value="all">{t("ทั้งหมด")}</option>
          </select>
          <label>
            <input type="checkbox" checked={global} onChange={(e) => g(e.target.checked)} />
            {t("ค้นหาทุกห้อง")}
          </label>
        </div>
        {p?.enabled && !global && (
          <label>
            {t("บันทึกห้องนี้")}{" "}
            <select
              value={String(p.rooms[room.chatId] ?? "")}
              onChange={async (e) => {
                try {
                  const value = e.target.value;
                  await call("room", { chatId: room.chatId, allow: value === "" ? null : value === "true" });
                  refresh();
                } catch {
                  fail(true);
                }
              }}
            >
              <option value="">
                {t("ตามค่าเริ่มต้น")} · {p.all ? t("เปิด") : t("ปิด")}
              </option>
              <option value="true">{t("เปิด")}</option>
              <option value="false">{t("ปิด")}</option>
            </select>
          </label>
        )}
        {!hits.length && (
          <p>{p && !p.enabled ? t("เปิดการบันทึกในตั้งค่าความเป็นส่วนตัว") : t("ไม่พบข้อมูลในเครื่อง")}</p>
        )}
        {hits.slice(0, 30).map((h) => (
          <button
            className="lh-hit"
            aria-pressed={item === h}
            key={h.chatId + ":" + h.id}
            onClick={() => select(h)}
          >
            <bdi>
              {global && h.room ? h.room + " · " : ""}
              {h.sender} · {h.recalled ? t("ยกเลิกการส่งแล้ว") : h.versions > 1 ? t("เคยแก้ไข") : t("ได้รับแล้ว")}
            </bdi>
            <small>
              {time(h.sent)} · {h.versions} {t("เวอร์ชัน")}
            </small>
          </button>
        ))}
        {!!offset && (
          <button
            onClick={() => {
              select(undefined);
              page(offset - 30);
            }}
          >
            {t("ก่อนหน้า")}
          </button>
        )}
        {hits.length > 30 && (
          <button
            onClick={() => {
              select(undefined);
              page(offset + 30);
            }}
          >
            {t("ถัดไป")}
          </button>
        )}
      </div>
      {item && (
        <div className="lh-view">
          <button onClick={() => select(undefined)}>← {t("กลับ")}</button>
          {index >= 0 ? (
            <button
              onClick={() => {
                close();
                room.jump(index);
              }}
            >
              {t("กลับไปยังข้อความ")}
            </button>
          ) : (
            <small>{t("ข้อความนี้ไม่อยู่ในบทสนทนาล่าสุด")}</small>
          )}
          <Original
            key={item.chatId + ":" + item.id}
            item={item}
            hit={query ? item.hit : undefined}
            close={() => select(undefined)}
          />
        </div>
      )}
    </div>
  );
}
export function HistoryButton({ room }: { room?: Room }) {
  const { t } = useAppTranslation();
  const [open, set] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = room ? t("ประวัติในเครื่อง") : t("บันทึกข้อความที่ได้รับ");
  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    const close = () => set(false);
    el.showModal();
    window.addEventListener("history-close", close);
    return () => {
      el.close();
      window.removeEventListener("history-close", close);
    };
  }, [open]);
  return (
    <>
      <button
        className="lh-trigger"
        type="button"
        onClick={() => {
          room?.guard?.();
          closeHistory();
          set(true);
        }}
      >
        {title}
      </button>
      {open &&
        createPortal(
          <dialog
            aria-label={title}
            ref={dialog}
            className={"lh lh-dialog" + (room ? "" : " lh-settings")}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onCancel={(e) => {
              e.preventDefault();
              set(false);
            }}
          >
            <header>
              <strong>{title}</strong>
              <button onClick={() => set(false)} aria-label={t("ปิด")}>
                ✕
              </button>
            </header>
            {room ? <Search room={room} close={() => set(false)} /> : <Preferences close={() => set(false)} />}
          </dialog>,
          document.body,
        )}
    </>
  );
}
