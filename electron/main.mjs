import { previewUpdates } from "./preview-update.mjs";
import { DesktopSessions } from "./tool-session.mjs";
import {serveAutomation} from "./automation.mjs";
import { installPermissions } from "./permissions.mjs";
/**
 * Liney Electron shell. React UI and LINEJS are reused verbatim.
 * This is an isolated preview until live session, packaging and security QA pass.
 */
import { cleanResetRemainder, desktopPrivacy, profileEraser, safeToPreview, temporaryProfile, watchTemporaryProfile } from "./privacy.mjs";
import { app, powerMonitor, BrowserWindow, ipcMain, dialog, Notification, nativeImage, shell, clipboard, ClipboardItem, Menu, Tray, protocol, net, session } from "electron";
import { Worker } from "node:worker_threads";
import { createHash, randomUUID } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { readlinkSync, statfsSync, lstatSync, mkdirSync, rmSync, existsSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { getEditActionCalls, hasNativeEditShortcuts, installFindShortcut, installNativeEditMenu, installNativeEditShortcuts, installQuitShortcut, resetEditActionCalls } from "./edit-menu.mjs";
import { resolveUpdaterConfig } from "./updater-config.mjs";
import { channelFromManifest, resolveRuntimePaths } from "./runtime-paths.mjs";
import { isPermittedNavigation } from "./navigation.mjs";
import { CONTENT_SECURITY_POLICY } from "./csp.mjs";
import { normalizeExternalUrl } from "./external-links.mjs";
import { autostartEntry } from "./autostart.mjs";
import { handleLineyMediaRequest } from "./media-protocol.mjs";
import { createMediaClipboard } from "./media-clipboard.mjs";
import { resolveDownloadFolder, uniqueDownloadPath } from "./download-paths.mjs";
import { assertSaveSize, sanitizeSuggestedName, savePayloadBytes } from "./save-file.mjs";

const headless = process.argv.includes("--jc-headless");
app.enableSandbox();
app.commandLine.appendSwitch("disable-http-cache");
protocol.registerSchemesAsPrivileged([
  {scheme:"lineyapp",privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}},
  {scheme:"liney-media",privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}
]);
const base = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(base, "..");
const bundled = app.isPackaged;
// electron-builder writes `lineyChannel` into the packaged manifest, so a
// stable build does not depend on an environment variable the user must set.
function packagedBuildChannel() {
  if (!bundled) return "preview";
  try {
    const manifest = JSON.parse(readFileSync(path.join(app.getAppPath(), "package.json"), "utf8"));
    return channelFromManifest(manifest);
  } catch (error) {
    throw new Error("Cannot identify Liney JC build channel", { cause: error });
  }
}
const persistentProfile = resolveRuntimePaths({
  isPackaged: bundled,
  buildChannel: packagedBuildChannel(),
  env: process.env,
  home: app.getPath("home"),
  xdgDataHome: process.env.XDG_DATA_HOME,
});
process.umask(0o077);
const runtime = { ...persistentProfile };
if (process.argv.includes("--jc-temporary")) {
  const temporary = temporaryProfile(persistentProfile);
  watchTemporaryProfile(temporary);
  Object.assign(runtime, {stateDir:temporary.stateDir,configDir:temporary.configDir,temporary:true});
}
app.setName(runtime.temporary ? "Liney JC · Temporary" : "Liney JC");
const appVersion = app.getVersion();
const jcVersion = JSON.parse(readFileSync(new URL("./jc-releases.json", import.meta.url), "utf8")).at(-1).version;
const stateDir = runtime.stateDir;
for (const dir of [stateDir, runtime.configDir]) {
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error("Refusing a symlinked Liney JC profile");
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}
const eraseProfile = runtime.temporary ? null : profileEraser(runtime);
const privacy = desktopPrivacy(runtime.configDir, powerMonitor, () =>
  dialog.showErrorBox("Liney JC", "Could not lock the desktop. Please lock it manually."));
let resetting = false;
app.setPath("userData", stateDir);
app.setPath("sessionData", stateDir);
const icon = path.join(root, "branding/icons/128x128.png");

// Two Liney windows sharing one data dir race on the same refresh token: the
// second process rotates it and the first one is silently logged out. The lock
// is scoped to userData, so dev/preview/stable still run side by side.
// The additional data lets the primary instance tell a newer AppImage apart
// from a second launch of the same build (#71): the lock would otherwise
// silently focus an old process and discard the build the user just started.
const primaryInstance = app.requestSingleInstanceLock({ version: appVersion });
if (!primaryInstance) app.quit();

// Bundled helpers are executed by LINEJS's Node Worker, not by Chromium.
// When packaged, all six are unpacked next to app.asar, so we never depend
// on a previously installed /usr/bin/liney-* or a developer's build folder.
const nativeRoot = bundled && root.endsWith(".asar")
  ? root.slice(0,-5)+".asar.unpacked"
  : root;
