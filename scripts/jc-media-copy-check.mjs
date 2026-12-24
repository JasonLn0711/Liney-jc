// Run only through jc-chat-bench.sh --media-copy (disposable HOME, X11 and clipboard).
import { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, nativeImage, net, protocol, session } from "electron";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(process.argv[2]);
assert(process.env.HOME === process.env.XDG_RUNTIME_DIR && process.env.HOME?.startsWith("/tmp/"));
app.setPath("userData", process.env.HOME);
app.enableSandbox();
protocol.registerSchemesAsPrivileged(["lineyapp", "liney-media"].map(scheme => ({
  scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
})));

app.whenReady().then(async () => {
  const load = file => import(pathToFileURL(join(root, "electron", file + ".mjs")));
  const { installNativeEditShortcuts } = await load("edit-menu");
  const { installPermissions } = await load("permissions");
  const { CONTENT_SECURITY_POLICY } = await load("csp");
  const { handleLineyMediaRequest } = await load("media-protocol");
  const { createMediaClipboard } = await load("media-clipboard");
  installPermissions(session.defaultSession);
  session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*","ws://*/*","wss://*/*"]},(_,done)=>done({cancel:true}));
  protocol.handle("lineyapp", async request => {
    const url = new URL(request.url);
    const file = join(root, "dist", url.pathname);
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    if (url.pathname === "/index.html") headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    return new Response(response.body, {headers});
  });

  const pixels = Buffer.alloc(128 * 128 * 4, Buffer.from([120, 80, 40, 255]));
  pixels[0] = 10;
  const png = nativeImage.createFromBitmap(pixels, {width:128, height:128}).toPNG();
  const video = execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","testsrc2=size=640x360:rate=24",
    "-t","2","-an","-c:v","libx264","-preset","ultrafast","-crf","14","-movflags","frag_keyframe+empty_moov",
    "-f","mp4","pipe:1"], {maxBuffer: 8 * 1024 * 1024});
  assert(video.length > 262144);
  const token = "a".repeat(64);
  const read = async (method, args) => {
    assert.equal(args.token, token);
    if (method === "jc.internal.size") return video.length;
    assert.equal(method, "jc.internal.range");
    return video.subarray(args.start, args.start + args.length);
  };
  const files = createMediaClipboard({ clipboard, ClipboardItem, read });
  protocol.handle("liney-media", request => handleLineyMediaRequest({request, read}));
  const win = new BrowserWindow({width:1100, height:760, webPreferences:{
    preload:join(root,"electron/preload.cjs"), sandbox:true, contextIsolation:true, nodeIntegration:false,
  }});
  win.setMenu(null);
  const wc = win.webContents;
  installNativeEditShortcuts(wc, files.cancel);
  const chat = {id:"u"+"1".repeat(32), kind:"dm", name:"Fixture", lastMessageTime:Date.now()};
  const filename = "短 片 #1.mp4";
  const item = {id:"12345", src:"data:image/png;base64,"+png.toString("base64"), full:true};
  for (const name of ["start","stop"]) ipcMain.handle("liney:engine:"+name,()=>true);
  ipcMain.handle("liney:desktop:window",()=>false);
  ipcMain.handle("liney:desktop:emit",(_,label,name) => {
    if (name === "liney://image-viewer-ready") wc.send("liney:desktop:event",{
      name:"liney://image-gallery",payload:{items:[item],index:0,title:"Fixture",token:"fixture"},
    });
    return true;
  });
  ipcMain.handle("liney:desktop:command",(_,cmd,args) => cmd==="copy_video" ? files.copyVideo(args) : cmd==="copy_image" ? files.copyImage(args.data) : false);
  const sent = [];
  ipcMain.handle("liney:engine:request",(_,method,args) => {
    if (/^message\.(send|forward)|^media\.send/.test(method)) sent.push(method);
    switch(method) {
      case "ping": return {pong:true};
      case "capabilities": return {authenticated:true,storage:{mode:"wallet"},features:[]};
      case "profile.get": return {mid:"self",displayName:"Tester"};
      case "chats.list": case "chat.list": return [chat];
      case "message.history": return {messages:[],hasMore:false};
      case "message.list": return [
        {id:"12340",chatId:chat.id,kind:"dm",createdTime:new Date(2026,11,24,9,0).getTime(),status:"sent",contentType:2,filename},
        ...[1,2,3,4].map(i=>({id:String(12340+i),chatId:chat.id,kind:"dm",createdTime:new Date(2026,11,24,9,i).getTime(),
          status:"sent",isMine:i%2===0,contentType:0,text:"Row "+i})),
      ];
      case "preview.get": return {kind:"dm",scope:"all",unread:0,drafts:[],latest:Date.now(),
        messages:[1,2].map(contentType=>({id:String(contentType),contentType,createdTime:Date.now(),text:"",isMine:false}))};
      case "preview.media": return args.messageId==="1" ? {dataUrl:item.src} : {url:"liney-media://video/"+token};
      case "media.video": return {url:"liney-media://video/"+token};
      default: return [];
    }
  });

  const js = code => wc.executeJavaScript(code);
  async function wait(test, label) {
    for (let i=0; i<140; i++) { if (await test()) return; await delay(50); }
    throw Error("Missing " + label + " " + await js('document.querySelector(".media-copy-notice")?.textContent ?? ""'));
  }
  const until = code => wait(() => js(code), code);
  const click = async selector => {
    const {x,y} = await js('(() => {const el=document.querySelector('+JSON.stringify(selector)+');el.scrollIntoView({block:"center"});const b=el.getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()');
    for (const type of ["mouseDown","mouseUp"]) wc.sendInputEvent({type,x,y,button:"left",clickCount:1});
  };
  const copy = () => {
    for (const type of ["keyDown","keyUp"]) wc.sendInputEvent({type,keyCode:"C",modifiers:["control"]});
  };
  const page = "lineyapp://app/index.html";
  await win.loadURL(page+"?liney-view=image-viewer");
  await until('document.querySelector(".detached-image-main")?.ariaBusy==="false"');
  await js('document.querySelector(".detached-image-actions button:nth-child(3)").click()');
  async function checkImage(expected) {
    await clipboard.writeText("sentinel");
    copy();
    await wait(()=>clipboard.has("image/png"), "PNG");
    const image = await (await clipboard.read())[0].getType("image/png");
    const copied = nativeImage.createFromBuffer(Buffer.from(await image.arrayBuffer()));
    assert.deepEqual(copied.getSize(), {width:128, height:128});
    assert(copied.toBitmap().equals(expected), "PNG pixels changed");
    assert.equal(await clipboard.readText(), "");
  }
  await checkImage(pixels);
  await js('document.querySelector(".detached-image-actions button:nth-child(5)").click()');
  await until('document.querySelector(".image-editor-canvas")?.ariaBusy==="false"');
  await js('document.querySelector(".image-editor-canvas").getContext("2d").clearRect(0,0,1,1)');
  await checkImage(Buffer.from(pixels).fill(0,0,4));
  await win.loadURL(page);
  await until('!!document.querySelector(".chat-item")');
  await js('document.querySelector(".chat-item").click()');
  await until('!!document.querySelector("button.video-message")');
  // Exercise real Electron permissions. An HTTP test page with clipboard grants
  // cannot reproduce a release after transient user activation expires.
  const point = id => js(`(() => {
    const r=document.querySelector('[data-copy-id="${id}"] .bubble').getBoundingClientRect();
    return {x:Math.round(r.left+12),y:Math.round(r.top+r.height/2)};
  })()`);
  const mouse = (type,position) => wc.sendInputEvent({type,...position,button:"left",clickCount:1,
    modifiers:type==="mouseUp"?[]:["leftButtonDown"]});
  async function selectMessages(from, to) {
    mouse("mouseDown",await point(from));
    await until('document.querySelectorAll(".copy-selected").length===1');
    const end = await point(to);
    mouse("mouseMove",end);
    await until(`document.querySelectorAll(".copy-selected").length===${Math.abs(to-from)+1}`);
    return end;
  }
  await until(`document.querySelector('[data-copy-id="12344"] .bubble').getBoundingClientRect().bottom <= document.querySelector(".message-stage").getBoundingClientRect().bottom`);
  await clipboard.writeText("sentinel");
  const cancelled = await selectMessages(12341,12344);
  for (const type of ["keyDown","keyUp"]) wc.sendInputEvent({type,keyCode:"Escape"});
  mouse("mouseUp",cancelled);
  await until('!document.querySelector(".copy-selected")');
  const end = await selectMessages(12344,12341);
  await until('!navigator.userActivation.isActive');
  assert.equal(await js('document.querySelectorAll(".copy-selected").length'),4);
  assert.equal(await clipboard.readText(), "sentinel");
  mouse("mouseUp",end);
  await until('!document.querySelector(".copy-selected") && !!document.querySelector(".copy-notice")');
  const expected = [1,2,3,4].map(i=>`[2026-12-24 09:0${i}] ${i%2?"Fixture":"Tester"}: Row ${i}`).join("\n");
  assert.equal(await clipboard.readText(),expected,"slow reverse drag must copy the full transcript in chat order");
  assert.equal(await js('document.querySelector(".copy-notice")?.textContent'),"Copied · 4");
  console.log("DRAG_COPY_OK", "Escape, expired activation, four ordered messages");
  await click("button.video-message");
  await until('document.activeElement?.tagName==="VIDEO" && document.activeElement.videoWidth===640');
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  let previous;
  for (const pause of [false, true]) {
    await js(pause ? 'document.activeElement.pause()' : 'document.activeElement.play()');
    copy();
    await wait(async () => {
      if (!await clipboard.has("text/uri-list")) return false;
      const first = (await clipboard.read())[0];
      const uri = (await first.getType("text/uri-list")).text();
      const path = fileURLToPath(await uri);
      if (previous === path) return false;
      const gnome = await first.getType('electron application/osclipboard;format="x-special/gnome-copied-files"');
      assert.equal(await gnome.text(), "copy\n" + await uri);
      assert(path.endsWith("/"+filename));
      assert.equal(statSync(path).mode & 0o777, 0o600);
      assert.equal(digest(readFileSync(path)), digest(video));
      if (previous) assert(!existsSync(previous));
      previous = path;
      return true;
    }, "complete video file");
  }
  files.clear();
  assert(!existsSync(previous));
  await js('document.querySelector(".composer-area textarea").focus()');
  await wc.insertText("CONTROL_TEXT");
  await js('document.querySelector(".composer-area textarea").select()');
  copy();
  await wait(async () => (await clipboard.readText()) === "CONTROL_TEXT", "native text copy");
  await js('document.querySelector(".peek-open").click()');
  await until('document.querySelector(".room-preview .peek-media img")?.naturalWidth===128');
  await click(".room-preview .peek-media button[data-copy-image]");
  await until('document.activeElement?.getAttribute("aria-expanded")==="true"');
  await checkImage(pixels);
  await until('document.querySelector(".room-preview video")?.videoWidth===640');
  await click(".room-preview video");
  await until('document.activeElement===document.querySelector(".room-preview video")');
  copy();
  await wait(()=>clipboard.has("text/uri-list"), "room video");
  const roomPath = fileURLToPath(await (await (await clipboard.read())[0].getType("text/uri-list")).text());
  assert(readFileSync(roomPath).equals(video));
  files.clear();
  assert.deepEqual(sent, []);
  console.log("MEDIA_COPY_OK", "128x128 PNG, zoom, edits, room", video.length, digest(video), "playing, paused, cleanup, text, no sends");
  app.exit(0);
}).catch(error => { console.error(error.stack); app.exit(1); });
