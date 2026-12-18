import { createHash, createPublicKey, verify } from "node:crypto";
import { createWriteStream, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, statfs } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const releases = "https://github.com/JasonLn0711/Liney-jc/releases/download/";
const interval = 6 * 3600000;
const stable = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
export const arch = {x64:"amd64", arm64:"arm64"}[process.arch];
export const filename = build => `LineyJC-Electron-Preview-${build}-${arch}.deb`;

export function verifiedRelease(envelope, keys, floor, now = Date.now()) {
  const { payload, signature } = envelope;
  if (typeof payload !== "string" || typeof signature !== "string" || !keys.some(pem => {
    const key = createPublicKey(pem);
    return key.asymmetricKeyType === "ed25519" &&
      verify(null, Buffer.from(payload), key, Buffer.from(signature,"base64"));
  })) throw Error("signature");
  const m = JSON.parse(payload);
  if (m.product !== "liney-jc" || m.channel !== "preview" || !arch || m.arch !== arch ||
      !Number.isSafeInteger(m.sequence) || m.sequence < floor || m.build !== "1.3.25-jc."+m.sequence ||
      typeof m.version !== "string" || !stable.test(m.version) ||
      typeof m.linejs !== "string" || !stable.test(m.linejs) ||
      !Number.isSafeInteger(m.expires) || m.expires <= now || m.expires > now + 31*86400000 ||
      !Number.isSafeInteger(m.size) || m.size <= 0 || m.size > 512*1024*1024 ||
      typeof m.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(m.sha256) ||
      typeof m.notes !== "string" || m.notes.length > 2000 || m.profile !== "compatible-v1")
    throw Error("manifest");
  return m;
}

async function response(url, signal) {
  for (let n=0;n<4;n++) {
    const res = await fetch(url,{redirect:"manual",signal,credentials:"omit"});
    if (res.status === 200 && res.body) return res.body;
    await res.body?.cancel();
    if (res.status===404 && url.endsWith(".json")) throw Error("unpublished");
    if (![301,302,303,307,308].includes(res.status)) throw Error("network");
    const next = new URL(res.headers.get("location"));
    if (!["https://github.com","https://release-assets.githubusercontent.com"].includes(next.origin)
        || next.username || next.password) throw Error("redirect");
    url = next.href;
  }
  throw Error("redirect");
}

export async function download(body, file, release, progress) {
  const hash = createHash("sha256");
  let bytes = 0;
  await pipeline(body, async function* (input) {
    for await (const part of input) {
      bytes += part.length;
      if (bytes > release.size) throw Error("size");
      hash.update(part);
      progress(Math.floor(bytes*100/release.size));
      yield part;
    }
  }, createWriteStream(file,{flags:"wx",mode:0o600}));
  if (bytes !== release.size || hash.digest("hex") !== release.sha256) throw Error("digest");
}

