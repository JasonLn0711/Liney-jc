import { useEffect, useRef, useState } from "react";
import { lineyEngine } from "../lib/engine";
import type { labels } from "./session-text";

type Target = { messageId: string; ticket: string };
export type SessionState = {
  viewId: string;
  generation?: string;
  purpose: "watch" | "image";
  name?: string;
  phase: string;
  reason?: string;
  delivered?: number;
  since?: number;
  until?: number;
  image?: { data: string; width: number; height: number; size: number };
};
export const resultKeys: Record<string, keyof typeof labels> = {
  BAD_CODE: "bad",
  GAP: "gap",
  ENDED: "expired",
  UNAVAILABLE: "unavailable",
  WRITTEN: "written",
  OUTCOME_UNKNOWN: "unknown",
  CLEANUP: "cleanup",
};

export function useToolSession(chatId: string) {
  const [state, set] = useState<SessionState>();
  const active = useRef("");
  const origin = useRef<HTMLElement | null>(null);
  const stop = () => {
    const viewId = active.current;
    if (!viewId) return;
    set((s) => s && { ...s, image: undefined, phase: "stopping" });
    void lineyEngine.request("session.stop", { viewId }).catch(() => {
      if (active.current !== viewId) return;
      active.current = "";
      set((s) => s && { ...s, image: undefined, phase: "closed", reason: "CLEANUP" });
    });
  };
  useEffect(() => {
    const off = lineyEngine.on((event) => {
      if (["event.history.lock", "engine.closed", "auth.logged_out"].includes(event.type ?? "")) {
        active.current = "";
        set(undefined);
        return;
      }
      if (event.type !== "event.session" || !active.current || event.viewId !== active.current) return;
      const phase = String(event.phase);
      const since = performance.now();
      if (phase === "closed") active.current = "";
      set((s) =>
        s && s.viewId === event.viewId
          ? {
              ...s,
              phase,
              reason: String(event.reason),
              since,
              until: since + Number(event.remainingMs),
              delivered: Number(event.delivered),
              image: ["stopping", "closed"].includes(phase) ? undefined : s.image,
            }
          : s,
      );
    });
    return () => {
      off();
      const viewId = active.current;
      active.current = "";
      if (viewId) void lineyEngine.request("session.stop", { viewId }).catch(() => {});
    };
  }, [chatId]);
  async function begin(target?: Target) {
    if (active.current) return;
    origin.current = document.activeElement as HTMLElement;
    const viewId = crypto.randomUUID();
    active.current = viewId;
    const purpose = target ? "image" : "watch";
    set({ viewId, purpose, phase: "preparing" });
    try {
      const result = await lineyEngine.request<SessionState & { remainingMs: number }>("session.prepare", {
        chatId,
        purpose,
        viewId,
        ...target,
      });
      const since = performance.now();
      if (active.current === viewId)
        set((prev) =>
          prev?.phase === "preparing"
            ? { ...result, viewId, since, until: since + result.remainingMs }
            : prev,
        );
    } catch {
      if (active.current !== viewId) return;
      active.current = "";
      set({ viewId, purpose, phase: "closed", reason: "UNAVAILABLE" });
    }
  }
  const dismiss = () => {
    set(undefined);
    origin.current?.focus();
  };
  const running = !!state && state.phase !== "closed";
  return { stop, running, begin, dismiss, state };
}
