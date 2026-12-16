import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Check, LoaderCircle, Search, TriangleAlert, X } from "lucide-react";
import type { Chat } from "../data/mock";
import { lineyEngine } from "../lib/engine";
import { filterForwardCandidates, forwardCandidates, toggleForwardTarget } from "../lib/forward-selection";
import { useAppTranslation } from "../lib/i18n";
import { Avatar } from "./Avatar";
import "./ForwardModal.css";

type ForwardTargetResult = {
  chatId: string;
  ok: boolean;
  forwardedAs?: "relation" | "copy";
  error?: string;
};

export function ForwardModal({
  sourceChatId,
  sourceKind,
  messageId,
  chats,
  friends,
  hiddenChats,
  isBot,
  showOpenChat,
  onClose,
}: {
  sourceChatId: string;
  sourceKind: Chat["kind"];
  messageId: string;
  chats: Chat[];
  friends: Chat[];
  hiddenChats: Record<string, number>;
  isBot: (chat: Chat) => boolean;
  showOpenChat: boolean;
  onClose: () => void;
}) {
  const { t, td } = useAppTranslation();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ForwardTargetResult[] | null>(null);
  const [error, setError] = useState("");

  const candidates = useMemo(
    () => forwardCandidates(chats, friends, { currentChatId: sourceChatId, showOpenChat }),
    [chats, friends, showOpenChat, sourceChatId],
  );
  const [frequentIds, setFrequentIds] = useState<string[]>([]);
  const byId = useMemo(() => new Map(candidates.map(item => [item.id, item])), [candidates]);
  const eligible = useMemo(() => {
    const excluded = new Set(Object.keys(hiddenChats));
    for (const c of chats) {
      if (isBot(c)) excluded.add(c.id);
      else if ((c.lastMessageTime ?? 0) > hiddenChats[c.id]) excluded.delete(c.id);
    }
    return friends.filter(f => f.kind === "dm" && f.id !== sourceChatId && !isBot(f) && !excluded.has(f.id)).map(f => f.id);
  }, [friends, chats, hiddenChats, sourceChatId, isBot]);
  useEffect(() => {
    if (!eligible.length) return;
    let active = true;
    lineyEngine.request<string[]>("forward.frequent", { ids: eligible })
      .then(ids => { if (active && Array.isArray(ids)) setFrequentIds(ids); })
      .catch(() => { if (active) setFrequentIds([]); });
    return () => { active = false; };
  }, [eligible]);
  const frequent = frequentIds.filter(id => eligible.includes(id)).slice(0, 5);
  const toggle = (id: string) => setSelected(current => toggleForwardTarget(current, id));
  const visible = filterForwardCandidates(candidates, query);
  const canForward = !busy && selected.length > 0 && selected.every(id => byId.has(id));
  const sentCount = results?.filter((item) => item.ok).length ?? 0;
  const copyCount = results?.filter((item) => item.ok && item.forwardedAs === "copy").length ?? 0;
  const failures = results?.filter((item) => !item.ok) ?? [];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const send = async () => {
    if (!canForward) return;
    setBusy(true);
    setError("");
    try {
      const response = await lineyEngine.request<{ results: ForwardTargetResult[] }>("message.forward", {
        sourceChatId,
        kind: sourceKind,
        messageId,
        targets: selected.map((chatId) => ({
          chatId,
          kind: byId.get(chatId)!.kind,
        })),
      }, 60_000 + 60_000 * selected.length);
      setResults(response.results ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (chatId: string) => byId.get(chatId)?.name ?? chatId;

  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.section
        className="forward-modal"
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 8 }}
        transition={{ duration: 0.16 }}
        role="dialog"
        aria-modal="true"
        aria-label={t("ส่งต่อข้อความ")}
      >
        <header className="forward-header">
          <div><h2>{t("ส่งต่อข้อความ")}</h2></div>
          <button className="icon-button" type="button" onClick={onClose} disabled={busy} title={t("ปิด")}><X size={19} /></button>
        </header>

        {results ? (
          <div className="forward-results">
            <div className={`forward-result-summary ${failures.length ? "has-failure" : ""}`}>
              {failures.length ? <TriangleAlert size={16} /> : <Check size={16} />}
              <span>{t("ส่งแล้ว {{count}} แชต", { count: sentCount })}</span>
            </div>
            {copyCount ? <div className="forward-result-note">{t("ส่งต่อแบบสำเนา {{count}} แชต", { count: copyCount })}</div> : null}
            {failures.map((item) => (
              <div className="forward-result-failure" key={item.chatId}>
                <strong>{nameOf(item.chatId)}</strong>
                <span>{td(item.error ?? t("ส่งต่อไม่สำเร็จ"))}</span>
              </div>
            ))}
            <div className="forward-footer">
              <button className="primary-button" type="button" onClick={onClose}>{t("เสร็จสิ้น")}</button>
            </div>
          </div>
        ) : (
          <>
            {error ? <div className="forward-error"><TriangleAlert size={15} /><span>{td(error)}</span></div> : null}
            <div className="forward-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("ค้นหาแชตหรือเพื่อน")} autoFocus /></div>
            {selected.length > 0 && (
              <div className="forward-selected" role="group" aria-label={t("เลือกแล้ว {{count}} คน", {count: selected.length})}>
                {selected.map(id => {
                  const item = byId.get(id);
                  return <button key={id} type="button" disabled={busy} onClick={() => toggle(id)}
                    aria-label={t("นำ {{name}} ออก", { name: nameOf(id) })}>
                    {item && <Avatar chat={item} />}<strong>{nameOf(id)}</strong><X size={14} />
                  </button>;
                })}
              </div>
            )}
            <div className="forward-list">
              {!query.trim() && frequent.length > 0 && (
                <section className="forward-recent">
                  <h3>{t("เพื่อนที่คุยบ่อยใน 3 วัน")}</h3>
                  <div>{frequent.map(id => {
                    const item = byId.get(id);
                    if (!item) return null;
                    const checked = selected.includes(id);
                    return <button key={id} type="button" title={item.name} aria-label={item.name}
                      aria-pressed={checked} disabled={busy} onClick={() => toggle(id)}>
                      <Avatar chat={item} />{checked && <Check size={16} />}
                      <strong>{item.name}</strong>
                    </button>;
                  })}</div>
                </section>
              )}
              {visible.length ? visible.map((item) => {
                const checked = selected.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`forward-row ${checked ? "is-selected" : ""}`}
                    aria-pressed={checked}
                    disabled={busy}
                    aria-label={item.name}
                    onClick={() => toggle(item.id)}
                  >
                    <span className="forward-check">{checked ? <Check size={14} /> : null}</span>
                    <Avatar chat={item} />
                    <span className="forward-row-copy">
                      <strong>{item.name}</strong>
                      <small>{item.kind === "openchat" ? t("OpenChat") : item.subtitle ? td(item.subtitle) : (item.kind === "group" ? t("กลุ่ม") : t("เพื่อน"))}</small>
                    </span>
                  </button>
                );
              }) : <div className="forward-empty">{t("ไม่พบแชตที่ตรงกัน")}</div>}
            </div>
            <div className="forward-footer">
              <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>{t("ยกเลิก")}</button>
              <button className="primary-button" type="button" onClick={() => void send()} disabled={!canForward}>
                {busy ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} {t("ส่ง {{count}} แชต", { count: selected.length })}
              </button>
            </div>
          </>
        )}
      </motion.section>
    </motion.div>
  );
}