const nativeDir = path.join(nativeRoot,"electron/native");
const helperNames = ["jc-image","jc-wallet","liney-media","liney-audio","liney-screen","liney-screen-wayland","liney-screen-x11"];
const helperVariables = {
  "jc-image":"LINEY_JC_IMAGE_BINARY",
  "jc-wallet":"LINEY_JC_WALLET_BINARY",
  "liney-media":"LINEY_MEDIA_BINARY",
  "liney-audio":"LINEY_AUDIO_BINARY",
  "liney-screen":"LINEY_SCREEN_BINARY",
  "liney-screen-wayland":"LINEY_SCREEN_WAYLAND_BINARY",
  "liney-screen-x11":"LINEY_SCREEN_X11_BINARY"
};
function bundledHelperEnvironment() {
  const env={};
  const manifest=JSON.parse(readFileSync(path.join(nativeDir,"jc-integrity.json"),"utf8"));
  for (const name of [...helperNames, "jc-sqlite.node"]) {
    const filename=path.join(nativeDir,name);
    let details;
    try {details=statSync(filename);} catch {
      throw new Error("Required native helper missing from Liney package: "+name);
    }
    if (!lstatSync(filename).isFile() || (details.mode & 0o022) ||
        createHash("sha256").update(readFileSync(filename)).digest("hex") !== manifest[name])
      throw new Error("Native integrity check failed: "+name);
    if (name === "jc-sqlite.node") continue;
    if (!details.isFile() || details.size<(["jc-wallet","jc-image"].includes(name)?4096:100000) || !(details.mode & 0o111))
      throw new Error("Native helper cannot execute: "+name);
    env[helperVariables[name]]=filename;
  }
  return env;
}
const windows = new Map();
const messageToasts = new Map();
const recalledToasts = new Set();
let historyLocked = false;
let suspended = false;
const toolSessions = new DesktopSessions({
  dir:stateDir,
  allowed:purpose=>{
    const win = windows.get("main");
    return primaryInstance && !runtime.temporary && !quitting && !historyLocked && !suspended
      && !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()
      && !process.argv.includes(purpose==="image" ? "--jc-disable-images" : "--jc-disable-watch")
      && powerMonitor.getSystemIdleState(300)!=="locked";
  },
  call:(params,timeout)=>requestEngine("jc.internal.session",params,timeout),
  notify:payload=>{
    const win=windows.get("main");
    if(win && !win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send("liney:engine:event",{type:"event.session",payload});
  },
  confirm:async ({name,image,language})=>{
    const owner=windows.get("main");
    if(!owner||owner.isDestroyed())return false;
    const zh=language==="zh-TW", th=language==="th";
    const action=image
      ? zh?"只交付這張圖":th?"ส่งเฉพาะภาพนี้":"Share only this image"
      : zh?"開始 15 分鐘通知":th?"เริ่มแจ้งเตือน 15 นาที":"Start 15-minute watch";
    const notice=image
      ? zh?"工具可以保存這張圖。請先核對圖片內容。":th?"เครื่องมือสามารถเก็บภาพนี้ได้ โปรดตรวจสอบภาพก่อน":"Check the preview. The tool can save a copy."
      : zh?"工具會知道何時有文字或圖片來訊，不會收到本文或姓名。":th?"เครื่องมือจะทราบเวลาที่ได้รับข้อความหรือภาพ แต่จะไม่ได้รับเนื้อหาหรือชื่อ":"The tool can learn when text or images arrive. It receives no names or message content.";
    const size=image?"\nPNG · "+image.width+" × "+image.height+" · "+image.size+" B":"";
    const {response}=await dialog.showMessageBox(owner,{
      type:"warning",title:"Liney JC", message:action, detail:"「"+name+"」"+size+"\n\n"+notice,
      buttons:[zh?"取消":th?"ยกเลิก":"Cancel",action], cancelId:0, defaultId:0, noLink:true,
    });
    return response===1;
  }
});
powerMonitor.on("suspend",()=>{suspended=true;void toolSessions.stop("REVOKED")});
powerMonitor.on("resume",()=>{suspended=false});
powerMonitor.on("lock-screen",()=>{
  historyLocked=true;
  void toolSessions.stop("REVOKED");
  broadcast("liney:engine:event",{type:"event.history.lock"});
});
powerMonitor.on("unlock-screen",()=>{
  historyLocked=false;
  broadcast("liney:engine:event",{type:"event.history.unlock"});
});
let automationServer;
let engine = null;
let engineStarting = null;
const pending = new Map();
let quitting = false;
let tray = null;
let closeToTray = false;
function quitApp() {
  // before-quit clears the flags as well; setting them here lets the quit
  // shortcut win even when the window-close handler would otherwise hide it.
  closeToTray = false;
  app.quit();
}
const updateState = resolveUpdaterConfig({ channel: runtime.channel, version: appVersion });

let updater;
let switching=false;
const journal=path.join(runtime.configDir,"switch.json");
const linejs=JSON.parse(readFileSync(path.join(root,"package.json"),"utf8")).dependencies["@evex/linejs"].split("@").at(-1);
function lastUpdate() {
  try { return JSON.parse(readFileSync(journal,"utf8")); } catch { return undefined; }
}
function updateInfo() {
  return {...updateState,...updater?.state(), last:lastUpdate(), linejs, jcVersion, arch:process.arch,
    tools:runtime.temporary ? "temporary" : automationServer?.listening ? "listening" : "offline"};
}
function enableUpdates(win) {
  if (!bundled || runtime.channel!=="preview" || runtime.temporary || process.env.LINEY_JC_TEST_ROOT || headless) return;
  const current=path.join(app.getPath("home"),".local/opt/liney-jc-current");
  const here=()=>lstatSync(current).isSymbolicLink() && readlinkSync(current)===path.dirname(process.execPath);
  if (!existsSync(current) || !here() || updater || process.env.LINEY_ELECTRON_SMOKE==="1") return;
  const keys=JSON.parse(readFileSync(path.join(base,"update-keys.json"),"utf8"));
  if (!keys.length) return;
  updater=previewUpdates({configDir:runtime.configDir,keys,version:appVersion,resources:process.resourcesPath,
    notify(version) {
      broadcast("liney:desktop:event",{name:"liney:update-available",payload:version});
      if (historyLocked || !Notification.isSupported()) return;
      const toast=new Notification({title:"Liney JC",body:`v${jcVersion} → v${version}`,icon});
      toast.on("click",()=>{if(!win.isDestroyed()){win.show();win.focus();win.webContents.send("liney:desktop:event",{name:"liney:open-updater"});}});
      toast.show();
    },
    async switchVersion(candidate) {
      if (!here() || pending.size || historyLocked || resetting || suspended || !engine || !windows.get("main")?.isVisible() ||
          !(await requestEngine("jc.internal.updateReady")) || pending.size || historyLocked || resetting || suspended) return false;
      switching=true;
      try {
        const env=["DISPLAY","WAYLAND_DISPLAY","XAUTHORITY","XDG_DATA_HOME","XDG_CONFIG_HOME","XDG_SESSION_TYPE"]
          .filter(k=>process.env[k]).map(k=>"--setenv="+k+"="+process.env[k]);
        const unit="liney-jc-update-"+randomUUID();
        await promisify(execFile)("/usr/bin/systemd-run",["--user","--collect","--unit="+unit,"--service-type=exec",
          "-p","StandardOutput=null","-p","StandardError=null","-p","LimitCORE=0",...env,
          "/usr/bin/python3","-I",path.join(process.resourcesPath,"updater/jc-switch.py"),String(process.pid),
          appVersion,candidate.build,stateDir,runtime.configDir,String(candidate.expires),unit],{timeout:5000,stdio:"ignore"});
        for(let i=0;i<50;i++){
          const receipt=lastUpdate();
          if(receipt?.unit===unit && receipt.status==="waiting"){
            await session.defaultSession.flushStorageData();
            await stopEngine();
            quitApp();
            return true;
          }
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        throw Error("handoff");
      } catch (error) {switching=false;throw error;}
    }
  });
  updateState.managed=false;
  updateState.error=undefined;
  void updater.resume();
  setTimeout(()=>updater.auto(true),15000).unref();
  setInterval(()=>updater.auto(),300000).unref();
  powerMonitor.on("resume",()=>updater.auto());
}
async function updateAction(owner,args) {
  if (!updater || !owner || owner!==windows.get("main") || (!owner.isFocused() && args.action!=="online") || historyLocked || switching) return updateInfo();
  const {action,key,value,language}=args;
  if (action==="online") {updater.auto();return updateInfo();}
  if (action==="schedule" || action==="install" || action==="download" || (action==="setting" && key==="automatic" && value)) {
    const release=updater.state().candidate;
    if (action!=="setting" && !release) return updateInfo();
    const [cancel,download,restart,automatic]=language==="zh-TW"
      ? ["取消","下載並驗證","備份原資料庫並重新啟動","允許背景下載，安裝前仍會詢問"]
      : language==="th" ? ["ยกเลิก","ดาวน์โหลดและตรวจสอบ","สำรองฐานข้อมูลและเริ่มใหม่","ดาวน์โหลดอัตโนมัติและถามก่อนติดตั้ง"]
      : ["Cancel","Download and verify","Back up this database and restart","Download automatically and ask before installing"];
    const label=action==="schedule"?(language==="zh-TW"?"下次開啟時重新下載、驗證、備份並重新啟動":language==="th"?"ดาวน์โหลด ตรวจสอบ สำรองและเริ่มใหม่เมื่อเปิดครั้งถัดไป":"Download again, verify, back up and restart on next launch"):action==="install"?restart:action==="download"?download:automatic;
    const {response}=await dialog.showMessageBox(owner,{type:"question",buttons:[cancel,label],defaultId:0,cancelId:0,
      message:action==="setting"?"Liney JC":`Liney JC v${jcVersion} → v${release.version} · LINEJS ${release.linejs}`,detail:label});
    if(response!==1 || historyLocked || release!==updater.state().candidate) return updateInfo();
  }
  const result=await updater.command(action,{key,value});
  if (action==="later" || action==="check") broadcast("liney:desktop:event",{name:"liney:update-available",payload:action==="later"?null:result.candidate?.version});
  return updateInfo();
}

function broadcast(type, payload) {
  for (const win of windows.values()) {
    if (!win.isDestroyed()) win.webContents.send(type, payload);
  }
}

function destroyTray() {
  if (!tray) return;
  try { tray.destroy(); } catch (error) {
    console.warn("Unable to destroy Liney system tray:", error?.message || error);
  } finally {
    tray = null;
  }
}

function createTray() {
  if (tray && !tray.isDestroyed()) return true;
  try {
    const nextTray = new Tray(icon);
    // A stale close-to-tray process is otherwise invisible; the tooltip is the
    // one place a user can see which build is holding the instance lock (#71).
    nextTray.setToolTip(`Liney JC v${jcVersion}`);
    nextTray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Liney JC", click: () => {
        const win = windows.get("main");
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
      } },
      { type: "separator" },
      { label: "Quit", click: quitApp }
    ]));
    nextTray.on("click", () => {
      const win = windows.get("main");
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });
    nextTray.on("double-click", () => {
      const win = windows.get("main");
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });
    tray = nextTray;
    return true;
  } catch (error) {
    tray = null;
    console.error("Liney system tray is unavailable; close-to-tray has been disabled:", error?.stack || error);
    return false;
  }
}
function engineRejectAll(reason) {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
  }
  pending.clear();
}
async function ensureEngine() {
  if (resetting || switching) throw new Error("Profile unavailable during reset or update");
  if (engine && engine.threadId !== -1) return;
  if (engineStarting) return engineStarting;
  engineStarting = (async () => {
    await mkdir(stateDir, {recursive:true,mode:0o700});
    const location = path.join(nativeRoot, "electron/dist/engine.mjs");
    if (!existsSync(location)) throw new Error("LINEJS Engine bundle missing. Run npm run electron:engine");
    const worker = new Worker(location, {
      workerData: runtime,
      env: {...process.env, ...bundledHelperEnvironment()},
    });
    engine = worker;
    worker.on("message", (packet) => {
      if (engine !== worker) return;
      if (packet?.sessionUpdate) { toolSessions.update(packet.sessionUpdate); return; }
      if (packet?.type === "auth.logged_out" || (packet?.type === "auth.persistence" && packet.mode === "locked")) mediaClipboard.clear();
      if(packet?.type==="event.message.unsent"){
        const key=packet.payload.chatId+":"+packet.payload.messageId;
        messageToasts.get(key)?.close();
        recalledToasts.add(key);
        setTimeout(()=>recalledToasts.delete(key),60000).unref();
      }
      if (packet && typeof packet.type === "string" && !packet.id) broadcast("liney:engine:event", packet);
      if (!packet || typeof packet.id !== "string") return;
      const entry = pending.get(packet.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(packet.id);
      if (packet.ok === false) {
        const error = new Error(String(packet.error?.message || "LINE engine rejected request"));
        error.code = String(packet.error?.code || "ENGINE_ERROR");
        entry.reject(error);
      } else entry.resolve(packet.result);
    });
    worker.on("error", (error) => {
      if (engine===worker) void toolSessions.stop("GAP",true);
      console.error("LINEJS worker startup/runtime error:", error?.stack || error);
      broadcast("liney:engine:event", {type:"engine.error",message:String(error.message)});
      engineRejectAll("LINEJS worker failed");
    });
    worker.on("exit", (code) => {
      if (engine === worker) { void toolSessions.stop("GAP",true); engine = null; }
      engineRejectAll("LINEJS worker exited ("+code+")");
      if (!quitting) broadcast("liney:engine:event", {type:"engine.closed",code});
    });
    await requestEngine("ping",{},12000);
  })().finally(() => {engineStarting=null;});
  return engineStarting;
}
function requestEngine(method, params={}, timeout=15000) {
  if (switching || !engine || engine.threadId === -1) return Promise.reject(new Error("LINEJS worker unavailable"));
  if (typeof method !== "string" || method.length>100 || !/^[a-z0-9_.-]+$/i.test(method)) return Promise.reject(new Error("Invalid LINEJS method"));
  const id = randomUUID();
  return new Promise((resolve,reject) => {
    const timer = setTimeout(()=>{pending.delete(id);reject(new Error("LINEJS request timed out: "+method));}, Math.min(Math.max(timeout,1000),900000));
    pending.set(id,{resolve,reject,timer});
    try {engine.postMessage({id,version:1,method,params});}
    catch(error){clearTimeout(timer);pending.delete(id);reject(error);}
  });
}
async function stopEngine() {
  void toolSessions.stop("REVOKED");
  if (!engine || engine.threadId === -1) return;
  const current=engine;engine=null;
  current.postMessage({type:"liney:shutdown"});
  await Promise.race([
    new Promise(resolve=>current.once("exit",resolve)),
    new Promise(resolve=>setTimeout(resolve,1500))
  ]);
  if(current.threadId!==-1) await current.terminate();
}
const devUrl = bundled ? undefined : process.env.LINEY_JC_DEV_URL;
function loadApp(win, pathQuery="") {
  const file = path.join(root,"dist/index.html");
  if(devUrl) return win.loadURL(devUrl + (pathQuery || ""));
  if(!existsSync(file)) throw new Error("React production build missing; run npm run electron:web");
  return win.loadURL("lineyapp://app/index.html" + (pathQuery ? "?" + pathQuery.replace(/^\?/,"") : ""));
}
function createWindow(label="main", opts={}) {
  const win = new BrowserWindow({
    autoHideMenuBar:true,
    width:opts.width||1160,height:opts.height||760,
    minWidth:opts.minWidth||740,minHeight:opts.minHeight||520,
    title: opts.title||"Liney JC",icon,
    backgroundColor:"#101318",show:false,
    webPreferences:{
      preload:path.join(base,"preload.cjs"),
      contextIsolation:true,
      nodeIntegration:false,
      sandbox:true,
      webSecurity:true,
      devTools:!bundled
    }
  });
  // Keep the Edit menu available for native editing and handle keyboard chords
  // at the Electron input boundary, even though the visible menu bar is hidden.
  win.setMenuBarVisibility(false);
  // autoHideMenuBar still lets Alt reveal the default menu bar. Removing the
  // window menu means there is nothing for Alt to open.
  win.setMenu(null);
  installNativeEditShortcuts(win.webContents, mediaClipboard.cancel);
  installQuitShortcut(win.webContents, quitApp);
  if (label === "main") {
    const revoke = () => { if (windows.get("main") === win) void toolSessions.stop("REVOKED"); };
    for (const event of ["close","closed","hide","minimize"]) win.on(event,revoke);
    win.webContents.on("render-process-gone", revoke);
    win.webContents.on("did-start-navigation", (_event,_url,inPlace,main) => { if(main && !inPlace)revoke(); });
    installFindShortcut(win.webContents, () => {
      win.webContents.send("liney:desktop:event", { name: "liney:find", payload: {} });
    });
  }
  // Keep the running version visible in the title bar; the renderer owns the
  // rest of the title, so append instead of replacing it.
  win.on("page-title-updated", (event, title) => {
    event.preventDefault();
    win.setTitle(`${title} · v${jcVersion} · ${appVersion}`);
  });
  windows.set(label,win);
  win.on("closed",()=>windows.delete(label));
  win.on("close",event=>{
    if(label==="main" && closeToTray && !quitting){event.preventDefault();win.hide();}
  });
  win.once("ready-to-show",()=>{win.show();win.webContents.send("liney:desktop:event",{name:"liney:window-created",payload:{label}});});
  if(label==="main" && process.env.LINEY_ELECTRON_SMOKE==="1") {
    const cspViolations=[];
    win.webContents.on("console-message",(_event,detailsOrLevel,message)=>{
      const details=typeof detailsOrLevel==="object"&&detailsOrLevel!==null?detailsOrLevel:null;
      const text=details?String(details.message??""):String(message??"");
      if(/content security policy/i.test(text)) cspViolations.push(text.slice(0,300));
    });
    win.webContents.once("did-finish-load",()=>{
      setTimeout(async()=>{
        try{
          const checks=await win.webContents.executeJavaScript(`({
            authDialog: Boolean(document.querySelector(".auth-modal")),
            logoLoaded: Boolean(document.querySelector(".auth-brand img")?.naturalWidth),
            bridge: Boolean(window.lineyDesktop),
            sandboxed: window.lineyDesktop?.sandboxed === true,
          })`);
          const skipShortcutInput = process.env.LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT === "1";
          const nativeEditShortcuts = skipShortcutInput ? null : await verifyNativeEditShortcuts(win);
          await ensureEngine();
          const pong=await requestEngine("ping");
          const helpers=bundledHelperEnvironment();
          const appMenu=Menu.getApplicationMenu();
          const editMenu=appMenu?.items?.find(item=>item.label==="Edit");
          const editItems=(editMenu?.submenu?.items ?? []).map(item=>({label:item.label,role:item.role,accelerator:item.accelerator,registerAccelerator:item.registerAccelerator}));
          const outcome={...checks,channel:runtime.channel,temporary:Boolean(runtime.temporary),updatesDisabled:updateState.managed,nativeHelpers:Object.keys(helpers).length,menuHidden:!win.isMenuBarVisible(),nativeEditMenu:hasNativeEditShortcuts(appMenu),editItems,nativeEditShortcuts,shortcutInputSkipped:skipShortcutInput,cspViolations:cspViolations.length,enginePong:Boolean(pong),renderer:"React original",system:"Electron"};
          console.log("LINEY_ELECTRON_SMOKE_RESULT="+JSON.stringify(outcome));
          const shortcutsPassed=skipShortcutInput || Object.values(nativeEditShortcuts).every(Boolean);
          app.exit(checks.authDialog && checks.logoLoaded && checks.bridge && checks.sandboxed && outcome.nativeHelpers===7 && outcome.menuHidden && outcome.nativeEditMenu && shortcutsPassed && cspViolations.length===0 && Boolean(pong) ? 0 : 3);
        }catch(e){console.error("LINEY_ELECTRON_SMOKE_ERROR="+(e?.stack || String(e)));app.exit(4);}
      },1000);
    });
  }
  win.webContents.setWindowOpenHandler(({url})=>{
    if(/^https?:\/\//.test(url)) void shell.openExternal(url);
    return {action:"deny"};
  });
  win.webContents.on("will-navigate",(event,url)=>{
    if(!isPermittedNavigation(url, devUrl)) event.preventDefault();
  });
  loadApp(win,opts.query||"").catch(error=>{console.error("React UI load failed:",error.message);});
  return win;
}
const avatars = new Map();
const openFiles = new Set();
const mediaClipboard = createMediaClipboard({ clipboard, ClipboardItem, read: requestEngine });
function releaseFiles() {
  mediaClipboard.clear();
  avatars.clear();
  for (const item of openFiles) item.cleanup();
  openFiles.clear();
}
powerMonitor.on("lock-screen", releaseFiles);
powerMonitor.on("suspend", mediaClipboard.clear);
function isTrustedSender(event) {
  const frameUrl = event?.senderFrame?.url || "";
  return !!event?.senderFrame && event.senderFrame === event.sender?.mainFrame && isPermittedNavigation(frameUrl, devUrl);
}

/**
 * Every renderer IPC entry point is restricted to the app frame. Without this
 * a navigated or embedded frame would inherit the full engine/desktop bridge.
 */
function handleIpc(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted renderer sender");
    return handler(event, ...args);
  });
}

