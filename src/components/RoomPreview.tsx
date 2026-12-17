import { HistoryButton, HistoryInline } from "./LocalHistory";
import { ChatPreviewEmoji, StickerImage } from "./LineArtwork";
import { PreviewMedia } from "./PreviewMedia";
import type { InlineEmoji } from "../lib/inline-emoji";
import { translateChatEvent, translateDisplayText, useAppTranslation } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { CheckCheck, Copy, Eye, RefreshCw, X } from "lucide-react";
import { lineyEngine } from "../lib/engine";
import "./RoomPreview.css";

type Draft = { id: string; revision: number; text: string; replyTo: string | null };
type PreviewMessage = {
  id: string;
  text: string;
  createdTime: number;
  senderName?: string;
  isMine: boolean;
  unsent?: boolean;
  contentType?: number;
  filename?: string;
  emoji?: InlineEmoji[];
  stickerUrl?: string;
  placeholder?: boolean;
};
type Snapshot = {
  messages: PreviewMessage[];
  drafts: Draft[];
  scope: string;
  unread: number;
  latest: number;
  kind: string;
};
export function RoomPreview({
  chatId,
  name,
  onClose,
  onRead,
}: {
  chatId: string;
  name: string;
  onClose: () => void;
  onRead: (time: number) => void;
}) {
  const { t, language } = useAppTranslation();
  function display(m?: PreviewMessage) {
    if (!m) return "";
    if (m.unsent) return t("ยกเลิกข้อความแล้ว");
    if (m.contentType === 18) return translateChatEvent(language, m.text);
    if (m.contentType === 0 && !m.placeholder && m.text) return m.text;
    if (m.contentType === 1 && ["", "IMAGE", "รูปภาพ"].includes(m.text)) return t("รูปภาพที่ส่ง");
    if (m.contentType === 7 && ["", "STICKER", "สติกเกอร์"].includes(m.text)) return t("สติกเกอร์ที่ส่ง");
    if (m.contentType === 2 && ["", "VIDEO", "วิดีโอ"].includes(m.text)) return t("วิดีโอ");
    return translateDisplayText(language, m.text) || m.filename || t("ข้อความที่ไม่ใช่ข้อความตัวอักษร");
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Snapshot>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [pending, setPending] = useState("");
  const epoch = useRef(0);
  const [token, setToken] = useState("");
  const [reload, setReload] = useState(0);
  const [large, setLarge] = useState(false);
  const refresh = () => setReload((n) => n + 1);
  const failure = t("กรุณารีเฟรชเพื่อตรวจสอบ");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const off = lineyEngine.on((e) => {
      if (["event.history.lock", "auth.logged_out", "engine.closed"].includes(e.type ?? "")) {
        epoch.current++;
        setToken("");
        setPending("");
      }
      if ((e.type === "event.message.unsent" || e.type === "event.message.removed") && e.chatId === chatId) {
        setRoom(undefined);
        refresh();
      }
      if (e.type === "event.drafts.updated" && e.chatId === chatId) refresh();
    });
    return () => {
      off();
      el.close();
    };
  }, [chatId]);
  useEffect(() => {
    let ignore = false;
    lineyEngine
      .request<Snapshot>("preview.get", { chatId })
      .then((data) => {
        if (ignore) return;
        setRoom(data);
        setStatus((old) => (old === failure ? "" : old));
        if (!feed.current?.childElementCount)
          requestAnimationFrame(() => feed.current?.lastElementChild?.scrollIntoView({ block: "end" }));
      })
      .catch(() => {
        if (!ignore) {
          setRoom(undefined);
          setStatus(failure);
        }
      });
    return () => {
      ignore = true;
    };
  }, [chatId, reload, failure]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      await action();
    } catch {
      setStatus(failure);
    } finally {
      setBusy(false);
    }
  }
  function copy(text: string) {
    void run(async () => {
      await navigator.clipboard.writeText(text);
      setStatus(t("คัดลอกแล้ว"));
    });
  }
  function access(scope: string) {
    void run(async () => {
      const current = ++epoch.current;
      setToken("");
      setPending("");
      try {
        const result = await lineyEngine.request<{ token?: string }>("access.set", { chatId, scope });
        if (epoch.current === current) setToken(result.token ?? "");
      } catch (error) {
        setRoom(undefined);
        throw error;
      } finally {
        refresh();
      }
    });
  }
  const last = room?.messages.at(-1);
  const current = last && /^\d+$/.test(last.id) && last.createdTime >= (room?.latest ?? 0);
  const copyLabel = t("คัดลอก");
  const close = t("ปิดตัวอย่าง");
  const button = t("รีเฟรชจากแคช");
  return (
    <dialog
      className="room-preview"
      ref={dialog}
      aria-labelledby="peek-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <Eye size={20} />
        <div>
          <strong id="peek-title">{name}</strong>
          <small>{t("ดูตัวอย่าง · ไม่ส่งสถานะอ่าน")}</small>
        </div>
        <HistoryButton
          room={{
            chatId,
            ids: room?.messages.map((m) => m.id) ?? [],
            jump: (index) => feed.current?.children[index]?.scrollIntoView({ block: "center" }),
          }}
        />
        <button aria-pressed={large} onClick={() => setLarge(!large)} aria-label={t("ขยายข้อความ")}>
          Aa
        </button>
        <button aria-label={button} title={button} onClick={refresh}>
          <RefreshCw size={16} />
        </button>
        <button aria-label={close} disabled={busy} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="peek-scroll">
        <div ref={feed} className={large ? "peek-feed large" : "peek-feed"}>
          {room?.messages.map((m, i) => {
            const text = display(m);
            const media = !m.unsent && [1, 2, 17].includes(m.contentType ?? 0);
            const sticker = !m.unsent && m.contentType === 7 && m.stickerUrl;
            const caption =
              !m.unsent &&
              ((!media && !sticker) ||
                ![t("รูปภาพที่ส่ง"), t("วิดีโอ"), t("สติกเกอร์ที่ส่ง"), t("Rich message")].includes(text));
            return (
              <article key={m.id}>
                {room.unread > 0 && current && i === room.messages.length - room.unread && (
                  <small className="peek-divider">{t("ยังไม่ได้อ่าน")}</small>
                )}
                <div>
                  <bdi>{m.isMine ? t("ฉัน") : m.senderName || name}</bdi>
                  <time>
                    {new Date(m.createdTime).toLocaleString(language, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })}
                  </time>
                  {caption && m.text && (
                    <button disabled={busy} onClick={() => copy(text)} aria-label={copyLabel} title={copyLabel}>
                      <Copy size={15} />
                    </button>
                  )}
                </div>
                {m.unsent ? (
                  m.isMine ? (
                    <p>{text}</p>
                  ) : (
                    <HistoryInline chatId={chatId} id={m.id} onView={() => {}} />
                  )
                ) : (
                  <>
                    {sticker && (
                      <StickerImage
                        key={sticker}
                        className="peek-sticker"
                        src={sticker}
                        fallback={<p>{t("สติกเกอร์ที่ส่ง")}</p>}
                      />
                    )}
                    {media && (
                      <PreviewMedia
                        key={reload}
                        chatId={chatId}
                        messageId={m.id}
                        video={m.contentType === 2}
                        kind={room.kind}
                      />
                    )}
                    {caption && (
                      <p dir="auto">
                        {m.emoji?.length && text === m.text ? (
                          <ChatPreviewEmoji text={text} emoji={m.emoji} />
                        ) : (
                          text
                        )}
                      </p>
                    )}
                    {m.filename && m.filename !== text && <small>{m.filename}</small>}
                  </>
                )}
              </article>
            );
          })}
        </div>
        {!room?.messages.length && <p>{room ? t("ไม่มีข้อความในแคช") : status || "…"}</p>}
        {room && !current && !!room.unread && <p>{t("ยังไม่มีข้อความล่าสุด")}</p>}
        {!!room?.drafts.length && (
          <section>
            <strong>{t("แบบร่าง · ยังไม่ส่ง")}</strong>
            {room.drafts.map((d) => (
              <div key={d.id}>
                {d.replyTo && (
                  <blockquote>{display(room.messages.find((m) => m.id === d.replyTo)) || failure}</blockquote>
                )}
                {draft?.id === d.id ? (
                  <>
                    {draft.revision !== d.revision && <small role="alert">{failure}</small>}
                    <textarea
                      aria-label={t("แก้ไข")}
                      value={draft.text}
                      maxLength={5000}
                      disabled={busy}
                      onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                    />
                    <button onClick={() => setDraft(undefined)} disabled={busy}>
                      {t("ยกเลิก")}
                    </button>
                    <button
                      disabled={busy || !draft.text.trim() || draft.revision !== d.revision}
                      onClick={() =>
                        run(async () => {
                          await lineyEngine.request("drafts.update", { chatId, ...draft });
                          setDraft(undefined);
                          refresh();
                        })
                      }
                    >
                      {t("บันทึก")}
                    </button>
                    <button
                      className="peek-action"
                      disabled={
                        busy ||
                        (!!draft.replyTo && !room.messages.some((m) => m.id === draft.replyTo && !m.unsent)) ||
                        !draft.text.trim() ||
                        draft.revision !== d.revision
                      }
                      onClick={() =>
                        run(async () => {
                          await lineyEngine.request(
                            "message.send",
                            {
                              chatId,
                              kind: room.kind,
                              text: draft.text,
                              localId: draft.id,
                              draftRevision: draft.revision,
                              relatedMessageId: draft.replyTo,
                            },
                            60000,
                          );
                          setDraft(undefined);
                          setStatus(t("ส่งแล้ว"));
                          refresh();
                        })
                      }
                    >
                      {t("ยืนยันส่ง")}
                    </button>
                  </>
                ) : (
                  <>
                    <p dir="auto">{d.text}</p>
                    <button disabled={busy} onClick={() => setDraft(d)}>
                      {t("ตรวจและแก้ไข")}
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await lineyEngine.request("drafts.discard", { chatId, id: d.id, revision: d.revision });
                          refresh();
                        })
                      }
                    >
                      {t("ลบ")}
                    </button>
                  </>
                )}
              </div>
            ))}
          </section>
        )}
        {room && (
          <details>
            <summary>
              Agent ·{" "}
              {room.scope === "off" ? t("ปิด") : room.scope === "read" ? t("อ่านเท่านั้น") : t("อ่านและร่าง")}
            </summary>
            <p>{t("สิทธิ์เฉพาะห้องนี้ คีย์ใหม่จะแทนคีย์เดิม ใช้กับเครื่องมือที่เชื่อถือเท่านั้น")}</p>
            <p>{t("เครื่องมืออาจส่งข้อความให้ AI ภายนอก การปิดหน้าต่างไม่ยกเลิกสิทธิ์")}</p>
            {!pending ? <>
              <button disabled={busy} onClick={() => setPending("read")}>{t("อ่านเท่านั้น")}</button>
              <button disabled={busy} onClick={() => setPending("draft")}>{t("อ่านและร่าง")}</button>
              {room.scope !== "off" && <button disabled={busy} onClick={() => setPending("off")}>{t("ยกเลิกสิทธิ์")}</button>}
            </> : <div className="grant-confirm" onKeyDown={e => {
              if (e.key === "Escape") { e.preventDefault(); setPending(""); }
            }}>
              <strong>{name} · {pending === "off" ? t("ยกเลิกสิทธิ์") : pending === "read" ? t("อ่านเท่านั้น") : t("อ่านและร่าง")}</strong>
              <p>{pending === "off" ? t("ยกเลิกทุกคีย์ของห้องนี้") :
                pending === "read" ? t("ค้นหาและอ่านข้อความในเครื่อง") : t("เขียนร่างได้ คุณต้องยืนยันก่อนส่ง")}</p>
              {room.scope !== "off" && <p>{t("คีย์เดิมจะใช้ไม่ได้ ร่างเดิมยังอยู่ในแอป")}</p>}
              <button autoFocus onClick={() => setPending("")}>{t("ยกเลิก")}</button>
              <button disabled={busy} onClick={() => access(pending)}>{t("ยืนยัน")}</button>
            </div>}
            {token && !pending && <>
              <p>{t("เก็บคีย์เป็นความลับ ระวังประวัติคลิปบอร์ด")}</p>
              <button disabled={busy} onClick={() => copy(token)}>{copyLabel} LINEY_TOKEN</button>
            </>}
          </details>
        )}
      </div>
      <footer>
        <small role="status">
          {status || (room?.unread ? t("ยังไม่อ่าน {{count}}", { count: room.unread }) : "")}
        </small>
        <button disabled={busy} onClick={onClose}>
          {t("ปิด")}
        </button>
        {!!room?.unread && (
          <button
            className="peek-action"
            disabled={busy || !current}
            onClick={() =>
              run(async () => {
                const receipt = await lineyEngine.request<{ newer?: boolean }>("chat.mark_read", {
                  chatId,
                  kind: room.kind,
                  messageId: last!.id,
                  previewTime: last!.createdTime,
                });
                if (receipt.newer) {
                  refresh();
                  return;
                }
                onRead(last!.createdTime);
                onClose();
              })
            }
          >
            <CheckCheck size={16} />
            {t("ทำเครื่องหมายว่าอ่านแล้ว")}
          </button>
        )}
      </footer>
    </dialog>
  );
}
