import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, symlinkSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { desktopPrivacy, profileEraser, safeToPreview, temporaryProfile } from "./privacy.mjs";

function setup() {
  const base = mkdtempSync(join(tmpdir(), "jc-privacy-"));
  const stateDir = join(base, "data/liney-jc");
  const configDir = join(base, "config/liney-jc");
  for (const d of [stateDir,configDir,join(base,"config/autostart")]) mkdirSync(d,{recursive:true});
  const upstream = join(base,"data/liney");
  mkdirSync(upstream);
  writeFileSync(join(upstream,"sentinel"), "untouched");
  return {base,upstream,stateDir,configDir,channel:"stable"};
}

test("reset targets this channel only, even with symlinks inside it", () => {
  const runtime = setup();
  const auto = join(runtime.base,"config/autostart");
  for(const name of ["liney-jc.desktop","liney.desktop","liney-jc-preview.desktop"]) writeFileSync(join(auto,name),"test");
  for(const file of ["session-v2.enc","liney.sqlite","liney.sqlite-wal","liney.sqlite-shm","cache"]) {
    writeFileSync(join(runtime.stateDir,file),"sensitive");
  }
  symlinkSync(runtime.upstream,join(runtime.configDir,"other"));
  profileEraser(runtime)();
  expect(existsSync(runtime.stateDir)).toBe(false);
  expect(existsSync(runtime.configDir)).toBe(false);
  expect(existsSync(join(auto,"liney-jc.desktop"))).toBe(false);
  expect(existsSync(join(auto,"liney.desktop"))).toBe(true);
  expect(existsSync(join(auto,"liney-jc-preview.desktop"))).toBe(true);
  expect(readFileSync(join(runtime.upstream,"sentinel"),"utf8")).toBe("untouched");
  rmSync(runtime.base,{recursive:true});
});

test("reset refuses a replaced directory or a different channel",()=>{
  const runtime=setup();
  expect(profileEraser({...runtime,channel:"preview"})).toThrow();
  const erase=profileEraser(runtime);
  renameSync(runtime.configDir,runtime.configDir+".saved");
  symlinkSync(runtime.upstream,runtime.configDir);
  expect(erase).toThrow();
  expect(existsSync(runtime.stateDir)).toBe(true);
  expect(existsSync(join(runtime.upstream,"sentinel"))).toBe(true);
  rmSync(runtime.base,{recursive:true});
});

test("temporary profiles are disposable without clearing the primary profile",()=>{
  const runtime=setup();
  const temporary=temporaryProfile(runtime,runtime.base);
  expect(temporary.temporary).toBe(true);
  for(const dir of [temporary.stateDir,temporary.configDir]) {
    mkdirSync(dir);
    writeFileSync(join(dir,"cache"),"test");
  }
  temporary.cleanup();
  expect(existsSync(temporary.stateDir)).toBe(false);
  expect(existsSync(temporary.configDir)).toBe(false);
  expect(existsSync(runtime.stateDir)).toBe(true);
  rmSync(runtime.base,{recursive:true});
});

test("desktop state must positively allow previews",async()=>{
  const active=async()=>({stdout:"(false,)\n"});
  expect(await safeToPreview(false,"active",active)).toBe(true);
  expect(await safeToPreview(true,"active",active)).toBe(false);
  expect(await safeToPreview(false,"locked",active)).toBe(false);
  expect(await safeToPreview(false,"idle",async()=>({stdout:"(true,)"}))).toBe(false);
  expect(await safeToPreview(false,"unknown",async()=>{throw new Error("no bus");})).toBe(false);
});

test("privacy opt-in survives restart and requests desktop lock only after five idle minutes",async()=>{
  const {base,configDir}=setup();
  let idle=299;
  const power={getSystemIdleTime:()=>idle};
  const actions:string[]=[];
  const monitor=async(_bin:string,args:string[])=>{
    actions.push(args.at(-1)!);
    return {stdout:"(false,)"};
  };
  const privacy=desktopPrivacy(configDir,power,()=>{},monitor);
  expect(privacy.status().enabled).toBe(false);
  await privacy.set(true);
  expect(desktopPrivacy(configDir,power,()=>{},monitor).status().enabled).toBe(true);
  await privacy.check();
  expect(actions.length).toBe(1);
  idle=300;
  await privacy.check();
  await privacy.check();
  expect(actions.filter(s=>s.endsWith(".Lock"))).toHaveLength(1);
  await privacy.set(false);
  await privacy.check();
  expect(privacy.status().enabled).toBe(false);
  const unsupported=desktopPrivacy(configDir,power,()=>{},async()=>{throw new Error("no bus")});
  await expect(unsupported.set(true)).rejects.toThrow();
  expect(unsupported.status().enabled).toBe(false);
  rmSync(base,{recursive:true});
});

test("preview reset removes its installer autostart link and preserves the launcher",()=>{
  const {base}=setup();
  const stateDir=join(base,"data/liney-jc-preview"),configDir=join(base,"config/liney-jc-preview");
  mkdirSync(stateDir);
  mkdirSync(configDir);
  const menu=join(base,"menu");
  writeFileSync(menu,"launcher");
  const link=join(base,"config/autostart/io.github.jasonln0711.LineyJC.Preview.desktop");
  symlinkSync(menu,link);
  profileEraser({channel:"preview",stateDir,configDir})();
  expect(existsSync(link)).toBe(false);
  expect(existsSync(menu)).toBe(true);
  rmSync(base,{recursive:true,force:true});
});