async function runDesktopCommand(command,args={},owner=null) {
  switch(command) {
    case "privacy_later": quitApp(); return true;
    case "privacy_status":
      return { ...privacy.status(), temporary: Boolean(runtime.temporary) };
    case "privacy_set":
      if (owner !== windows.get("main") || typeof args.enabled !== "boolean") throw new Error("Invalid setting");
      return privacy.set(args.enabled);
    case "privacy_return": {
      if (owner !== windows.get("main") || !runtime.temporary) throw new Error("Invalid profile");
      app.relaunch({args:process.argv.slice(1).filter(arg => arg !== "--jc-temporary")});
      quitApp();
      return true;
    }
    case "privacy_temporary": {
      if (owner !== windows.get("main") || runtime.temporary) throw new Error("Invalid temporary launch");
      app.relaunch({args:[...process.argv.slice(1), "--jc-temporary"]});
      quitApp();
      return true;
    }
    case "privacy_reset": {
      if (owner !== windows.get("main") || !eraseProfile || resetting) throw new Error("Reset unavailable");
      const zh = args.language === "zh-TW", th = args.language === "th";
      const {response} = await dialog.showMessageBox(owner, {
        type:"warning", cancelId:0, defaultId:0,
        buttons: zh ? ["取消", "刪除並結束"] : th ? ["ยกเลิก","ลบแล้วออก"] : ["Cancel","Delete and quit"],
        message: "Liney JC (" + runtime.channel + ")",
        detail: zh ? "刪除此版本所有本機帳號的登入資料、金鑰、聊天紀錄、待傳訊息、快取和設定。保留 LINE 伺服器資料及另存的檔案。此操作無法復原。" :
          th ? "ลบข้อมูลเข้าสู่ระบบ คีย์ ประวัติ ข้อความที่รอส่ง แคช และการตั้งค่าทุกบัญชีในรุ่นนี้เท่านั้น ย้อนกลับไม่ได้" :
          "Permanently delete sign-ins, keys, history, pending sends, caches and settings for every local account in this channel. Files saved elsewhere and LINE server data stay intact.",
      });
      if (response !== 1 || resetting) return false;
      await ensureEngine();
      resetting = true;
      try {
        void toolSessions.stop("REVOKED");
        await requestEngine("jc.internal.reset", {}, 30000);
        releaseFiles();
        await stopEngine();
        await session.defaultSession.clearStorageData();
        await session.defaultSession.clearCache();
        for (const win of windows.values()) win.hide();
        eraseProfile();
        cleanResetRemainder(runtime);
        app.exit(0);
      } catch {
        dialog.showErrorBox("Liney JC", zh ? "重設未完成。請解鎖鑰匙圈並檢查檔案權限後重試。" : "Reset incomplete. Unlock the wallet and check file permissions before retrying.");
        app.exit(1);
      }
      return true;
    }
    case "save_file": {
      const suggested = sanitizeSuggestedName(args?.suggestedName || `liney-${Date.now()}.png`);
      const folder = resolveDownloadFolder({
        downloadsPath: app.getPath("downloads"),
        homePath: app.getPath("home"),
      });
      const options = {
        title: "Save file",
        defaultPath: uniqueDownloadPath(folder, suggested),
        properties: ["createDirectory", "showOverwriteConfirmation"],
      };
      const result = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { saved: false, canceled: true };
      const bytes = assertSaveSize(await savePayloadBytes(args, (url) => session.defaultSession.fetch(url)));
      await writeFile(result.filePath, bytes, { mode: 0o600 });
      return { saved: true, path: result.filePath };
    }
    case "updater_state":
      return updateInfo();
    case "preview_update":
      return updateAction(owner,args);
    case "open_path": {
      // A local viewer requires a real file. Use private tmpfs only for the
      // explicit open action and never accept a renderer-selected disk path.
      const token = args?.path;
      if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) throw new Error("Invalid attachment");
      if (statfsSync("/dev/shm").type !== 0x01021994) throw new Error("Private memory filesystem unavailable");
      const { name, bytes } = await requestEngine("jc.internal.file", { token });
      const filename = sanitizeSuggestedName(name);
      if (!filename || filename !== path.basename(filename) || /\.desktop$/i.test(filename))
        throw new Error("Unsupported attachment");
      const item = temporaryProfile(runtime, "/dev/shm");
      openFiles.add(item);
      const expire = () => { item.cleanup(); openFiles.delete(item); };
      try {
        watchTemporaryProfile(item);
        const target = path.join(path.dirname(item.stateDir), filename);
        await writeFile(target, bytes, { mode: 0o600, flag:"wx" });
        const failure = await shell.openPath(target);
        if (failure) throw new Error("Unable to open attachment");
        setTimeout(expire, 5 * 60_000).unref();
        return true;
      } catch (error) { expire(); throw error; }
    }
    case "set_close_to_tray": {      if (args.enabled) {
        // Never hide the only window unless Electron successfully created a
        // native tray icon. Electron selects the host integration for the
        // current OS/desktop; LINEY does not depend on a KDE-specific API.
        closeToTray = createTray();
      } else {
        closeToTray = false;
        destroyTray();
      }
      return { enabled: closeToTray };
    }
    case "set_autostart": {
      const enabled = Boolean(args.enabled);
      if (runtime.temporary || !bundled || process.env.LINEY_JC_TEST_ROOT) return { enabled: false };
      const autostartDir = path.join(path.dirname(runtime.configDir), "autostart");
      const autostartFile = path.join(autostartDir, path.basename(stateDir) + ".desktop");
      const managed=path.join(autostartDir,"io.github.jasonln0711.LineyJC.Preview.desktop");
      if(runtime.channel==="preview"&&lstatSync(managed,{throwIfNoEntry:false})?.isSymbolicLink()
        &&path.basename(readlinkSync(managed))===path.basename(managed)){
        if(enabled)return {enabled:true};
        unlinkSync(managed);
      }
      if (!enabled) {
        try { unlinkSync(autostartFile); } catch { /* already absent */ }
        return { enabled: false };
      }
      const target = String(process.env.APPIMAGE || process.execPath || "").trim();
      if (!target || !existsSync(target)) throw new Error("Liney executable path is unavailable for autostart");
      await mkdir(autostartDir, { recursive: true, mode: 0o700 });
      await writeFile(autostartFile, autostartEntry(target), { mode: 0o600 });
      return { enabled: true };
    }
    case "notify_message":
    case "notify_call": {
      // Clicking the toast focuses the main window
      // and delivers the chat/call target to the renderer. Dropping chatId /
      // messageId here used to make notification clicks a no-op on Electron.
      const isCall = command === "notify_call";
      const target = isCall
        ? { peer: String(args.peer || ""), callId: String(args.callId || "") }
        : { chatId: String(args.chatId || ""), messageId: String(args.messageId || "") };
      const hasTarget = Object.values(target).every((value) => value.length > 0 && value.length <= 256);
      const eventName = isCall ? "liney://call-notification-open" : "liney://notification-open";
      if (Notification.isSupported()) {
        const preview = await safeToPreview(privacy.status().enabled, powerMonitor.getSystemIdleState(300));
        const options = !preview ? {title:"Liney JC", body:isCall ? "Incoming call" : "New message"} : { title: String(args.title || "Liney JC").slice(0, 150), body: String(args.body || "").slice(0, 1000) };
        if (typeof args.sound === "boolean") options.silent = !args.sound;
        const avatarKey = String(args.avatarKey || "");
        if (preview && !isCall && /^[a-f0-9]{64}$/.test(avatarKey)) {
          if (avatars.has(avatarKey)) options.icon = avatars.get(avatarKey);
        }
        const toast = new Notification(options);
        if(!isCall&&hasTarget){
          const key=target.chatId+":"+target.messageId;
          if(recalledToasts.has(key))return null;
          messageToasts.set(key,toast);
          toast.once("close",()=>messageToasts.delete(key));
        }
        toast.on("click", () => {
          const win = windows.get("main");
          if (!win || win.isDestroyed()) return;
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          if (hasTarget) win.webContents.send("liney:desktop:event", { name: eventName, payload: target });
        });
        toast.show();
      }
      return null;
    }
    case "open_external_url": {
      const href=normalizeExternalUrl(args.url);
      await shell.openExternal(href);return null;
    }
    case "copy_image":
    case "copy_video": {
      const viewer = command === "copy_image" && owner === windows.get("image-viewer");
      if (!owner?.isFocused() || (!viewer && owner !== windows.get("main")) || historyLocked || suspended || resetting || switching)
        throw new Error("Media unavailable");
      return command === "copy_image" ? mediaClipboard.copyImage(args.data) : mediaClipboard.copyVideo(args);
    }
    case "read_clipboard_image": {
      const im=clipboard.readImage();
      if (im.isEmpty()) return {base64:"",mime:"image/png",filename:"clipboard.png"};
      return {base64:im.toPNG().toString("base64"),mime:"image/png",filename:"clipboard.png"};
    }
    case "notification_avatar_cached": {
      const key=String(args.key||"");
      if(!/^[a-f0-9]{64}$/.test(key)) return false;
      return avatars.has(key);
    }
    case "store_notification_avatar": {
      const key=String(args.key||"");const data=String(args.dataUrl||"");
      if(!/^[a-f0-9]{64}$/.test(key)||!/^data:image\/(?:png|jpeg|webp);base64,/.test(data)||data.length>4200000) throw new Error("Invalid avatar");
      const bytes=Buffer.from(data.slice(data.indexOf(",")+1),"base64");
      if(bytes.length>3100000) throw new Error("Avatar too large");
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return null;
      avatars.set(key, image.resize({width:96,height:96}));
      if (avatars.size > 128) avatars.delete(avatars.keys().next().value);
      return null;
    }
    case "start_call_tone":
    case "stop_call_tone":
      // TODO: port original native tone player. Never play fake call audio.
      return null;
    default:throw new Error("Unsupported desktop command: "+command);
  }
}
async function verifyNativeEditShortcuts(win) {
  let stage = "show-window";
  win.show();
  win.focus();
  stage = "snapshot-clipboard";
  const previousClipboard = await clipboard.read();
  const restorableClipboardItems = await Promise.all(previousClipboard
    .filter((item) => item.types.length > 0)
    .map(async (item) => {
      const entries = await Promise.all(item.types.map(async (type) => [type, await item.getType(type)]));
      return new ClipboardItem(Object.fromEntries(entries));
    }));
  resetEditActionCalls();
  const fieldId = "liney-native-edit-shortcut-smoke";
  stage = "find-electron-x11-window";
  const windowIds = execFileSync("xdotool", ["search", "--onlyvisible", "--pid", String(process.pid)], {
    encoding: "utf8",
    timeout: 3000,
  }).trim().split(/\s+/).filter(Boolean);
  if (windowIds.length === 0) throw new Error(`No visible X11 window found for Electron PID ${process.pid}`);
  const x11WindowId = windowIds[windowIds.length - 1];
  const x11WindowNames = windowIds.map((id) => ({
    id,
    name: execFileSync("xdotool", ["getwindowname", id], { encoding: "utf8", timeout: 3000 }).trim(),
  }));
  execFileSync("xdotool", ["windowraise", x11WindowId], { stdio: "ignore", timeout: 3000 });
  execFileSync("xdotool", ["windowfocus", "--sync", x11WindowId], { stdio: "ignore", timeout: 3000 });
  const focusedX11Window = execFileSync("xdotool", ["getwindowfocus"], { encoding: "utf8", timeout: 3000 }).trim();
  const beforeInputEvents = [];
  const beforeInputListener = (_event, input) => {
    if (input.type === "keyDown") beforeInputEvents.push({ key: input.key, code: input.code, control: input.control, meta: input.meta, shift: input.shift });
  };
  win.webContents.on("before-input-event", beforeInputListener);
  const sendChord = (key) => {
    // Send through X11 to the focused Electron window, like a physical keyboard.
    execFileSync("xdotool", ["key", "--clearmodifiers", `ctrl+${key.toLowerCase()}`], {
      stdio: "ignore",
      timeout: 3000,
    });
  };
  const fieldSelector = "document.getElementById(" + JSON.stringify(fieldId) + ")";
  const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const waitFor = async (read, predicate, attempts = 40) => {
    let latest;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      latest = await read();
      if (predicate(latest)) return latest;
      await delay(25);
    }
    return latest;
  };
  try {
    stage = "create-test-textarea";
    const createFieldScript = [
      "(() => {",
      "  const field = document.createElement('textarea');",
      "  field.id = " + JSON.stringify(fieldId) + ";",
      "  field.value = 'liney-native-edit-test';",
      "  field.setAttribute('aria-hidden', 'true');",
      "  field.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:40px;opacity:0.01;z-index:2147483647';",
      "  document.body.appendChild(field);",
      "  field.focus();",
      "  return { activeElementId: document.activeElement?.id, hasFocus: document.hasFocus() };",
      "})()",
    ].join("\n");
    await win.webContents.executeJavaScript(createFieldScript);

    stage = "focus-test-textarea";
    await win.webContents.executeJavaScript(fieldSelector + ".focus()");
    stage = "send-ctrl-a";
    sendChord("A");
    stage = "verify-ctrl-a";
    const selectionScript = "(() => { const field = " + fieldSelector + "; return field.selectionStart === 0 && field.selectionEnd === field.value.length; })()";
    const allSelected = await waitFor(
      () => win.webContents.executeJavaScript(selectionScript),
      Boolean,
    );

    stage = "send-ctrl-c";
    sendChord("C");
    stage = "wait-for-copy";
    const copiedText = await waitFor(() => clipboard.readText(), (value) => value === "liney-native-edit-test");
    const copied = copiedText === "liney-native-edit-test";
    const selectionAfterCopy = await win.webContents.executeJavaScript(
      "(() => { const field = " + fieldSelector + "; return { start: field.selectionStart, end: field.selectionEnd, value: field.value }; })()",
    );

    stage = "send-ctrl-x";
    sendChord("X");
    stage = "verify-ctrl-x";
    const cut = await waitFor(
      () => win.webContents.executeJavaScript(fieldSelector + ".value === ''"),
      Boolean,
    );

    stage = "write-paste-clipboard";
    await clipboard.writeText("liney-native-paste-test");
    stage = "send-ctrl-v";
    sendChord("V");
    stage = "verify-ctrl-v";
    const pasted = await waitFor(
      () => win.webContents.executeJavaScript(fieldSelector + ".value === 'liney-native-paste-test'"),
      Boolean,
    );

    const menuActionCalls = getEditActionCalls();
    const focusState = await win.webContents.executeJavaScript(
      "({ activeElementId: document.activeElement?.id, hasFocus: document.hasFocus() })",
    );
    return {
      selectAll: allSelected,
      copy: copied,
      copiedText: String(copiedText ?? ""),
      selectionAfterCopy,
      copyMenuAction: menuActionCalls.includes("copy"),
      cut,
      paste: pasted,
      menuActionCalls,
      x11WindowIds: windowIds,
      x11WindowNames,
      x11WindowId,
      focusedX11Window,
      beforeInputEvents,
      focusState,
    };
  } catch (error) {
    throw new Error("Native edit shortcut smoke failed at " + stage + ": " + (error?.stack || error));
  } finally {
    win.webContents.removeListener("before-input-event", beforeInputListener);
    try {
      await win.webContents.executeJavaScript(fieldSelector + "?.remove()");
    } finally {
      await clipboard.clear();
      if (restorableClipboardItems.length > 0) await clipboard.write(restorableClipboardItems);
    }
  }
}

