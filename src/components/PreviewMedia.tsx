import { useEffect, useRef, useState } from "react";
import { Image, Play, RefreshCw } from "lucide-react";
import { lineyEngine } from "../lib/engine";
import { useAppTranslation } from "../lib/i18n";
import { formatMediaDuration } from "../lib/message-presentation";

type Asset = { url?: string; dataUrl?: string; durationMs?: number };

export function PreviewMedia({
  chatId,
  messageId,
  kind,
  video,
}: {
  chatId: string;
  messageId: string;
  kind: string;
  video: boolean;
}) {
  const { t } = useAppTranslation();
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
            },
            60000,
          )
          .then((data) => {
            if (!active) return;
            if (attempt && !(video ? data.url : data.dataUrl)) throw Error();
            set(data);
          })
          .catch(() => {
            if (active) fail(true);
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
  }, [chatId, messageId, kind, video, attempt]);
  const label = video ? t("วิดีโอ") : t("รูปภาพที่ส่ง");
  const action = failed ? t("ลองอีกครั้ง") : video ? t("โหลดวิดีโอ") : t("โหลดรูปภาพ");
  const error = () => {
    fail(true);
    set({});
  };
  return (
    <figure ref={frame} className={"peek-media" + (large ? " expanded" : "")}>
      {video && asset.url ? (
        <video src={asset.url} controls playsInline preload="metadata" aria-label={label} onError={error} />
      ) : !video && asset.dataUrl ? (
        <button
          aria-label={large ? t("ย่อรูปภาพ") : t("ขยายรูปภาพ")}
          aria-expanded={large}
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
      {failed && (
        <figcaption role="status">{video ? t("โหลดวิดีโอไม่สำเร็จ") : t("โหลดรูปภาพหลักไม่สำเร็จ")}</figcaption>
      )}
    </figure>
  );
}
