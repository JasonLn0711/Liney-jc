import {expect, test} from "bun:test";
import {chatHistory, copyText, type HistoryPage} from "../src/lib/chat-history";

const chat = {id:"room", kind:"group", name:"Study"};
const time = new Date(2026,11,15,23,5).getTime();
const entry = (id:string) => ({id, chatId:chat.id, isMine:false, senderName:"Lin", createdTime:time, text:id});
const collect = (pages:HistoryPage[]) => chatHistory(chat,"en",async()=>pages.shift()!,new AbortController().signal,()=>{});

test("transcript preserves original text, skips duplicate rows and excludes private or retracted content", async()=>{
  const pages = [
    {messages:[{...entry("5"),text:"private",unsent:true}, {...entry("4"),text:"secret",e2eeKeyMissing:true}],hasMore:true},
    {messages:[entry("4"),{...entry("3"),isMine:true,contentType:14,filename:"notes.pdf",text:"FILE"},
      {...entry("2"),text:"早安🙂\nข้อความ"}, {...entry("1"),text:"first"}],hasMore:false}
  ];
  const result = await collect(pages);
  const text = new TextDecoder().decode(result.data);
  expect(result.count).toBe(5);
  expect(text).toContain("[2026-12-15 23:05] Lin: first");
  expect(text).toContain("早安🙂\nข้อความ");
  expect(text).toContain("You: [File] notes.pdf");
  expect(text).toContain("[Message unsent]");
  expect(text).not.toMatch(/secret|private/);
  expect(text.indexOf("first")).toBeLessThan(text.indexOf("notes.pdf"));
});

test("history cursor advances through 1,000 messages including ties", async()=>{
  const items = Array.from({length:1000},(_,i)=>entry(String(i).padStart(4,"0")));
  const result = await chatHistory(chat,"en",async cursor=>{
    const end = cursor ? Number(cursor.beforeMessageId) : items.length;
    return {messages:items.slice(Math.max(0,end-100),end),hasMore:end>100};
  },new AbortController().signal,()=>{});
  expect(result.count).toBe(items.length);
});

test("foreign, stalled or cancelled history never yields a partial file", async()=>{
  await expect(collect([{messages:[{...entry("1"),chatId:"other"}],hasMore:false}])).rejects.toThrow("Invalid");
  await expect(collect(Array(2).fill({messages:[entry("2")],hasMore:true}))).rejects.toThrow("stalled");
  const action=new AbortController();
  await expect(chatHistory(chat,"en",async()=>{
    action.abort();
    return {messages:[entry("1")],hasMore:false};
  },action.signal,()=>{})).rejects.toThrow();
});

test("clipboard keeps plain text verbatim and attributes transcript rows without leaking stored originals", () => {
  const row = {id:"m",author:"them" as const, time:"23:05", createdTime:time, text:"複製🙂\n  second line "};
  expect(copyText([row],"en","Peer","Me",false)).toBe(row.text);
  const rows = [row,{...row,author:"me" as const,text:"Yes"},{...row,senderName:"Lee",contentType:14,text:"FILE",filename:"notes.pdf"},
    {...row,unsent:true,text:"private"},{...row,e2eeDecodeError:true,text:"encrypted"}];
  const text = copyText(rows,"en","Peer","Jason",true);
  expect(text).toContain("[2026-12-15 23:05] Peer: 複製🙂\n  second line \n[2026-12-15 23:05] Jason: Yes");
  expect(text).toContain("Lee: [File] notes.pdf");
  expect(text).toContain("[Message unsent]");
  expect(text).not.toMatch(/private|encrypted/);
});
