import { useEffect, useRef, useState } from "react";
import { FileDown, LockKeyholeOpen } from "lucide-react";
import type { Chat } from "../data/mock";
import { chatHistory, type HistoryPage } from "../lib/chat-history";
import { lineyEngine } from "../lib/engine";
import { useAppTranslation } from "../lib/i18n";

export function ChatHistoryDownload({chat}: {chat: Chat}) {
  const { t, language, locale } = useAppTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const job = useRef<AbortController | null>(null);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const title = t("ดาวน์โหลดประวัติแชต");
  useEffect(() => () => job.current?.abort(), []);

  function cancel() {
    job.current?.abort();
    job.current = null;
    setBusy(false);
    dialog.current?.close();
  }

  async function download() {
    if (job.current || !window.lineyDesktop) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    const loading = (count:number) => setNotice(t("กำลังรวบรวมข้อความ {{count}} รายการ", {count:count.toLocaleString(locale)}));
    loading(0);
    try {
      const params = {chatId:chat.id, kind:chat.kind==="openchat" ? "openchat" : "talk", limit:100};
      const {data,count} = await chatHistory(chat, language, async cursor => {
        if (cursor) return lineyEngine.request<HistoryPage>("message.history",{...params,...cursor},45000);
        const messages = await lineyEngine.request<HistoryPage["messages"]>("message.list",params,45000);
        return {messages,hasMore:messages.length>0};
      }, controller.signal, loading);
      controller.signal.throwIfAborted();
      if (!count) return setNotice(t("ไม่มีข้อความให้ดาวน์โหลด"));
      if (data.length > 50*1024*1024) return setNotice(t("ประวัติแชตเกินขนาด 50 MB"));
      const suggestedName = "Liney-" + chat.name.slice(0,80) + "-" + new Date().toLocaleDateString("sv-SE") + ".txt";
      const result = await window.lineyDesktop.invoke<{saved:boolean; canceled?:boolean}>("save_file",{suggestedName,data});
      if (controller.signal.aborted) return;
      if (result.canceled) return setNotice("");
      if (!result.saved) throw Error("Save failed");
      setNotice(t("บันทึกข้อความแล้ว {{count}} รายการ",{count:count.toLocaleString(locale)}));
    } catch {
      if (!controller.signal.aborted) setNotice(t("ดาวน์โหลดประวัติแชตไม่สำเร็จ โปรดลองอีกครั้ง"));
    } finally {
      if (job.current===controller) {
        job.current=null;
        setBusy(false);
      }
    }
  }

  return <>
    <button type="button" className="icon-button history-download" title={title} aria-label={title}
      onClick={()=>{setNotice("");dialog.current?.showModal();}}><FileDown size={20}/></button>
    <dialog className="history-dialog" aria-labelledby="history-title" ref={dialog} onCancel={cancel}>
      <h2 id="history-title"><FileDown size={20}/>{title}</h2>
      <strong>{chat.name}</strong>
      <p>{t("ข้อความทั้งหมดที่เข้าถึงได้ในแชตนี้ รวมถึงประวัติเก่า บันทึกเป็นไฟล์ TXT โดยไม่รวมไฟล์แนบ")}</p>
      <p className="history-warning"><LockKeyholeOpen size={17}/>{t("ไฟล์นี้ไม่ได้เข้ารหัส โปรดบันทึกไว้ในที่ส่วนตัว")}</p>
      <div role="status">{notice}</div>
      <footer>
        <button type="button" onClick={cancel}>{busy ? t("ยกเลิก") : t("ปิด")}</button>
        <button type="button" disabled={busy} onClick={()=>void download()}>{t("ดาวน์โหลด")} .txt</button>
      </footer>
    </dialog>
  </>;
}
