import { expect, test } from "bun:test";
import { changeReaction } from "../../src/lib/message-presentation";
import { reactionSummaries, squareReactionSummaries, talkReactionEvent } from "./reactions";

test("incoming Talk reactions preserve my selection and a full snapshot replaces all counts", () => {
  const actor = (fromUserMid: string, predefinedReactionType: string) => ({fromUserMid, reactionType:{predefinedReactionType}});
  const snapshot = reactionSummaries([actor("me","LOVE"), actor("you","LOVE"), actor("third","FUN")], "me");
  expect(snapshot).toEqual([{type:3,count:2,mine:true},{type:4,count:1}]);
  const incoming = changeReaction(snapshot, 4, false);
  expect(incoming).toEqual([{type:3,count:2,mine:true},{type:4,count:2}]);
  const changed = changeReaction(incoming, 4, true);
  expect(changed).toEqual([{type:3,count:1},{type:4,count:3,mine:true}]);
  expect(changeReaction(changed, 4, true)).toEqual(changed);
  expect(changeReaction(changed, 1, true)).toEqual([{type:3,count:1},{type:4,count:2}]);
  expect(changeReaction(changed, 1, false)).toEqual(changed);
  expect(reactionSummaries([], "me")).toEqual([]);
  expect(reactionSummaries(undefined, "me")).toBeUndefined();
});

test("reaction notifications locate the exact message without rounding long IDs", () => {
  const room = "c"+"1".repeat(32), messageId = "631457091218833634";
  expect(talkReactionEvent({param1:room,param2:messageId,param3:'{"reactionType":{"predefinedReactionType":"NICE"}}'}, "me"))
    .toMatchObject({room,messageId,type:2});
  expect(talkReactionEvent({param1:messageId,param2:room,param3:"3"}, "me")).toMatchObject({room,messageId,type:3});
  expect(talkReactionEvent({message:{id:messageId,reactions:[{type:"LOVE"},{type:"FUN"}]}}, "me").snapshot)
    .toEqual([{type:3,count:1},{type:4,count:1}]);
  expect(talkReactionEvent({param1:room,param2:messageId,param3:"{"}, "me")).toMatchObject({messageId,type:0});
});

test("OpenChat status keeps only my own reaction selected and accepts an explicit clear", () => {
  expect(squareReactionSummaries({countByReactionType:{2:3, LOVE:4, 4:0},myReaction:{type:"NICE"}}))
    .toEqual([{type:2,count:3,mine:true},{type:3,count:4}]);
  expect(squareReactionSummaries({countByReactionType:{}})).toEqual([]);
  expect(squareReactionSummaries({ totalCount: 0 })).toEqual([]);
  expect(squareReactionSummaries({ totalCount: 2 })).toBeUndefined();
  expect(squareReactionSummaries(undefined)).toBeUndefined();
});
