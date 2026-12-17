import { useEffect, useRef, useState } from "react";
import { Bell, Link2, ShieldCheck, Square } from "lucide-react";
import { lineyEngine } from "../lib/engine";
import { useAppTranslation } from "../lib/i18n";

import { labels, sessionText } from "./session-text";
import { resultKeys, type SessionState } from "./use-tool-session";

export function SessionLauncher({ running, begin }: { running: boolean; begin: () => void }) {
  const { language } = useAppTranslation();
  return (
    <div className="session-launch">
      <small>{sessionText(language, running ? "busy" : "inactive")}</small>
      <button type="button" className="peek-action" onClick={() => void begin()} disabled={running}>
        <Bell size={16} />
        {sessionText(language, "start")}
      </button>
    </div>
  );
}

export function SessionPanel({
  state: s,
  stop,
  dismiss,
}: {
  state: SessionState;
  stop: () => void;
  dismiss: () => void;
}) {
  const { language } = useAppTranslation();
  const text = (key: keyof typeof labels) => sessionText(language, key);
  const [code, type] = useState("");
  const [error, fail] = useState(false);
  const [large, zoom] = useState(false);
  const [seen, view] = useState(false);
  const [tick, setTick] = useState(() => performance.now());
  const [pending, wait] = useState(false);
  const busy = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closed = s.phase === "closed";
  const watching = ["watching", "detached"].includes(s.phase);
  const pairing = s.phase === "pairing";
  const armed = pairing || s.phase === "armed";
  const left = Math.max(0, Math.ceil(((s.until ?? 0) - Math.max(tick, s.since ?? 0)) / 1000));
  const minutes = Math.floor(left / 60);
  const clock = minutes + ":" + String(left % 60).padStart(2, "0");
  const label = closed
    ? (resultKeys[s.reason ?? ""] ?? "stopped")
    : s.phase === "prepared"
      ? s.purpose
      : (s.phase as keyof typeof labels);
  useEffect(() => {
    if (closed) return;
    const timer = setInterval(() => setTick(performance.now()), 500);
    return () => clearInterval(timer);
  }, [closed]);
  useEffect(() => {
    if (pairing) input.current?.focus();
    else if (["preparing", "prepared", "armed", "closed", "ready"].includes(s.phase)) cancel.current?.focus();
  }, [pairing, s.phase]);
  async function submit() {
    if (busy.current || !s.generation) return;
    busy.current = true;
    wait(true);
    fail(false);
    try {
      const args = { viewId: s.viewId, generation: s.generation };
      if (pairing) {
        type("");
        const correct = await lineyEngine.request<boolean>("session.confirm", { ...args, code, language });
        if (!correct) {
          fail(true);
          input.current?.focus();
        }
      } else await lineyEngine.request("session.arm", args);
    } catch {
      stop();
    } finally {
      busy.current = false;
      wait(false);
    }
  }
  return (
    <section className="session-panel" aria-label={text(s.purpose === "watch" ? "start" : "once")}>
      <div className="session-controls">
        <strong>
          {!closed && <bdi>{s.name}</bdi>}
          {s.until && !closed && s.phase !== "stopping" && (
            <span>
              {text("left")} {clock}
            </span>
          )}
          {watching && (
            <span>
              {text("delivered")} {s.delivered ?? 0}
              {language === "zh-TW" ? " 筆" : ""}
            </span>
          )}
        </strong>
        <button
          ref={cancel}
          className="session-stop"
          disabled={s.phase === "stopping"}
          onClick={closed ? dismiss : stop}
        >
          {watching && <Square size={14} />}
          {text(closed ? "dismiss" : watching ? "stop" : "cancel")}
        </button>
      </div>
      <div className="session-body">
        <p role="status">
          {text(label)}
          {!closed && left > 0 && left <= 10 ? " · " + text("final") : ""}
        </p>
        {s.image && (
          <>
            <button
              className={"session-image" + (large ? " expanded" : "")}
              aria-label={text("zoom")}
              aria-expanded={large}
              onClick={() => zoom(!large)}
            >
              <img
                src={"data:image/png;base64," + s.image.data}
                alt={text("once")}
                onLoad={() => view(true)}
                onError={stop}
              />
            </button>
            <p>
              PNG · {s.image.width} × {s.image.height} · {s.image.size.toLocaleString(language)} B
            </p>
          </>
        )}
        {s.phase === "prepared" && (
          <button
            className="peek-action"
            disabled={pending || (s.purpose === "image" && !seen)}
            onClick={() => void submit()}
          >
            <Link2 size={16} />
            {text("arm")}
          </button>
        )}
        {armed && (
          <>
            <code dir="ltr">
              {s.purpose === "image"
                ? "liney-jc attachments receive --stdout | local-image-consumer"
                : "liney-jc events watch --jsonl"}
            </code>
            {s.purpose === "image" && <p>{text("consumer")}</p>}
          </>
        )}
        {pairing && (
          <div className="session-pair">
            <label>
              {text("code")}
              <input
                ref={input}
                inputMode="numeric"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(e) => {
                  if (/^\d{0,6}$/.test(e.target.value)) type(e.target.value);
                }}
              />
            </label>
            <button
              disabled={pending || code.length !== 6}
              className="peek-action"
              onClick={() => void submit()}
            >
              <ShieldCheck size={16} />
              {text("verify")}
            </button>
            {error && <p role="alert">{text("wrong")}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
