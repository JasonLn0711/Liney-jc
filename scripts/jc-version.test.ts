import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("JC versions advance independently and refuse mismatched build metadata", () => {
  const cwd = mkdtempSync(join(tmpdir(), "jc-version-"));
  const run = (...args: string[]) => execFileSync("node", [resolve("scripts/jc-version.mjs"), ...args], {cwd, stdio:"pipe"});
  try {
    mkdirSync(join(cwd, "electron"));
    mkdirSync(join(cwd, "automation"));
    copyFileSync("automation/package.json",join(cwd,"automation/package.json"));
    for (const file of ["package.json","package-lock.json","electron/jc-releases.json"]) copyFileSync(file,join(cwd,file));
    const latest = () => JSON.parse(readFileSync(join(cwd,"electron/jc-releases.json"),"utf8")).at(-1);
    const [major,minor,patch] = latest().version.split(".").map(Number);
    run("patch","Fix");
    expect(latest().version).toBe(`${major}.${minor}.${patch+1}`);
    run("minor","Feature");
    expect(latest().version).toBe(`${major}.${minor+1}.0`);
    run("major","Breaking change");
    expect(latest().version).toBe(`${major+1}.0.0`);
    run();
    expect(() => run("invalid","Example")).toThrow();
    expect(() => run("patch")).toThrow();
    writeFileSync(join(cwd,"package.json"), "{}");
    expect(() => run()).toThrow();
  } finally {
    rmSync(cwd,{recursive:true,force:true});
  }
});
