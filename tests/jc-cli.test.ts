import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { Liney } from "../automation/sdk.mjs";

test("doctor needs no room grant and keeps diagnostics separate", () => {
  const dir = mkdtempSync(join(tmpdir(), "jc-cli-"));
  const sentinel = "test-private-value";
  const run = (...args: string[]) => spawnSync("node", ["automation/liney.mjs", ...args],
    {encoding:"utf8", env:{PATH:process.env.PATH, LINEY_DIR:dir, LINEY_TOKEN:sentinel}});
  try {
    const result = run("doctor", "--json");
    expect(result.status).toBe(4);
    expect(JSON.parse(result.stdout).checks).toMatchObject({socket:"missing",grant:"not_checked",connection:"not_checked"});
    expect(result.stderr).toBe("");
    expect(JSON.parse(run("--version","--json").stdout).api).toBe(1);
    const failure = run("status","--error-json");
    expect(failure.status).toBe(3);
    expect(failure.stdout).toBe("");
    expect(failure.stderr).not.toContain(sentinel);
    expect(JSON.parse(failure.stderr).code).toBe("LOCAL_SETUP");
    expect(run("status").status).toBe(1);
    expect(run("messages","list","--chat","fixture","--limit","101","--error-json").status).toBe(2);
    chmodSync(dir,0o755);
    expect(JSON.parse(run("doctor").stdout).checks.socket).toBe("unsafe");
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("lost acknowledgement never retries a draft write", async () => {
  const dir = mkdtempSync(join(tmpdir(),"jc-ack-"));
  let writes = 0;
  const socket = join(dir,"agent.sock");
  const server = createServer(c => c.once("data", () => { writes++; c.end(); }));
  try {
    await new Promise<void>(resolve => server.listen(socket,resolve));
    chmodSync(socket,0o600);
    const sdk = Liney.connect({dir,token:"1".repeat(64)});
    await expect(sdk.drafts.create({chatId:"room", text:"fixture"})).rejects.toMatchObject({code:"OUTCOME_UNKNOWN"});
    expect(writes).toBe(1);
  } finally { server.close(); rmSync(dir,{recursive:true,force:true}); }
});

test("SIGINT after dispatch only warns for writes and exits 130 without leaking input",async()=>{
  const {spawn}=await import("node:child_process");
  for (const write of [false,true]){
    const dir=mkdtempSync(join(tmpdir(),"jc-interrupt-"));
    const socket=join(dir,"agent.sock");
    const server=createServer();
    try{
      await new Promise<void>(resolve=>server.listen(socket,resolve));
      chmodSync(socket,0o600);
      const args=write?["drafts","create","--chat","A","--stdin"]:["drafts","list","--chat","A"];
      const proc=spawn("node",["automation/liney.mjs",...args,"--error-json"],{
        env:{PATH:process.env.PATH,LINEY_DIR:dir,LINEY_TOKEN:"1".repeat(64)},timeout:4000
      });
      let out="",err="";
      proc.stdout.on("data",chunk=>out+=chunk);
      proc.stderr.on("data",chunk=>err+=chunk);
      const closed=new Promise<number|null>(resolve=>proc.once("close",resolve));
      server.on("connection",conn=>conn.once("data",()=>proc.kill("SIGINT")));
      proc.stdin.end("synthetic-private-input");
      expect(await closed).toBe(130);
      expect(out).toBe("");
      expect(err).not.toContain("synthetic-private-input");
      if(write)expect(JSON.parse(err).code).toBe("OUTCOME_UNKNOWN");
      else expect(err).toBe("");
    }finally{server.close();rmSync(dir,{recursive:true,force:true})}
  }
});

test("malformed or wrong-version write acknowledgements remain unknown",async()=>{
  for(const ack of ['{"version":2,"ok":true,"result":{}}','{"version":1,"ok":true,"result":[]}', '{"version":1,']){
    const dir=mkdtempSync(join(tmpdir(),"jc-wire-"));
    const socket=join(dir,"agent.sock");
    let count=0;
    const server=createServer(c=>c.once("data",()=>{count++;c.end(ack)}));
    try{
      await new Promise<void>(resolve=>server.listen(socket,resolve));
      chmodSync(socket,0o600);
      const api=Liney.connect({dir,token:"1".repeat(64)});
      await expect(api.drafts.create({chatId:"A",text:"synthetic"})).rejects.toMatchObject({code:"OUTCOME_UNKNOWN"});
      expect(count).toBe(1);
    }finally{server.close();rmSync(dir,{recursive:true,force:true})}
  }
});
