// Wire types are intentionally narrower than the desktop snapshot.
export const types = {
  Chat: {id:"id",name:"string",kind:"kind",unread:"count",latest:"number"},
  Message: {id:"id",text:"string",isMine:"boolean",createdTime:"number","senderName?":"string","contentType?":"number"},
  Match: {chatId:"id", id:"id",text:"string",isMine:"boolean",createdTime:"number","senderName?":"string"},
  Draft: {chatId:"id",id:"id",revision:"revision",text:"text",replyTo:"nullableId"},
  Discard: {discarded:"true"},
};
export const methods = {
  "chats.list":      [[],["unreadOnly"],"Chat[]","read","Latest first. Ties follow grant order. Unread is a room count."],
  "messages.list":   [["chatId"],["limit"],"Message[]","read","Last 1–100 cached rows (default 50), then exclude recalled or unsent rows. Oldest first."],
  "messages.history": [["chatId"],["before","limit"],"Message[]","read","Named agent only. Up to 100 visible cached messages, oldest first. Use the first ID as before until empty."],
  "messages.search": [["query"],["chatId"],"Match[]","read","Literal cache search. Latest 100 across rooms. Ties follow grant order, then descending message ID."],
  "drafts.list":     [["chatId"],[],"Draft[]","owner","Own drafts in creation order."],
  "drafts.show":     [["chatId","id"],[],"Draft","owner","One visible draft."],
  "drafts.create":   [["chatId","text"],["replyTo"],"Draft","create","Up to 20 drafts per room. Optional target must be in the last 100 visible cache candidates."],
  "drafts.update":   [["chatId","id","revision","text"],[],"Draft","edit","Replace own text at the expected revision. Reply target stays fixed."],
  "drafts.discard":  [["chatId","id","revision"],[],"Discard","edit","Remove one owned draft at the expected revision."],
};
export const fields = {
  chatId:{type:"string",minLength:1}, id:{type:"string",minLength:1}, replyTo:{type:"string",minLength:1},
  before:{type:"string",minLength:1}, query:{type:"string",minLength:1}, unreadOnly:{type:"boolean"},
  limit:{type:"integer",minimum:1,maximum:100}, revision:{type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER},
  text:{type:"string",minLength:1,description:"After trimming, 1–5000 UTF-16 units. No NUL."}
};
