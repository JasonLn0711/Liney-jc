import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { Chat } from "../data/mock";
import { RemoteImage } from "./RemoteImage";

export function Avatar({ chat, size = "normal" }: { chat: Chat; size?: "normal" | "large" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [chat.avatarUrl]);
  return (
    <span className={`avatar ${size === "large" ? "avatar-large" : ""}`} style={{ "--avatar-color": chat.accent } as React.CSSProperties}>
      {chat.avatarUrl && !failed ? (
        <RemoteImage
          src={chat.avatarUrl}
          alt={chat.name}
          loading="lazy"
          fallback={chat.avatar}
          onStatus={(status) => { if (status === "failed") setFailed(true); }}
        />
      ) : chat.avatar}
      {chat.kind === "openchat" ? <span className="openchat-mark"><Sparkles size={11} strokeWidth={2.5} /></span> : null}
    </span>
  );
}
