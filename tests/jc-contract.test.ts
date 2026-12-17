import {expect,test} from "bun:test";
import {execFileSync,spawn} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {LineyDatabase} from "../engine/database";
import {requiresDraftReconciliation} from "../engine/outbox";
import {serveAutomation} from "../electron/automation.mjs";
import {Liney} from "../automation/sdk.mjs";
import {operations,parameters,resultFor} from "../automation/contract.mjs";

const names = ["chats.list","messages.list","messages.history","messages.search","drafts.list","drafts.show","drafts.create","drafts.update","drafts.discard"];
const synthetic = "private-synthetic-marker";
const room = {chatId:"A"};
function fixture() {
  const db=new LineyDatabase(":memory:");
  for(const id of ["A","B","C"])db.upsertChat("x",{id,name:id,kind:"dm",unread:1,lastMessageTime:500});
  const grant=(chat:string,scope:string)=>(db.review("x",chat,"access.set",{scope}) as {token:string}).token;
  const a=grant("A","draft"),b=grant("B","read");
  const run=(method:string,params:object={},tokens=[a])=>db.automate("x",{version:1,tokens,method,params});
  return {db,grant,a,b,run};
}

test("generated API v1 is current, exact and rejects private or malformed input",()=>{
  execFileSync("node",["scripts/jc-contracts.mjs","--check"],{stdio:"pipe"});
  expect(operations.map(o=>o.method)).toEqual(names);
  expect(operations.filter(o=>o.writing).map(o=>o.method)).toEqual(names.slice(-3));
  for(const bad of ["message.send","access.set","chat.mark_read","drafts.outcome","jc.internal.agent","constructor"])
    expect(()=>parameters(bad,{})).toThrow();
  for(const bad of [null,[],{chatId:" "},{...room,owner:"x"},{...room,limit:0},{...room,limit:101},{...room,limit:"1"}])
    expect(()=>parameters("messages.list",bad)).toThrow();
  const full="😀".repeat(2500);
  expect(parameters("drafts.create",{...room,text:" "+full+" "}).text).toBe(full);
  for(const text of [" ",full+"a","a\0b"])expect(()=>parameters("drafts.create",{...room,text})).toThrow();
  expect(resultFor("drafts.show",{...room,id:"d",text:"a",revision:1,replyTo:null,owner:synthetic,raw:synthetic}))
    .toEqual({...room,id:"d",text:"a",revision:1,replyTo:null});
  expect(()=>resultFor("drafts.show",{id:"x"})).toThrow();
});

test("window selection, masked recall, same-time cutoff, escaped search and grants",()=>{
  const {db,a,b,grant,run}=fixture();
  try {
    for(let id=101;id<=105;id++)db.upsertMessage("x",{id:String(id),...room,kind:"dm",text:"a%_b",createdTime:id,
      isMine:false,status:id===103?"error":"sent",unsent:id===102,raw:{private:synthetic}});
    db.hideMessageForMe("x","A","dm","105");
    expect(run("messages.list",{...room,limit:3}).map(m=>m.id)).toEqual(["104"]);
    expect(db.preview("x","A",3,true).messages.map(m=>[m.id,m.text])).toEqual([["102",""],["104","a%_b"]]);
    for(const chatId of ["A","B","C"])for(let i=0;i<(chatId==="A"?100:1);i++)
      db.upsertMessage("x",{id:String(1000+i),chatId,kind:"dm",isMine:false,text:"match",createdTime:500+i});
    expect(run("messages.search",{query:"%_"}).length).toBe(2);
    const search=(tokens:string[])=>run("messages.search",{query:"match"},tokens);
    expect(search([a,a,b])).toHaveLength(100);
    expect(search([a,b])[99].chatId).toBe("A");
    expect(search([b,a])[99].chatId).toBe("B");
    expect(run("chats.list",{},[b,a,a]).map(c=>c.id)).toEqual(["B","A"]);
    expect(()=>run("drafts.create",{chatId:"B",text:"blocked"},[b])).toThrow();
    grant("B","off");
    expect(run("chats.list",{},[a,b])).toHaveLength(1);
    for(const tokens of [[b],[a,"x"],Array(65).fill(a)])expect(()=>run("chats.list",{},tokens)).toThrow();
    expect(()=>run("messages.list",{chatId:"B"},[a,b])).toThrow();
    expect(()=>db.automate("y",{version:1,method:"chats.list",params:{},tokens:[a]})).toThrow();
  }finally{db.close()}
});

