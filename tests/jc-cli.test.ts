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
