import { useMemo, useState, type ComponentProps } from "react";
import { TriangleAlert } from "lucide-react";
import { useAppTranslation } from "../lib/i18n";
import { chatPreviewParts } from "../lib/chat-preview";
import { lineEmojiUrl, type InlineEmoji } from "../lib/inline-emoji";

function EmojiImage(props: ComponentProps<"img">) {
  const [failed, setFailed] = useState("");
  return failed === props.src ? (
    <span>{props.alt}</span>
  ) : (
    <img {...props} onError={() => setFailed(props.src ?? "")} />
  );
}
/** Draws the LINE emoji a chat preview is made of instead of its placeholder text. */
export function ChatPreviewEmoji({ text, emoji }: { text: string; emoji: InlineEmoji[] }) {
  return (
    <>
      {chatPreviewParts(text, emoji).map((part, index) =>
        part.type === "emoji" ? (
          <EmojiImage
            key={`e${index}`}
            className="chat-preview-emoji"
            src={lineEmojiUrl(part.emoji)}
            alt={text.slice(part.emoji.start, part.emoji.end)}
            loading="lazy"
            draggable={false}
            referrerPolicy="no-referrer"
          />
        ) : (
          <span key={`t${index}`}>{part.text}</span>
        ),
      )}
    </>
  );
}

function stickerCandidateUrls(src: string): string[] {
  try {
    const url = new URL(src);
    const match = url.pathname.match(
      /^(.*\/sticker\/[^/]+)\/(android|ios|iPhone|ANDROID)\/(sticker(?:_animation)?(?:@2x)?\.png)$/i,
    );
    if (!match) return [src];
    const base = `${url.origin}${match[1]}`;
    const preferred = match[3].includes("sticker_animation") ? "sticker_animation.png" : "sticker.png";
    const alternate = preferred === "sticker.png" ? "sticker_animation.png" : "sticker.png";
    return [
      ...new Set(
        [
          `android/${preferred}`,
          `ANDROID/${preferred}`,
          `iPhone/${preferred.replace(".png", "@2x.png")}`,
          `android/${alternate}`,
          `ANDROID/${alternate}`,
          `iPhone/${alternate.replace(".png", "@2x.png")}`,
        ].map((asset) => `${base}/${asset}`),
      ),
    ];
  } catch {
    return [src];
  }
}

function isArrangedStickerUrl(src: string): boolean {
  try {
    return /\/sticker\/651698630\//.test(new URL(src).pathname);
  } catch {
    return false;
  }
}

export function StickerImage({
  src,
  className = "message-sticker",
  fallback,
}: {
  src: string;
  className?: string;
  fallback?: React.ReactNode;
}) {
  const { t } = useAppTranslation();
  const candidates = useMemo(() => stickerCandidateUrls(src), [src]);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const imageSrc = candidates[candidateIndex] ?? src;

  if (isArrangedStickerUrl(src)) {
    return (
      <div className="sticker-unavailable" role="img" aria-label={t("สติกเกอร์จัดวางจาก LINE")}>
        <TriangleAlert size={18} />
        <div>
          <strong>{t("สติกเกอร์จัดวางจาก LINE")}</strong>
          <span>{t("LINE ไม่ได้ส่งภาพที่ประกอบจริงมาให้ไคลเอนต์นี้")}</span>
        </div>
      </div>
    );
  }

  if (failed) return fallback ?? <div className="bubble">{t("สติกเกอร์")}</div>;
  return (
    <img
      className={className}
      src={imageSrc}
      alt={t("สติกเกอร์")}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (candidateIndex + 1 < candidates.length) {
          setCandidateIndex((current) => current + 1);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}
