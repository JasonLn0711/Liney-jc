// Exercise the real signer, streamed package and stage-only installer in a disposable home.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { extractFile, listPackage } from "@electron/asar";
import { arch, filename, previewUpdates, verifiedRelease } from "../electron/preview-update.mjs";

const home=mkdtempSync(join(tmpdir(),"jc-feed-"));
const {build}=JSON.parse(readFileSync("automation/package.json"));
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const keys=[publicKey.export({format:"pem",type:"spki"})];
const file=resolve("release-electron",filename(build));
const resources=resolve("release-electron",arch==="arm64"?"linux-arm64-unpacked":"linux-unpacked","resources");
try {
  const asar=join(resources,"app.asar");
  assert.deepEqual(extractFile(asar,"electron/update-keys.json"),readFileSync("electron/update-keys.json"));
  assert(!listPackage(asar).some(f=>/preview-ed25519|liney\.sqlite|auth\.json|\.pem$/.test(f)));
  for (const script of ["jc-install-preview.py","jc-switch.py"])
    assert.deepEqual(readFileSync(join(resources,"updater",script)),readFileSync(join("scripts",script)));
  Object.assign(process.env,{HOME:home,XDG_CONFIG_HOME:home,XDG_DATA_HOME:home});
  mkdirSync(join(home,"electron"));
  mkdirSync(join(home,"automation"));
  writeFileSync(join(home,"electron/update-keys.json"),JSON.stringify(keys));
  for(const name of ["package.json","automation/package.json"])
    writeFileSync(join(home,name),readFileSync(name));
  const feed=execFileSync(process.execPath,[resolve("scripts/jc-sign-feed.mjs"),file,"Synthetic release","--compatible-v1"],{
    cwd:home,input:privateKey.export({format:"pem",type:"pkcs8"})
  });
  assert.throws(()=>verifiedRelease(JSON.parse(feed),JSON.parse(readFileSync("electron/update-keys.json")),1));
  let downloads=0;
  globalThis.fetch=async url=>{
    if(url.endsWith("/jc-preview-feed/"+arch+".json")) return new Response(feed);
    assert(url.endsWith("/v"+build+"/"+filename(build)));
    downloads++;
    return new Response(createReadStream(file));
  };
  const updates=previewUpdates({version:"1.3.25-jc.15",keys,resources,configDir:home,
    notify:assert.fail,switchVersion:assert.fail});
  assert.equal((await updates.command("check")).status,"available");
  assert.equal(downloads,0);
  assert.equal((await updates.command("download")).status,"ready");
  assert.equal(downloads,1);
  assert(existsSync(join(home,".local/opt/liney-jc-preview-"+build,"liney-jc-preview")));
  assert(!existsSync(join(home,".local/opt/liney-jc-current")));
  console.log("Signed fixture verified and staged without activation",build);
} finally {rmSync(home,{recursive:true,force:true});}
