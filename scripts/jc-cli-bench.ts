// Synthetic cache only. Pass the two installed Preview directories.
import {LineyDatabase} from "../engine/database";
import {serveAutomation} from "../electron/automation.mjs";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import assert from "node:assert/strict";
const run = promisify(execFile);
const dirs = process.argv.slice(2);
assert.equal(dirs.length,2);
const dir=mkdtempSync(join(tmpdir(),"jc-latency-"));
const db=new LineyDatabase(join(dir,"db"),Buffer.alloc(32,42));
const server=serveAutomation(dir,(r:unknown)=>db.automate("sample",r));
try {
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const tokens:string[]=[];
  for(let i=0;i<20;i++){
    const chatId="fixture"+i;
    db.upsertChat("sample",{id:chatId,name:chatId,kind:"dm",unread:1});
    db.upsertMessages("sample",Array.from({length:500},(_,j)=>({
      id:String(i*500+j+1), chatId, kind:"dm", isMine:false,createdTime:1700000000000+j,text:"fixture"
    })));
    tokens.push((db.review("sample",chatId,"access.set",{scope:"read"}) as {token:string}).token);
  }
  const token=tokens.join(",");
  const clients=await Promise.all(dirs.map(async folder=>{
    const base=resolve(folder,"resources/automation");
    const {Liney}=await import(join(base,"sdk.mjs"));
    const sdk=Liney.connect({dir,token});
    const version=JSON.parse(await Bun.file(join(base,"package.json")).text()).jc || folder.split("/").pop();
    const launcher=join(base,"liney");
    return {version,launcher:existsSync(launcher)?async()=>JSON.parse((await run(launcher,
      ["messages","list","--chat","fixture0","--limit","30"],
      {env:{PATH:process.env.PATH,LINEY_DIR:dir,LINEY_TOKEN:token}})).stdout):undefined, sdk:()=>sdk.messages.list({chatId:"fixture0",limit:30}),
      cli:async()=>JSON.parse((await run("node",[join(base,"liney.mjs"),"messages","list","--chat","fixture0","--limit","30"],
        {env:{PATH:process.env.PATH,LINEY_DIR:dir,LINEY_TOKEN:token}})).stdout)};
  }));
  for (const client of clients){
    const parallel=await Promise.all(Array.from({length:8},()=>client.sdk()));
    assert(parallel.every(rows=>rows.length===30));
  }
  for(const key of ["sdk","cli","launcher"] as const){
    if(!clients.every(client=>client[key]))continue;
    const times:number[][]=[[],[]];
    for(let i=-5;i<100;i++){
      for(const n of i%2 ? [1,0]:[0,1]){
        const start=performance.now();
        const result=await clients[n][key]!();
        assert.equal(result.length,30);
        if(i>=0) times[n].push(performance.now()-start);
      }
    }
    times.forEach((a,n)=>{
      a.sort((x,y)=>x-y);
      console.log(JSON.stringify({version:clients[n].version,key,n:a.length,medianMs:(a[49]+a[50])/2,p95Ms:a[94]}));
    });
  }
} finally {
  server.close();
  db.close();
  rmSync(dir,{recursive:true,force:true});
}
