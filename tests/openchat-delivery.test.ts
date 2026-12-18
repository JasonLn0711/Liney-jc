import { expect, test } from "bun:test";
import { LineyDatabase } from "../engine/database";
import { SquareReads } from "../engine/square-history";
import { excludeSettledSends, settleSend } from "../src/stores/timeline-store";

const pending = { id:"local", text:"same", author:"me", status:"sending", time:"10:00" } as const;
const server = { ...pending, id:"101", status:"sent", readCount:3 } as const;

test("history before ACK, replayed echo and stale cache leave one bubble per send", () => {
  const repeat = { ...pending, id:"second" };
  const sent = settleSend([pending, server, repeat], pending.id, server.id);
  expect(sent.map(item => item.id)).toEqual(["101", "second"]);
  expect(sent[0].readCount).toBe(3);
  expect(settleSend(sent, pending.id, server.id)).toBe(sent);
  expect(excludeSettledSends([pending, repeat], sent)).toEqual([repeat]);
  const early = settleSend([pending], "local", "101");
  expect(early[0]).toMatchObject({id:"101", status:"sent"});
  expect(excludeSettledSends([pending, server], early)).toEqual([server]);
});

test("Square ACK keeps the stored echo, aggregate receipts and intentional repeats", () => {
  const db = new LineyDatabase(":memory:");
  const row = { chatId:"room", kind:"openchat", text:"same", isMine:true, createdTime:1, contentType:0 } as const;
  try {
    db.saveOutbox("a", { ...row, localId:"local", createdAt:1, updatedAt:1, attempts:1, fingerprint:"test", status:"sending" });
    db.upsertMessage("a", { ...row, id:"local", status:"sending" });
    db.upsertMessage("a", { ...row, id:"101", senderId:"me", raw:{readCount:1}, createdTime:2 });
    db.upsertMessage("a", { ...row, id:"102", senderId:"me", createdTime:3 });
    db.reconcileMessage("a", "local", { ...row, id:"101", status:"sent" }, "101");
    expect(db.getOutbox("a", "local")).toBeNull();
    expect(db.listMessages("a", "room", 10).map(m=>m.id)).toEqual(["101","102"]);
    const reads = new SquareReads();
    for (const sMemberMid of ["me","a1","a2","a1"]) reads.observe({squareChatMid:"room",sMemberMid,messageId:"101"},"room");
    expect(db.updateSquareReads("a", "room", reads)).toEqual([{id:"101",readCount:2}]);
    expect(db.updateSquareReads("a", "room", reads)).toEqual([]);
    db.upsertMessage("a", { ...row, id:"101", senderId:"me", raw:{readCount:0} });
    expect(db.getMessage("a","room","101")?.raw).toEqual({readCount:2});
  } finally { db.close(); }
});
