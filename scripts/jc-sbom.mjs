// Run with Bun for its lockfile JSONC parser. npm supplies the standard
// CycloneDX dependency graph. Record the union, including Bun-only versions.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const sha = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const props = obj => Object.entries(obj).map(([name,value]) => ({name:"liney:"+name,value:String(value)}));
execFileSync("node",["scripts/jc-integrity.mjs"],{stdio:"inherit"});
const bom = JSON.parse(execFileSync("npm", ["sbom","--sbom-format=cyclonedx","--package-lock-only"],
  {encoding:"utf8", maxBuffer:16*1024*1024}));
delete bom.serialNumber;
delete bom.metadata.timestamp;
const root = bom.metadata.component;
// npm emits a private license reference as a standard SPDX identifier.
// Preserve the project's exact custom license name in the schema's name field.
for (const item of root.licenses ?? []) {
  if (item.license?.id?.startsWith("LicenseRef-")) item.license = {name:item.license.id};
}
const direct = bom.dependencies.find(x=>x.ref===root["bom-ref"]);
const bun = Bun.JSONC.parse(readFileSync("bun.lock","utf8")).packages;
const map = new Map(bom.components.map(x=>[x.name+"@"+x.version,x]));
const npmCount = map.size;
const pinned = read("scripts/jc-linejs-pins.json");
for(const component of map.values()) (component.properties ??= []).push(...props({npmLock:true}));
for(const [location,entry] of Object.entries(bun)) {
  const id = entry[0], sri = entry.at(-1);
  const sep = id.lastIndexOf("@");
  const name=id.slice(0,sep), version=id.slice(sep+1);
  assert(typeof sri==="string" && sri.startsWith("sha512-"), id);
  const content=Buffer.from(sri.slice(7),"base64").toString("hex");
  if(!map.has(id)){
    const component = {type:"library",name,version,"bom-ref":"bun:"+id,
      purl:"pkg:npm/"+name.replace("@","%40")+"@"+version,
      hashes:[{alg:"SHA-512",content}],properties:[]};
    map.set(id,component);
    bom.components.push(component);
  }
  const component=map.get(id);
  const hash = component.hashes?.find(x=>x.alg==="SHA-512");
  if (hash) assert.equal(hash.content.toLowerCase(),content,id);
  component.properties.push(...props({bunLocation:location}));
  if(pinned[location]) component.properties.push(...props({sourceTreeSha256:pinned[location].sha256}));
}
const native=read("electron/native/jc-integrity.json");
const runtime=JSON.parse(execFileSync("node_modules/electron/dist/electron",["-p","JSON.stringify(process.versions)"],
  {env:{ELECTRON_RUN_AS_NODE:"1",PATH:process.env.PATH},encoding:"utf8"}));
const inputs = ["automation/session.mjs","automation/session-cli.mjs","automation/session.d.mts","automation/session-wire.mjs",
  "contracts/session-v1/wire.mjs","electron/tool-session.mjs","electron/session-wire.mjs","engine/tool-session.ts",
  "engine/session-controller.ts","engine/attachment-preview.ts","native/jc-image.c","scripts/jc-image.sh","automation/contract.mjs","automation/sdk.mjs","automation/liney.mjs","automation/liney",
  "contracts/local-v1/definitions.mjs","contracts/local-v1/runtime.mjs","scripts/jc-contracts.mjs","package-lock.json","bun.lock","native/jc-wallet.c","native/jc-sqlite.cc",
  "scripts/jc-sqlite.sh","scripts/jc-helper-pins.json","scripts/jc-helper-pins-arm64.json","scripts/jc-linejs-pins.json",
  ...readdirSync("patches").map(name=>"patches/"+name)];
root.properties=props(Object.fromEntries(inputs.map(f=>[f,sha(f)])));
function add(name, version, type, digest, attributes={}) {
  const ref="jc:"+name+"@"+version;
  bom.components.push({name,version,type,"bom-ref":ref,properties:props(attributes),
    ...(digest?{hashes:[{alg:"SHA-256",content:digest}]}:{})});
  direct.dependsOn.push(ref);
}
for (const [name,digest] of Object.entries(native)) {
  const upstream = name.startsWith("liney-");
  const binary = "electron/native/"+name;
  const dynamic = execFileSync("readelf",["-d",binary],{encoding:"utf8"});
  const needed = [...dynamic.matchAll(/\(NEEDED\).*\[(.+?)\]/g)].map(m=>m[1]).sort();
  add(name,upstream?"0.1.3":root.version,"file",digest,{
    source:upstream?"Cytech-Team/Liney@944776737777e12d042f64be88c90ec45e957a62":"local build",
    needed:needed.join(",")});
}
const archive=".cache/electron-native/better-sqlite3-multiple-ciphers-13.2.0.tgz";
add("SQLite3MC","2.7.1","library",null,{sqlite:"3.54.1",sourceArchive:archive.split("/").pop(),sourceSha256:sha(archive)});
add("Electron Linux "+process.arch,runtime.electron,"application",sha("node_modules/electron/dist/electron"),runtime);
const refs = new Set([root["bom-ref"],...bom.components.map(x=>x["bom-ref"])]);
assert.equal(refs.size,bom.components.length+1);
for (const item of bom.dependencies) for(const ref of [item.ref,...item.dependsOn]) assert(refs.has(ref),ref);
const out = process.argv[2] || "docs/JC-PHASE-3.cdx.json";
writeFileSync(out,JSON.stringify(bom,null,2)+"\n");
console.log({npmVersions:npmCount,bunOnly:map.size-npmCount,components:bom.components.length,out});
