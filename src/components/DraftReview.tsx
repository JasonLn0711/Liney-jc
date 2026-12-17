import {useEffect, useRef, useState} from "react";
import type {Draft as PublicDraft} from "../../automation/sdk.mjs";
import {lineyEngine} from "../lib/engine";
import {useAppTranslation} from "../lib/i18n";

export type ReviewDraft = Omit<PublicDraft,"chatId"> & {agentName?:string;source?: "tool"|"previous"|"desktop"|"unknown"};
type Edit = {base: ReviewDraft; text: string; check?: "save"|"send"|"discard"};
type Props = {
  chatId: string;
  name: string;
  kind: string;
  drafts: ReviewDraft[];
  original: (id:string) => string | undefined;
  refresh: () => void;
  report: (text:string) => void;
  busy: boolean;
  run: (action:()=>Promise<void>)=>Promise<void>;
  onDirty: (value:boolean)=>void;
  locked: boolean;
  available: boolean;
};

export function DraftReview({chatId,name,kind,drafts,original,refresh,report,busy,run,onDirty,locked,available}: Props) {
  const {t}=useAppTranslation();
  const [stored,setEdit]=useState<Edit>();
  const notice=useRef<HTMLDivElement>(null);
  const editor=useRef<HTMLTextAreaElement>(null);
  const generation=useRef(0);
  const current=drafts.find(row=>row.id===stored?.base.id);
  const edit=stored && current && !stored.check && stored.text===stored.base.text && !busy && available
    ? {base:current,text:current.text} : stored;
  const conflict=!!edit && !!current && current.revision!==edit.base.revision;
  const dirty=!!edit && (edit.text!==edit.base.text || !!edit.check);
  const missing=available && edit && !current;
  const rows=edit && !current ? [...drafts,edit.base] : drafts;

  useEffect(()=>{
    onDirty(dirty);
    return ()=>onDirty(false);
  },[dirty,onDirty]);
  const activeId=edit?.base.id;
  useEffect(()=>{
    if(activeId && !locked) editor.current?.focus();
  },[activeId,locked]);
  useEffect(()=>{
    if((conflict || edit?.check) && !locked) notice.current?.scrollIntoView({block:"nearest"});
  },[conflict,edit?.check,locked]);
  useEffect(()=>()=>{generation.current++},[locked,chatId]);

  function source(d:ReviewDraft){
    switch(d.source){
      case "tool":return t("แบบร่างจากเครื่องมือ");
      case "previous":return t("แบบร่างจากสิทธิ์เดิม");
      case "desktop":return t("คุณดูแลแบบร่างนี้");
      default:return t("ยังไม่ทราบที่มา");
    }
  }
  function cancel(){
    if(!dirty || window.confirm(t("ละทิ้งการแก้ไขที่ยังไม่ได้บันทึกหรือไม่"))){
      setEdit(undefined);
      report("");
    }
  }
  function choose(latest:ReviewDraft,keep:boolean){
    if(!edit)return;
    const version=generation.current;
    void run(async()=>{
      const snapshot=await lineyEngine.request<{drafts:ReviewDraft[]}>("preview.get",{chatId});
      if(version!==generation.current)return;
      const fresh=snapshot.drafts.find(d=>d.id===latest.id);
      if(!fresh || fresh.revision!==latest.revision){refresh();return}
      setEdit({base:fresh,text:keep?edit.text:fresh.text});
      report(t("เลือกข้อความแล้ว ยังไม่ได้บันทึก"));
      requestAnimationFrame(()=>editor.current?.focus());
    });
  }
  function write(action:NonNullable<Edit["check"]>,value:Edit){
    const version=generation.current;
    const {base,text}=value;
    void run(async()=>{
      try {
        if(action==="send"){
          await lineyEngine.request("message.send",{
            chatId,kind,text,localId:base.id,draftRevision:base.revision,relatedMessageId:base.replyTo
          },60000);
        } else {
          await lineyEngine.request(action==="save"?"drafts.update":"drafts.discard",{
            chatId,id:base.id,revision:base.revision,...(action==="save"?{text}:{})
          });
        }
        if(version!==generation.current)return;
        setEdit(undefined);
        report(action==="send"?t("ส่งแล้ว"):action==="save"?t("บันทึกแล้ว ยังไม่ได้ส่ง"):"");
      } catch {
        if(version===generation.current) setEdit({...value,check:action});
      } finally {
        if(version===generation.current) refresh();
      }
    });
  }
  function verify(value:Edit){
    const version=generation.current;
    void run(async()=>{
      const {base,check}=value;
      const result=await lineyEngine.request<{state:string}>("drafts.outcome",{chatId,id:base.id});
      const snapshot=await lineyEngine.request<{drafts:ReviewDraft[]}>("preview.get",{chatId});
      if(version!==generation.current)return;
      refresh();
      const saved=snapshot.drafts.find(d=>d.id===base.id);
      if(check==="send" && ["queued","sending","failed"].includes(result.state)){
        report(result.state==="failed"?t("ส่งไม่สำเร็จ"):t("อยู่ในคิวส่ง"));
        setEdit(undefined);
      } else if(saved && check==="save" && saved.source==="desktop" &&
              saved.revision===base.revision+1 && saved.text===value.text.trim()){
        setEdit(undefined);
        report(t("บันทึกแล้ว ยังไม่ได้ส่ง"));
      } else if(saved && result.state==="draft"){
        setEdit({...value,check:undefined});
        report(t("ตรวจสอบแบบร่างแล้ว โปรดตรวจข้อความ"));
      } else if(check==="discard" && !saved){
        setEdit(undefined);
        report(t("ไม่มีแบบร่างนี้แล้ว"));
      } else {
        report(t("ยังยืนยันผลไม่ได้ โปรดตรวจสอบก่อนทำซ้ำ"));
      }
    });
  }
  if(locked || !rows.length)return null;
  return (
    <section className="draft-review">
      <strong>{edit?.check==="send"?t("ยังยืนยันการส่งไม่ได้"):t("แบบร่าง · ยังไม่ส่ง")}</strong>
      {rows.map(d=>{
        const target=d.replyTo?original(d.replyTo):undefined;
        const unavailable=!!d.replyTo && target===undefined;
        const editing=edit?.base.id===d.id;
        const disabled=busy||!available||conflict||!!missing||!!edit?.check||unavailable||!edit?.text.trim();
        return <div className="review-item" key={d.id}>
          <small>{source(d)}{d.agentName && <> · <bdi>{d.agentName}</bdi></>}</small>
          {d.replyTo && <blockquote>{target ?? t("ไม่สามารถตอบข้อความเดิมได้")}</blockquote>}
          {editing && edit ? <>
            <textarea ref={editor} aria-label={t("แก้ไข")} value={edit.text} maxLength={5000}
              readOnly={busy||!!edit.check||!!missing||unavailable}
              onChange={e=>setEdit({...edit,text:e.target.value})} />
            {edit.check ? <div className="review-notice" ref={notice}>
              <strong role="alert">{edit.check==="send"?t("ยังยืนยันผลไม่ได้ โปรดตรวจสอบก่อนทำซ้ำ"):edit.check==="save"?t("ยังยืนยันการบันทึกไม่ได้"):t("ยังยืนยันการลบไม่ได้")}</strong>
              <button disabled={busy} onClick={()=>verify(edit)}>{t("ตรวจสอบอีกครั้ง")}</button>
            </div> : missing ? <small role="alert">{t("ไม่มีแบบร่างนี้แล้ว")}</small> :
              conflict && <div className="review-notice" ref={notice}>
                <strong role="alert">{t("แบบร่างมีเวอร์ชันใหม่")}</strong>
                <p dir="auto">{d.text}</p>
                <button disabled={busy} onClick={()=>choose(d,false)}>{t("ใช้เวอร์ชันใหม่")}</button>
                <button disabled={busy} onClick={()=>choose(d,true)}>{t("เก็บข้อความของฉัน")}</button>
              </div>}
            {!missing && !edit.check && d.source==="tool" &&
              <small>{t("เมื่อบันทึกแล้ว เครื่องมือจะดูหรือแก้ไขแบบร่างนี้ไม่ได้")}</small>}
            <div className="review-actions">
              <button disabled={busy} onClick={cancel}>{t("ยกเลิก")}</button>
              <button disabled={disabled} onClick={()=>write("save",edit)}>
                {d.source==="desktop"?t("บันทึกการแก้ไข"):t("บันทึกและรับช่วง")}
              </button>
            </div>
            <div className="review-send">
              <bdi>{name}</bdi>
              <button className="peek-action" disabled={disabled} onClick={()=>write("send",edit)}>
                {t("ยืนยันส่ง")}
              </button>
            </div>
          </> : <>
            <p dir="auto">{d.text}</p>
            <button disabled={busy||!!edit||!available} onClick={()=>{setEdit({base:d,text:d.text});report("")}}>
              {t("ตรวจและแก้ไข")}
            </button>
            <button disabled={busy||!!edit||!available} onClick={()=>write("discard",{base:d,text:d.text})}>
              {t("ลบ")}
            </button>
          </>}
        </div>
      })}
    </section>
  );
}
