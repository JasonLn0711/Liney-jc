import { useEffect, useRef, useState } from "react";
import { Image, Play, RefreshCw } from "lucide-react";
import { sessionText } from "./session-text";
import { lineyEngine } from "../lib/engine";
import { useAppTranslation } from "../lib/i18n";
import { formatMediaDuration } from "../lib/message-presentation";

type Asset = { ticket?: string; url?: string; dataUrl?: string; durationMs?: number };

export function PreviewMedia({
  chatId,
  messageId,
  kind,
  video,
  onShare,
  sharing,
}: {
  chatId: string;
  messageId: string;
  kind: string;
  video: boolean;
  onShare?: (selection:{messageId:string;ticket:string})=>void;
  sharing?:boolean;
}) {
  const { t, language } = useAppTranslation();
  const [verify,setVerify]=useState(false);
  const [unverified,refuse]=useState(false);
  const frame = useRef<HTMLElement>(null);
  const [asset, set] = useState<Asset>({});
  const [loading, wait] = useState(true);
  const [failed, fail] = useState(false);
  const [large, zoom] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    const el = frame.current!;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) {
          el.querySelector("video")?.pause();
          return;
        }
        if (started) return;
        started = true;
        const method = !attempt ? "preview.media" : video ? "media.video" : "media.preview";
        lineyEngine
          .request<Asset>(
            method,
            {
              chatId,
              messageId,
              kind: kind === "openchat" ? "openchat" : "talk",
              ...(attempt ? { fromPreview: true, refresh: attempt > 1 } : {}),
              ...(verify ? { verifySource:true }:{}),
            },
            60000,
          )
          .then((data) => {
            if (!active) return;
            if (attempt && !(video ? data.url : data.dataUrl)) throw Error();
            refuse(verify && !data.ticket);
            set(data);
          })
          .catch(() => {
            if (active) { if(verify) refuse(true); else fail(true); }
          })
          .finally(() => {
            if (active) wait(false);
          });
      },
      { root: el.closest(".peek-scroll") },
    );
    let started = false;
    observer.observe(el);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [chatId, messageId, kind, video, attempt, verify]);
  const label = video ? t("วิดีโอ") : t("รูปภาพที่ส่ง");
  const action = failed ? t("ลองอีกครั้ง") : video ? t("โหลดวิดีโอ") : t("โหลดรูปภาพ");
  const error = () => {
    fail(true);
    set({});
  };
  return (
    <figure ref={frame} className={"peek-media" + (large ? " expanded" : "")}>
      {video && asset.url ? (
        <video src={asset.url} controls playsInline preload="metadata" aria-label={label} onError={error}
          data-copy-video="" aria-keyshortcuts="Control+C" title={t("คัดลอกไฟล์วิดีโอ (Ctrl+C)")}
          onLoadedMetadata={event => {
            if (attempt && document.activeElement === document.body) event.currentTarget.focus({ preventScroll: true });
          }}
        />
      ) : !video && asset.dataUrl ? (
        <button
          aria-label={large ? t("ย่อรูปภาพ") : t("ขยายรูปภาพ")}
          aria-expanded={large}
          data-copy-image
          aria-keyshortcuts="Control+C"
          title={t("คัดลอกรูปภาพ (Ctrl+C)")}
          onClick={() => zoom(!large)}
        >
          <img src={asset.dataUrl} alt={label} onError={error} />
        </button>
      ) : (
        <button
          className="peek-load"
          disabled={loading}
          aria-label={action}
          onClick={() => {
            wait(true);
            fail(false);
            setVerify(false);
            retry((n) => n + 1);
          }}
        >
          {video && asset.dataUrl && (
            <img alt="" src={asset.dataUrl} onError={() => set({ ...asset, dataUrl: undefined })} />
          )}
          <span>
            {loading ? <RefreshCw size={16} /> : video ? <Play size={18} /> : <Image size={18} />}
            {loading ? label + "…" : action} {formatMediaDuration(asset.durationMs)}
          </span>
        </button>
      )}
      {onShare && asset.dataUrl && <>
        <button className="session-media" disabled={loading || sharing} onClick={()=>{
          if (asset.ticket) return onShare({messageId,ticket:asset.ticket});
          wait(true);
          refuse(false);
          setVerify(true);
          retry(n=>n+1);
        }}>{sessionText(language,asset.ticket?"once":"check")}</button>
        {unverified && <figcaption role="status">{sessionText(language,"missing")}</figcaption>}
      </>}
      {failed && (
        <figcaption role="status">{video ? t("โหลดวิดีโอไม่สำเร็จ") : t("โหลดรูปภาพหลักไม่สำเร็จ")}</figcaption>
      )}
    </figure>
  );
}
