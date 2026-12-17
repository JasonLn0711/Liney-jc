export type Room = { chatId: string };
export type Chat = { id: string; name: string; kind: "dm" | "group" | "openchat"; unread: number; latest: number };
export type Message = {
  id: string;
  text: string;
  isMine: boolean;
  createdTime: number;
  senderName?: string;
  contentType?: number;
};
export type Draft = Room & { id: string; revision: number; text: string; replyTo: string | null };
type Ref = Room & { id: string; revision: number };
export declare class Liney {
  static connect(options?: { dir?: string; token?: string }): {
    chats: { list(p?: { unreadOnly?: boolean }): Promise<Chat[]> };
    messages: {
      list(p: Room & { limit?: number }): Promise<Message[]>;
      search(p: { query: string; chatId?: string }): Promise<(Message & Room)[]>;
    };
    drafts: {
      list(p: Room): Promise<Draft[]>;
      show(p: Room & { id: string }): Promise<Draft>;
      create(p: Room & { text: string; replyTo?: string }): Promise<Draft>;
      update(p: Ref & { text: string }): Promise<Draft>;
      discard(p: Ref): Promise<{ discarded: true }>;
    };
  };
}
export declare class LineyError extends Error {
  readonly code: "LOCAL_SETUP" | "NOT_CONNECTED" | "INVALID_INPUT" | "UNAVAILABLE" | "OUTCOME_UNKNOWN";
  constructor(code: LineyError["code"]);
}
export declare function inspectProfile(dir?: string): "ok" | "missing" | "unsafe";
