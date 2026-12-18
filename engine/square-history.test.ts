import { describe, expect, test } from "bun:test";
import {
  SquareReads,
  olderSquareHistory,
  squareEventEnvelope,
  squareEventToken,
  withSquareEventToken,
} from "./square-history";

const event = (overrides: Record<string, unknown> = {}) => ({
  type: "RECEIVE_MESSAGE",
  createdTime: 1_700_000_000_000,
  syncToken: "tok-1",
  payload: {
    receiveMessage: {
      senderDisplayName: "Somchai",
      squareMessage: { message: { id: "101", text: "hello", createdTime: 1_700_000_000_000 } },
    },
  },
  ...overrides,
});

describe("square history events", () => {
  test("extracts the message envelope and its sync token", () => {
    const envelope = squareEventEnvelope(event());
    expect(envelope?.message.id).toBe("101");
    expect(envelope?.senderName).toBe("Somchai");
    expect(envelope?.isMine).toBe(false);
    expect(envelope?.eventToken).toBe("tok-1");
  });

  test("marks SEND_MESSAGE events as own messages", () => {
    const envelope = squareEventEnvelope({
      type: "SEND_MESSAGE",
      syncToken: "tok-2",
      payload: { sendMessage: { squareMessage: { message: { id: "102" } } } },
    });
    expect(envelope?.isMine).toBe(true);
  });

  test("ignores events without a message payload", () => {
    expect(squareEventEnvelope({ type: "NOTIFIED_JOIN_SQUARE_CHAT", payload: {} })).toBeNull();
    expect(squareEventEnvelope(null)).toBeNull();
  });

  test("round-trips the event token through the stored raw payload", () => {
    const raw = withSquareEventToken({ id: "1" }, "tok-abc");
    expect(squareEventToken(raw)).toBe("tok-abc");
    expect(squareEventToken({ id: "1" })).toBeUndefined();
    expect(squareEventToken(null)).toBeUndefined();
  });

  test("keeps only messages older than the pivot and sorts them ascending", () => {
    const pivot = { id: "300", createdTime: 1_700_000_300_000 };
    const page = olderSquareHistory([
      { id: "299", createdTime: 1_700_000_299_000 },
      { id: "301", createdTime: 1_700_000_301_000 },
      { id: "280", createdTime: 1_700_000_280_000 },
      { id: "299", createdTime: 1_700_000_299_000 },
      { id: "300", createdTime: 1_700_000_300_000 },
    ], pivot);
    expect(page.map((item) => item.id)).toEqual(["280", "299"]);
  });

  test("orders equal timestamps by id so paging never loops", () => {
    const pivot = { id: "b", createdTime: 5_000 };
    const page = olderSquareHistory([
      { id: "c", createdTime: 5_000 },
      { id: "a", createdTime: 5_000 },
      { id: "b", createdTime: 5_000 },
    ], pivot);
    expect(page.map((item) => item.id)).toEqual(["a"]);
  });
});


test("Square receipts exclude self, replays and other rooms and retain server totals", () => {
  const reads = new SquareReads();
  const mark = { squareChatMid: "room", sMemberMid: "peer", messageId: "9007199254740993" };
  expect(reads.observe(mark, "other")).toBe(false);
  expect(reads.observe(mark, "room")).toBe(true);
  expect(reads.observe(mark, "room")).toBe(false);
  expect(reads.observe({ ...mark, messageId: "1" }, "room")).toBe(false);
  reads.observe({ ...mark, sMemberMid: "me" }, "room");
  reads.observe({ ...mark, sMemberMid: "second", messageId: "9007199254740992" }, "room");
  expect(reads.count("room", mark.messageId, "me")).toBe(1);
  expect(reads.count("room", "9007199254740992", "me")).toBe(2);
  expect(reads.count("room", "9007199254740994", "me")).toBe(0);
  expect(reads.count("room", "1", "me", 8)).toBe(8);
  expect(reads.count("room", "1", "")).toBe(0);
  reads.clear();
  expect(reads.count("room", "1", "me")).toBe(0);
});
