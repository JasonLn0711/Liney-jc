import { ToolSession, type Arrival } from "./tool-session";
import { renderAttachment, type PreviewBindings } from "./attachment-preview";
import { limits, digest } from "../contracts/session-v1/wire.mjs";
import type { LineyDatabase } from "./database";

type Context = { account: string; database: LineyDatabase; canWatch: boolean } | null;
type Task = {
  generation: string;
  account: string;
  chatId: string;
  kind: "group" | "dm";
  name: string;
  purpose: "watch" | "image";
  controller: AbortController;
  expiry?: number;
  source?: () => string;
  image?: Buffer;
  timer?: ReturnType<typeof setTimeout>;
  session?: ToolSession;
};
function deny(): never {
  throw Error("Session unavailable");
}

export class SessionController {
  private task?: Task;
  constructor(
    private context: () => Context,
    private bindings: PreviewBindings,
    private notify: (state: Record<string, unknown>) => void,
    private render = renderAttachment,
  ) {}
  get active() {
    return Boolean(this.task);
  }
  get watching() {
    return this.task?.purpose === "watch";
  }
  private valid(t: Task, ids: string[]) {
    if (this.task !== t || t.controller.signal.aborted) return false;
    const ctx = this.context();
    if (!ctx || ctx.account !== t.account || ctx.database.sessionRoom(t.account, t.chatId)?.kind !== t.kind)
      return false;
    if (t.purpose === "watch")
      return ctx.canWatch && (!ids.length || ctx.database.sessionVisible(t.account, t.chatId, t.kind, ids));
    if (!t.source) return false;
    return Boolean(t.source());
  }
  private clear(t: Task) {
    clearTimeout(t.timer);
    t.controller.abort();
    t.image?.fill(0);
    t.image = undefined;
    if (this.task === t) this.task = undefined;
  }
  stop(reason = "STOPPED", generation?: string) {
    const t = this.task;
    if (!t || (generation !== undefined && t.generation !== generation)) return;
    if (t.session) return t.session.stop(reason);
    this.clear(t);
    this.notify({ generation: t.generation, phase: "closed", reason });
  }
  gap() {
    this.task?.session?.gap();
  }
  revokeRoom(chatId: string) {
    if (this.task?.chatId === chatId) this.stop("REVOKED");
  }
  invalidate(chatId: string, id: string) {
    const t = this.task;
    if (!t || t.chatId !== chatId) return;
    if (t.purpose === "image") this.stop("REVOKED");
    else t.session?.invalidateMessage(chatId, id);
  }
  arrival(arrival: Arrival) {
    try {
      this.task?.session?.arrive(arrival);
    } catch {
      this.gap();
    }
  }
  async handle(args: any) {
    const { generation, action } = args;
    if (!generation || typeof generation !== "string") deny();
    if (action === "stop") {
      this.stop("STOPPED", generation);
      return true;
    }
    if (action === "prepare") {
      const { chatId, purpose, messageId, ticket } = args;
      const ctx = this.context();
      if (this.task || !ctx || !chatId || typeof chatId !== "string" || !["image", "watch"].includes(purpose))
        deny();
      const room = ctx.database.sessionRoom(ctx.account, chatId);
      if (!room || (!ctx.canWatch && purpose === "watch")) deny();
      const t: Task = {
        generation,
        purpose,
        chatId,
        account: ctx.account,
        kind: room.kind,
        name: room.name,
        controller: new AbortController(),
      };
      this.task = t;
      try {
        if (purpose === "image") {
          t.source = () => this.bindings.resolve(t.account, chatId, messageId, ticket);
          const image = await this.render(t.source(), t.controller.signal);
          if (this.task !== t) {
            image.fill(0);
            deny();
          }
          t.image = image;
          if (!this.valid(t, [])) deny();
          t.expiry = performance.now() + limits.snapshot;
        }
        t.timer = setTimeout(() => this.stop("ENDED", generation), limits.snapshot);
        t.timer.unref?.();
        return {
          name: t.name,
          kind: t.kind,
          purpose,
          generation,
          phase: "prepared",
          ...(t.image
            ? {
                image: {
                  data: t.image.toString("base64"),
                  sha256: digest(t.image),
                  size: t.image.length,
                  width: t.image.readUInt32BE(16),
                  height: t.image.readUInt32BE(20),
                },
              }
            : {}),
        };
      } catch {
        this.stop("UNAVAILABLE", generation);
        deny();
      }
    }
    const t = this.task;
    if (!t || t.generation !== generation) deny();
    if (action === "arm") {
      if (t.session || !this.valid(t, []) || (t.purpose === "image" && !t.image)) deny();
      clearTimeout(t.timer);
      t.session = new ToolSession({
        generation,
        account: t.account,
        chatId: t.chatId,
        kind: t.kind,
        purpose: t.purpose,
        image: t.image,
        imageExpires: t.expiry,
        valid: (ids) => this.valid(t, ids),
        notify: (status) => {
          if (status.phase === "closed") this.clear(t);
          this.notify(status);
        },
      });
      t.image = undefined;
      return t.session.status();
    }
    const session = t.session;
    if (!session) deny();
    if (action === "verify") return session.verify(args.code);
    if (action === "approve") return session.approve();
    if (action === "dispatch") return session.dispatch(args.request);
    deny();
  }
}
