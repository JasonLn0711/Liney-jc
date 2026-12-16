// bun scripts/jc-storage-bench.ts [path-to-built-Phase-2-tree]
import { mkdtempSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const source = resolve(process.argv[2] || ".");
const { LineyDatabase } = await import(join(source, "engine/database.ts"));
const { LineyMediaCache } = await import(join(source, "engine/media-cache.ts"));
const encrypted = existsSync(join(source, "engine/protected-profile.ts"));
const opener = encrypted ? (await import(join(source,"engine/protected-profile.ts"))).openProfile : undefined;
const image = new Blob([randomBytes(512 * 1024)], { type:"image/jpeg" });
function timed<T>(operation:()=>T) {
  const start = performance.now();
  const result = operation();
  return { result, ms:+(performance.now()-start).toFixed(3) };
}
async function measure(operation:()=>Promise<void>) {
  const samples:number[] = [];
  for (let i=0; i<33; i++) {
    const start = performance.now();
    await operation();
    if (i>=3) samples.push(performance.now()-start);
  }
  samples.sort((a,b)=>a-b);
  return {medianMs:+((samples[14]+samples[15])/2).toFixed(3),p95Ms:+samples[28].toFixed(3)};
}
for (let run=1; run<=3; run++) {
  const dir=mkdtempSync(join(tmpdir(),"jc-bench-"));
  const path=join(dir,"liney.sqlite");
  const wallet={available:true,get:()=>secret,set:()=>false};
  const secret=randomBytes(32).toString("base64");
  const open=()=>opener ? opener(dir,"liney-jc-bench",wallet) : {database:new LineyDatabase(path)};
  const record=(i:number)=>({id:"msg-"+i,chatId:"c",kind:"dm",text:"文字訊息 "+i+(i%20===0?" 搜尋":""),
    createdTime:1700000000000+i,isMine:false,status:"sent"});
  try {
    const original=new LineyDatabase(path);
    original.upsertMessages("default",Array.from({length:2000},(_,i)=>record(i)));
    original.close();
    const originalSize=statSync(path).size;
    const upgrade=timed(open);
    upgrade.result.database.close();
    const restart=timed(open);
    const { database,media }=restart.result;
    const cache=new LineyMediaCache(join(dir,"media"),undefined,undefined,media);
    assert(await cache.put("preview",image));
    const read=await measure(async()=>{assert.equal(database.listMessages("default","c",100).length,100);});
    const search=await measure(async()=>{assert.equal(database.searchMessages("default","c","搜尋").length,100);});
    let next=2000;
    const insert=await measure(async()=>{database.upsertMessage("default",record(next++));});
    const preview=await measure(async()=>{assert.equal((await cache.get("preview"))?.size,image.size);});
    database.close();
    console.log("JC_STORAGE="+JSON.stringify({run,encrypted,originalSize,upgradeMs:upgrade.ms,
      restartMs:restart.ms,read,search,insert,preview}));
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