app.whenReady().then(async()=>{
  if (!primaryInstance) return;
  const receipt=lastUpdate();
  if (bundled && runtime.channel==="preview" && !runtime.temporary && receipt?.status==="testing") {
    const database=path.join(stateDir,"liney.sqlite");
    if (!lstatSync(database,{throwIfNoEntry:false})?.isFile() || !statSync(database).size) {
      if (!headless) dialog.showErrorBox("Liney JC","Original database unavailable. Restore the profile before restarting.");
      app.exit(1);
      return;
    }
    if (!process.argv.includes("--jc-update-trial")) {
      // An interrupted switch can only return to the known compatible predecessor.
      try {
        execFileSync("/usr/bin/python3",["-I",path.join(process.resourcesPath,"updater/jc-switch.py"),"--recover",
          receipt.old,receipt.new,stateDir,runtime.configDir,"0","recovery"],{timeout:5000,stdio:"ignore"});
        app.relaunch({execPath:path.join(app.getPath("home"),".local/opt/liney-jc-current/liney-jc-preview")});
      } catch {
        if (!headless) dialog.showErrorBox("Liney JC","Update in progress or recovery unavailable. Please retry later.");
      }
      app.quit();
      return;
    }
  }
  if (!runtime.temporary) {
    try {
      const server=serveAutomation(stateDir,async params=>{
        if(historyLocked) throw Object.assign(Error("Locked"),{code:"JC_REJECTED"});
        const result=await requestEngine("jc.internal.agent",params);
        if(historyLocked) throw Error("Locked");
        return result;
      });
      automationServer = server;
      app.once("before-quit",()=>server.close());
    } catch { console.warn("Local automation requires a private profile"); }
  }
  if (headless) {
    let stopping=false;
    async function finish(code) {
      if (stopping) return;
      stopping=true;
      await stopEngine();
      app.exit(code);
    }
    process.once("SIGTERM",()=>void finish(0));
    process.once("SIGINT",()=>void finish(0));
    try {
      await ensureEngine();
      engine.once("exit",()=>{if (!stopping) void finish(1);});
      const state=await requestEngine("capabilities");
      console.log("Liney headless ready",state.storage.mode);
      if (state.storage.mode === "locked") {
        const retry=setInterval(async()=>{
          try {
            await requestEngine("auth.reconnect",{},120000);
            const next=await requestEngine("capabilities");
            if (next.storage.mode !== "locked") clearInterval(retry);
          } catch { /* Remain locked until the wallet becomes available. */ }
        },60000);
        retry.unref();
      }
    } catch { console.error("Liney headless startup failed"); await finish(1); }
    return;
  }
  installPermissions(session.defaultSession, devUrl);
  setInterval(() => { void privacy.check(); }, 5000).unref();
  // Keep standard Edit roles for native text controls; the menu bar remains hidden per window.
  installNativeEditMenu(Menu, { onQuit: quitApp });
  // Without a will-download handler Electron cancels renderer downloads, so
  // "Save image" from the viewer and editor silently did nothing. Write them
  // to the user's Downloads folder with a non-clobbering name.
  session.defaultSession.on("will-download", (_event, item) => {
    const suggested = String(item.getFilename() || `liney-${Date.now()}`);
    // Downloads and Save As must agree on the folder, and the confirmation
    // must name the path that was actually written (#73).
    const folder = resolveDownloadFolder({
      downloadsPath: app.getPath("downloads"),
      homePath: app.getPath("home"),
    });
    const target = uniqueDownloadPath(folder, suggested);
    item.setSavePath(target);
    item.once("done", (_doneEvent, state) => {
      broadcast("liney:desktop:event", { name: "liney:download:done", payload: { state, path: target } });
    });
  });
  protocol.handle("lineyapp",async request=>{
    const url=new URL(request.url);
    if(url.hostname!=="app")return new Response("Unknown app host",{status:403});
    let urlPath;
    try {urlPath=decodeURIComponent(url.pathname);}catch{return new Response("Invalid path",{status:400});}
    const filename=path.resolve(root,"dist","."+urlPath);
    const folder=path.resolve(root,"dist")+path.sep;
    if(filename!==path.resolve(root,"dist/index.html") && !filename.startsWith(folder))
      return new Response("Forbidden",{status:403});
    const response=await net.fetch(new URL("file://"+filename).toString());
    const headers=new Headers(response.headers);
    headers.set("X-Content-Type-Options","nosniff");
    headers.set("Referrer-Policy","no-referrer");
    // The document owns the renderer tree; subresources inherit the policy.
    if(filename===path.resolve(root,"dist/index.html"))
      headers.set("Content-Security-Policy",CONTENT_SECURITY_POLICY);
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  });
  // Locally cached chat videos. The engine writes <stateDir>/video-cache and
  // hands the renderer only an opaque token, never a filesystem path.
  protocol.handle("liney-media",(request)=>handleLineyMediaRequest({
    request,
    read:requestEngine,
  }));
  handleIpc("liney:engine:start",async(event)=>{
    if(switching) throw Error("Restart pending");
    await ensureEngine();
    if (process.argv.includes("--jc-update-trial") && windows.get("main")?.webContents===event.sender &&
        lastUpdate()?.new===appVersion && (await requestEngine("jc.internal.updateReady").catch(()=>false))) {
      await writeFile(path.join(runtime.configDir,"healthy"),String(process.pid),{mode:0o600});
    }
    return true;
  });
  handleIpc("liney:engine:request",async(_event,method,params,timeout)=>{
    if (typeof method !== "string" || method.startsWith("jc.internal.")) throw new Error("Private engine method");
    if (method.startsWith("session.")) {
      if (windows.get("main")?.webContents !== _event.sender) throw Error("Session unavailable");
      return toolSessions.request(method,params);
    }
    if (["auth.logout","history.clear","auth.reconnect","access.set","chat.set_hidden","group.leave",
      "friend.hide","friend.remove","friend.block","message.delete","message.unsend"].includes(method)
      || /^localhistory\.(clear|erase|delete|reset|purge)/.test(method)) void toolSessions.stop("REVOKED");
    if (method === "auth.logout") releaseFiles();
    if(method.startsWith("clients.") || method.startsWith("localhistory.") || method.startsWith("drafts.") ||
       ["preview.get","preview.media","access.set","chat.mark_read","chat.markRead"].includes(method) ||
       (method==="media.preview" && params?.fromPreview) ||
       (method==="message.send" && params?.draftRevision!==undefined)){
      const allowed=()=>!historyLocked && windows.get("main")?.webContents===_event.sender && powerMonitor.getSystemIdleState(300)!=="locked";
      if(!allowed())throw Error("Locked");
      await ensureEngine();
      if(!allowed())throw Error("Locked");
      const result=await requestEngine(method,params,timeout);
      if(!allowed())throw Error("Locked");
      return result;
    }
    await ensureEngine();
    return requestEngine(method,params,timeout);
  });
  handleIpc("liney:engine:stop",()=>stopEngine());
  handleIpc("liney:desktop:command",(event,command,args)=>runDesktopCommand(command,args,BrowserWindow.fromWebContents(event.sender)));
  handleIpc("liney:desktop:dialog",async(event,options={})=>{
    const owner=BrowserWindow.fromWebContents(event.sender);
    const opts={properties:options.multiple?["openFile","multiSelections"]:["openFile"]};
    if(options.directory) opts.properties=["openDirectory"];
    const result=await dialog.showOpenDialog(owner,opts);
    if(result.canceled)return null;
    return options.multiple?result.filePaths:result.filePaths[0]||null;
  });
  handleIpc("liney:desktop:window",async(_event,cmd,label,options)=>{
    if(cmd==="exists"){const existing=windows.get(label);return Boolean(existing&&!existing.isDestroyed());}
    if(cmd==="create"){if(windows.has(label))return true;createWindow(label,options);return true;}
    const win=windows.get(label);
    if(!win)return false;
    if(cmd==="show"){win.show();return true;}
    if(cmd==="focus"){win.focus();return true;}
    if(cmd==="close"){win.close();return true;}
    return false;
  });
  handleIpc("liney:desktop:emit",(_event,label,name,payload)=>{
    const win=windows.get(label);
    if(win&&!win.isDestroyed())win.webContents.send("liney:desktop:event",{name,payload});
    return Boolean(win);
  });
  if (process.env.LINEY_ELECTRON_TEST_NOENGINE !== "1") {
    // Don't start LINEJS without user action; the React UI starts it when ready.
  }
  createWindow();
  const main=windows.get("main");
  main.once("ready-to-show",()=>{
    try { enableUpdates(main); } catch { updateState.status="failed"; }
  });
});
app.on("second-instance",(_event,_argv,_workingDirectory,additionalData)=>{
  if (!primaryInstance || headless || _argv.includes("--jc-headless")) return;
  const win = windows.get("main");
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } else if (app.isReady()) {
    createWindow();
  }
  const incomingVersion = String(additionalData?.version ?? "").trim();
  if (incomingVersion && incomingVersion !== appVersion) {
    const details = {
      type: "info",
      buttons: ["OK"],
      defaultId: 0,
      message: `Liney JC ${appVersion} is already running`,
      detail: `This launch is Liney JC ${incomingVersion}. Quit the running app (Ctrl+Q or the tray menu) before starting the new build.`,
    };
    const owner = win && !win.isDestroyed() ? win : undefined;
    const shown = owner ? dialog.showMessageBox(owner, details) : dialog.showMessageBox(details);
    void shown.catch(() => {});
  }
});
app.on("window-all-closed",()=>{if(!closeToTray)app.quit();});
app.on("before-quit",()=>{void toolSessions.stop("REVOKED");releaseFiles();quitting=true;closeToTray=false;destroyTray();});
app.on("will-quit",()=>{if(engine)void stopEngine();});
if (runtime.temporary) {
  app.on("quit", () => {
    // Remove sensitive files promptly even if the desktop ends the watcher.
    for (const dir of [runtime.stateDir,runtime.configDir]) {
      try { rmSync(dir, {recursive:true,force:true}); }
      catch { console.error("Temporary profile cleanup incomplete"); }
    }
  });
}
