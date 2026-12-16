import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = (name:string) => readFileSync(new URL(name,import.meta.url),"utf8");

test("a renderer without sandbox proof receives no bridge",()=>{
  for (const sandboxed of [undefined,false,true]) {
    let exposed = false;
    const context = {
      process:{sandboxed},
      require:()=>({contextBridge:{exposeInMainWorld:()=>{exposed=true;}}}),
    };
    const boot = () => runInNewContext(read("./preload.cjs"),context);
    if (sandboxed) boot();
    else expect(boot).toThrow("sandboxed renderer");
    expect(exposed).toBe(sandboxed===true);
  }
});

test("both packaging paths and smoke tests preserve sandboxing",()=>{
  const main = read("./main.mjs");
  expect(main).toContain("app.enableSandbox()");
  expect(main).toMatch(/sandbox:\s*true/);
  expect(main).toMatch(/nodeIntegration:\s*false/);
  expect(main).toMatch(/contextIsolation:\s*true/);
  for (const path of ["../.github/workflows/electron-react-preview.yml", "../.github/workflows/release.yml",
    "../scripts/verify-linux-packages.sh", "../scripts/jc-smoke.sh", "./main.mjs",
    "../packaging/flatpak/liney-electron.sh","../packaging/flatpak/liney-electron-preview.sh"]) {
    const source=read(path);
    expect(source).not.toMatch(/--(?:no-sandbox|disable-setuid-sandbox|disable-gpu-sandbox)\b/);
    if(path.includes("flatpak/")) expect(source).toContain("exec zypak-wrapper ");
  }
  for(const suffix of [".stable",""]) {
    expect(read("../packaging/flatpak/io.github.jasonln0711.LineyJC"+suffix+".yml")).toContain("base: org.electronjs.Electron2.BaseApp");
  }
});

test("the installed AppImage generator never falls back to unsandboxed execution",()=>{
  const generator=read("../node_modules/app-builder-lib/out/targets/appimage/appImageUtil.js");
  expect(generator).not.toContain("--no-sandbox");
  expect(generator).toContain("Liney JC requires Chromium's sandbox");
  expect(read("../scripts/verify-linux-packages.sh")).toContain('run_smoke appimage "$launcher"');
});
