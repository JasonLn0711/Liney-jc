import {test,expect} from "bun:test";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {arch,verifiedRelease,download,previewUpdates} from "../electron/preview-update.mjs";

const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const keys=[publicKey.export({type:"spki",format:"pem"})];
const bytes=Buffer.from("synthetic");
const manifest={product:"liney-jc",channel:"preview",arch,version:"1.15.0",linejs:"3.6.14",
  sequence:17,build:"1.3.25-jc.17",profile:"compatible-v1",size:bytes.length,
  sha256:createHash("sha256").update(bytes).digest("hex"),expires:Date.now()+3600000,notes:"Test"};
function signed(fields={}) {
  const payload=JSON.stringify({...manifest,...fields});
  return {payload,signature:sign(null,Buffer.from(payload),privateKey).toString("base64")};
}
test("signed feed binds build, expiry, platform, profile and digest",()=>{
  const good=signed();
  expect(verifiedRelease(good,keys,16)).toEqual(manifest);
  expect(()=>verifiedRelease(good,keys,18)).toThrow();
  expect(()=>verifiedRelease(good,[],16)).toThrow();
  expect(()=>verifiedRelease({...good,payload:good.payload+" "},keys,16)).toThrow();
  for(const change of [{arch:"other"},{channel:"stable"},{product:"liney"},{expires:1},{size:-1},
    {version:"../1"},{sha256:"abc"},{profile:"migrate"},{build:"1.3.25-jc.18"},{linejs:"latest"}])
    expect(()=>verifiedRelease(signed(change),keys,16)).toThrow();
});
test("reject oversized, short or substituted packages",async()=>{
  const root=mkdtempSync(join(tmpdir(),"jc-download-"));
  try {
    for(const input of ["synthetic!","syntheti","Synthetic"])
      await expect(download(new Response(input).body,join(root,input),manifest,()=>{})).rejects.toThrow();
  } finally {rmSync(root,{recursive:true});}
});
test("only approved builds stage or switch, preferences and version floor survive restart",async()=>{
  const root=mkdtempSync(join(tmpdir(),"jc-update-"));
  const original=globalThis.fetch;
  let calls=0, switches=0, feed=signed();
  const settings={configDir:root,resources:root,keys,version:"1.3.25-jc.16",notify:()=>{},
    switchVersion:async()=>{ switches++;return false; }};
  try {
    mkdirSync(join(root,"updater"));
    writeFileSync(join(root,"updater/jc-install-preview.py"),'import sys\nassert sys.argv[-1]=="--stage-only"\n');
    globalThis.fetch=(async(url:string)=>{
      calls++;
      return url.endsWith(".json")?Response.json(feed):new Response(bytes);
    }) as unknown as typeof fetch;
    const u=previewUpdates(settings);
    await u.command("setting",{key:"startup",value:false});
    expect((await u.command("check")).status).toBe("available");
    await u.command("unschedule");
    await u.command("install");
    expect([calls,switches]).toEqual([1,0]);
    expect((await u.command("download")).status).toBe("ready");
    expect((await u.command("schedule")).status).toBe("scheduled");
    expect(switches).toBe(0);
    const second=previewUpdates(settings);
    expect(second.state().startup).toBe(false);
    await second.resume();
    expect(second.state().status).toBe("blocked");
    expect(switches).toBe(1);
    feed=signed({sequence:16,build:"1.3.25-jc.16"});
    expect((await second.command("check")).status).toBe("invalid");
    expect(readFileSync(join(root,"updates.json"),"utf8")).not.toContain("synthetic");
  } finally {globalThis.fetch=original; rmSync(root,{recursive:true});}
});
test("cancel, missing feed and off-site redirect leave the running version alone",async()=>{
  const root=mkdtempSync(join(tmpdir(),"jc-cancel-"));
  const original=globalThis.fetch;
  let start!:()=>void;
  const started=new Promise<void>(resolve=>{start=resolve;});
  let mode="missing";
  try {
    globalThis.fetch=(async(url:string,options:RequestInit)=>{
      if(mode==="missing")return new Response(null,{status:404});
      if(mode==="redirect")return Response.redirect("https://example.invalid/download");
      if(url.endsWith(".json"))return Response.json(signed());
      start();
      return new Promise<Response>((_,reject)=>options.signal?.addEventListener("abort",()=>reject(Error("cancelled"))));
    }) as unknown as typeof fetch;
    const updates=previewUpdates({configDir:root,keys,version:"1.3.25-jc.16",resources:root,notify:()=>{},switchVersion:()=>{throw Error("unexpected");}});
    expect((await updates.command("check")).status).toBe("unpublished");
    mode="redirect";
    expect((await updates.command("check")).status).toBe("invalid");
    mode="download";
    await updates.command("check");
    const pending=updates.command("download");
    await started;
    await updates.command("cancel");
    expect((await pending).status).toBe("available");
    expect((await updates.command("install")).status).toBe("available");
  } finally {globalThis.fetch=original;rmSync(root,{recursive:true});}
});