test("ownership transfer, rotation and approval transaction survive competing edits",()=>{
  const {db,grant,run}=fixture();
  try{
    const draft=run("drafts.create",{...room,text:"initial"});
    const ref={...room,id:draft.id,revision:1};
    run("drafts.update",{...ref,text:"changed"});
    expect(()=>db.review("x","A","drafts.update",{...ref,text:"old"})).toThrow();
    const preview=()=>db.review("x","A","preview.get",{}) as any;
    expect(preview().drafts[0].source).toBe("tool");
    db.review("x","A","drafts.update",{...ref,revision:2,text:"mine"});
    expect(preview().drafts[0].source).toBe("desktop");
    expect(run("drafts.list",room)).toEqual([]);
    for(const method of ["drafts.update","drafts.discard"])expect(()=>run(method,{...ref,revision:3,...(method==="drafts.update"?{text:"no"}:{})})).toThrow();
    run("drafts.create",{...room,text:"prior"});
    const fresh=grant("A","draft");
    expect(preview().drafts[1].source).toBe("previous");
    expect(run("drafts.list",room,[fresh])).toEqual([]);
    expect(()=>run("drafts.list",room)).toThrow();
    expect(db.stats("x").pending).toBe(0);
    const record={...room,kind:"dm" as const,localId:draft.id,text:"mine",contentType:0,attempts:0,
      status:"queued" as const,createdAt:1,updatedAt:1,fingerprint:"digest"};
    expect(()=>db.approveDraft("x",record,2)).toThrow();
    db.approveDraft("x",record,3);
    expect(()=>db.approveDraft("x",record,3)).toThrow();
    expect(db.stats("x").pending).toBe(1);
    const pending=db.getOutbox("x",draft.id)!;
    expect(requiresDraftReconciliation({...pending,status:"sending"})).toBe(true);
    expect(requiresDraftReconciliation({...pending,status:"unknown"})).toBe(true);
    expect(requiresDraftReconciliation({...record,status:"unknown"})).toBe(false);
    expect(db.review("x","A","drafts.outcome",{id:draft.id})).toEqual({state:"queued"});
    expect(db.preview("x","A").unread).toBe(1);
  }finally{db.close()}
});

async function command(dir:string,token:string,args:string[],stdin=""){
  const proc=spawn("node",["automation/liney.mjs",...args],{env:{PATH:process.env.PATH,LINEY_DIR:dir,LINEY_TOKEN:token}});
  let out="",err="";
  proc.stdout.on("data",chunk=>out+=chunk);
  proc.stderr.on("data",chunk=>err+=chunk);
  const result=new Promise<number|null>(resolve=>proc.on("close",resolve));
  proc.stdin.end(stdin);
  const code=await result;
  expect(err).not.toContain(token);
  expect(err).not.toContain(synthetic);
  return {out,err,code};
}
const rpc=(name:string,params:object,protocolVersion="2025-11-25")=>[
  {id:1,method:"initialize",params:{protocolVersion}},{method:"notifications/initialized"},
  {id:2,method:"tools/call",params:{name:"liney_"+name.replace(".","_"),arguments:params}},
].map(m=>JSON.stringify({jsonrpc:"2.0",...m})).join("\n")+"\n";