export function previewUpdates({configDir, keys, version, notify, resources, switchVersion}) {
  const current = Number(version.split("-jc.")[1]);
  if (!Number.isSafeInteger(current) || !arch) throw Error("build");
  const file = join(configDir,"updates.json");
  const prefs = {startup:true, periodic:true, automatic:false, checked:0, floor:current, digest:"", later:0};
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file,"utf8"));
    if (!Number.isSafeInteger(saved.floor) || saved.floor<1) throw Error("state");
    for (const key of Object.keys(prefs)) if (typeof saved[key] === typeof prefs[key]) prefs[key]=saved[key];
    if (current>prefs.floor) { prefs.floor=current; prefs.digest=""; }
  }
  function save() {
    writeFileSync(file+".tmp",JSON.stringify(prefs),{mode:0o600,flush:true});
    renameSync(file+".tmp",file);
  }
  let status="idle", candidate, envelope, controller, percent=0, busy=false, attempted=0;
  const queue=join(configDir,"approved-update.json");
  const queuedAtLaunch=existsSync(queue);
  const state = () => ({status, ...prefs, candidate, percent});
  async function resume() {
    if (!queuedAtLaunch || busy || !existsSync(queue)) return;
    busy=true;
    try {
      envelope=JSON.parse(readFileSync(queue,"utf8"));
      await rm(queue);
      const release=verifiedRelease(envelope,keys,prefs.floor);
      if (release.sequence<=current) return;
      if (release.sequence!==prefs.floor || release.sha256!==prefs.digest) throw Error("digest");
      candidate=release;
      await stage();
      status=await switchVersion(candidate) ? "switching" : "blocked";
    } catch { status="failed"; }
    finally { busy=false; controller=undefined; }
  }
  async function command(action,args={}) {
    if (action==="cancel") { controller?.abort(); return state(); }
    if (busy || status==="switching" || (status==="scheduled" && action!=="unschedule")) return state();
    busy=true;
    try {
      if (action==="setting") {
        if (!["startup","periodic","automatic"].includes(args.key) || typeof args.value!=="boolean") throw Error("setting");
        prefs[args.key]=args.value;
        save();
      } else if (action==="later" && candidate) {
        prefs.later=Date.now()+interval;
        save();
      } else if (action==="check") {
        attempted=Date.now();
        status="checking";
        candidate=undefined;
        const body = await response(releases+"jc-preview-feed/"+arch+".json",AbortSignal.timeout(15000));
        let data=Buffer.alloc(0);
        for await (const chunk of body) {
          if (data.length+chunk.length>16384) throw Error("size");
          data=Buffer.concat([data,chunk]);
        }
        envelope=JSON.parse(data.toString());
        const next=verifiedRelease(envelope,keys,prefs.floor);
        if (next.sequence===prefs.floor && prefs.digest && prefs.digest!==next.sha256) throw Error("digest");
        Object.assign(prefs,{floor:next.sequence,digest:next.sha256,checked:Date.now()});
        save();
        candidate=next.sequence>current ? next : undefined;
        status=candidate ? "available" : "current";
        if (candidate && prefs.automatic) await stage();
        if (candidate && args.background && Date.now()>=prefs.later) notify(candidate.version);
      } else if (action==="download" && candidate && status!=="ready") {
        await stage();
      } else if (action==="unschedule" && status==="scheduled") {
        await rm(queue,{force:true});
        status="ready";
      } else if (["install","schedule"].includes(action) && ["ready","blocked"].includes(status)) {
        if (candidate.expires<=Date.now()) throw Error("manifest");
        if (action==="schedule") {
          writeFileSync(queue,JSON.stringify(envelope),{flag:"wx",mode:0o600,flush:true});
          status="scheduled";
          return state();
        }
        status="switching";
        status=await switchVersion(candidate) ? "switching" : "blocked";
      }
    } catch (error) {
      status=controller?.signal.aborted ? "available" :
        ["signature","manifest","size","digest","redirect"].includes(error.message) ? "invalid" :
        ["space","unpublished"].includes(error.message) ? error.message : "failed";
      if (status==="invalid") candidate=undefined;
    } finally {
      controller=undefined;
      busy=false;
    }
    return state();
  }
  async function stage() {
    if (candidate.expires<=Date.now()) throw Error("manifest");
    const disk=await statfs(configDir);
    if (disk.bavail*disk.bsize<candidate.size*5) throw Error("space");
    const dir=await mkdtemp(join(configDir,"stage-"));
    const path=join(dir,filename(candidate.build));
    status="downloading";
    percent=0;
    controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(900000)]);
    try {
      const body=await response(releases+"v"+candidate.build+"/"+filename(candidate.build),signal);
      await download(body,path,candidate,n=>{percent=n;});
      signal.throwIfAborted();
      controller=undefined;
      status="verifying";
      await run("/usr/bin/python3",["-I",join(resources,"updater/jc-install-preview.py"),path,candidate.sha256,"--stage-only"],
        {timeout:180000,env:{...process.env,PATH:"/usr/bin:/bin"}});
      status="ready";
    } finally { await rm(dir,{force:true,recursive:true}); }
  }
  function auto(start=false) {
    if ((start ? prefs.startup : prefs.periodic) && !["switching","scheduled"].includes(status) &&
        !(["ready","blocked"].includes(status) && candidate.expires>Date.now()) &&
        Date.now()-attempted>300000 && (start || Date.now()-prefs.checked>=interval))
      void command("check",{background:true});
  }
  return {command,state,auto,resume};
}