test("nine operations produce equivalent results with SDK, CLI and MCP over private sockets",async()=>{
  const reports:unknown[][]=[];
  for(const mode of ["sdk","cli","mcp"]){
    const {db}=fixture();
    const {profile}=db.clients("x","clients.list") as any;
    const {token:a}=db.clients("x","clients.create",{profile,name:"Codex",scope:"draft",dm:false,group:false,include:["A"],exclude:[]}) as any;
    const dir=mkdtempSync(join(tmpdir(),"jc-parity-"));
    const server=serveAutomation(dir,req=>db.automate("x",req));
    try{
      await new Promise(resolve=>server.once("listening",resolve));
      db.upsertMessage("x",{...room,id:"104",kind:"dm",text:"meeting",isMine:false,createdTime:500,raw:{private:synthetic}});
      const sdk=Liney.connect({dir,token:a});
      const report:unknown[]=[];
      async function call(method:string,p:any,args:string[]){
        let result;
        if(mode==="sdk"){
          const [group,action]=method.split(".");
          result=await sdk[group][action](p);
        }else{
          const run=mode==="cli"?await command(dir,a,[...method.split("."),...args],p.text):
            await command(dir,a,["mcp"],rpc(method,p));
          expect(run.code).toBe(0);
          expect(run.err).toBe("");
          result=JSON.parse(mode==="cli"?run.out:JSON.parse(run.out.trim().split("\n").at(-1)!).result.content[0].text);
        }
        expect(JSON.stringify(result)).not.toContain(synthetic);
        report.push(result);
        return result;
      }
      const chat=["--chat","A"];
      await call("chats.list",{unreadOnly:true},["--unread"]);
      await call("messages.list",{...room,limit:1},[...chat,"--limit","1"]);
      await call("messages.history",room,chat);
      await call("messages.history",{...room,before:"104"},[...chat,"--before","104"]);
      await call("messages.search",{query:"meet"},["meet"]);
      const {id}=await call("drafts.create",{...room,text:" initial ",replyTo:"104"},[...chat,"--reply-to","104","--stdin"]);
      await call("drafts.list",room,chat);
      await call("drafts.show",{...room,id},[id,...chat]);
      const revised=await call("drafts.update",{...room,id,revision:1,text:"new"},[id,...chat,"--revision","1","--stdin"]);
      expect(revised.revision).toBe(2);
      await call("drafts.discard",{...room,id,revision:2},[id,...chat,"--revision","2"]);
      expect(db.draftRooms("x")).toEqual([]);
      expect(db.stats("x").pending).toBe(0);
      expect(db.preview("x","A").unread).toBe(1);
      reports.push(JSON.parse(JSON.stringify(report).replaceAll(id,"D")));
    }finally{server.close();db.close();rmSync(dir,{recursive:true,force:true})}
  }
  expect(reports[1]).toEqual(reports[0]);
  expect(reports[2]).toEqual(reports[0]);
});

test("post-dispatch failures are distinct from read errors and cannot leak details",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"jc-ack-"));
  let attempts=0;
  const server=serveAutomation(dir,req=>{if(req.method==="drafts.create")attempts++;throw Error(synthetic)});
  try{
    await new Promise(resolve=>server.once("listening",resolve));
    const token="a".repeat(64);
    const lost=await command(dir,token,["drafts","create","--chat","A","--stdin","--error-json"],synthetic);
    expect(lost.code).toBe(5);
    expect(lost.out).toBe("");
    expect(JSON.parse(lost.err).code).toBe("OUTCOME_UNKNOWN");
    expect(attempts).toBe(1);
    for(const version of ["2025-11-25","2025-06-18","2025-03-26","2024-11-05"]){
      const res=await command(dir,token,["mcp"],rpc("messages.list",room,version));
      const [hello,read]=res.out.trim().split("\n").map(line=>JSON.parse(line));
      expect(hello.result.protocolVersion).toBe(version);
      expect(read.result.isError).toBe(true);
      expect(res.out).not.toContain(synthetic);
      expect(read.result.content[0].text).not.toMatch(/draft|writ/i);
    }
  }finally{server.close();rmSync(dir,{recursive:true,force:true})}
});

test("an accepted draft whose acknowledgement was lost is never dispatched again on resume",async()=>{
  const {resumeRecord}=await import("../engine/outbox");
  const {db,run}=fixture();
  try{
    const draft=run("drafts.create",{...room,text:"synthetic"});
    const approved=db.approveDraft("x",{...room,localId:draft.id,kind:"dm",contentType:0,status:"queued",
      attempts:0,text:"synthetic",createdAt:1,updatedAt:1,fingerprint:"digest"},1);
    let calls=0;
    const send=async record=>{
      calls++;
      db.saveOutbox("x",{...record,status:"unknown",attempts:1});
      throw Error("accepted, response lost");
    };
    await expect(resumeRecord(approved,async()=>undefined,send)).rejects.toThrow();
    const pending=db.getOutbox("x",draft.id)!;
    for(const status of ["unknown","sending"] as const) {
      await resumeRecord({...pending,status},async()=>undefined,send);
      await resumeRecord({...pending,status},async()=>"echo",send);
    }
    expect(calls).toBe(1);
    expect(db.stats("x").pending).toBe(1);
  }finally{db.close()}
});
