// Invoked on the disposable wallet smoke-test bus only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { handleLineyMediaRequest } from "../electron/media-protocol.mjs";
const home = process.env.HOME;
assert(home && home === process.env.XDG_RUNTIME_DIR && process.env.XDG_DATA_HOME === join(home,"data"));
const stateDir = mkdtempSync(join(home,"media-test-"));
const credentialNamespace = "liney-jc-stream-" + randomBytes(8).toString("hex");
const hash = key => createHash("sha256").update(key).digest("hex");
const token = hash("default:talk:222");
const video = randomBytes(1024 * 1024 + 17);
const preview = join(stateDir, "video-cache", token + ".mp4");
const attachment = join(stateDir, "file-cache", token);
const file = Buffer.from("synthetic attachment bytes");
const name = Buffer.from("文件.txt");
const header = Buffer.alloc(4);
header.writeUInt32BE(name.length);
for (const d of ["video-cache", "file-cache"]) mkdirSync(join(stateDir, d), {mode:0o700});
writeFileSync(join(stateDir, "auth.json"), JSON.stringify({accessToken:"synthetic-offline-only"}), {mode:0o600});
writeFileSync(preview,video);
writeFileSync(attachment,Buffer.concat([header,name,file]));
mkdirSync(join(stateDir,"media"), {mode:0o700});
const imagePath = join(stateDir,"media",hash("talk:111")+".preview");
const image = randomBytes(256);
writeFileSync(imagePath,image);
execFileSync("bun",["-e",`
  import { LineyDatabase } from "./engine/database";
  const db=new LineyDatabase(process.env.STATE+"/liney.sqlite");
  db.upsertChat("default",{id:"room",kind:"dm",name:"Fixture",lastMessageTime:999,unread:4});
  for(const [id,contentType] of [["111",1],["222",2],["333",7],["444",0],["555",1],["666",1]]) {
    db.upsertMessage("default",{id,contentType,chatId:"room",kind:"dm",createdTime:+id,
      text:"Hi (ok)",isMine:false,unsent:id==="555",raw:{contentMetadata:{STKID:"123",
        REPLACE:{sticon:{resources:[{S:3,E:7,productId:"123",sticonId:"001"}]}}}}});
  }
  db.upsertMessage("default",{id:"777",chatId:"friend",kind:"dm",createdTime:Date.now(),isMine:true,text:"hello"});
  db.hideMessageForMe("default","room","dm","666");
  db.saveMedia("default","talk:111",process.env.IMAGE,"image/png",256);
  if(db.preview("default","room").messages.some(m=>"emoji" in m || "stickerUrl" in m)) throw Error();
  db.close();
`],{env:{...process.env,STATE:stateDir,IMAGE:imagePath}});
const engine = new Worker(resolve("electron/dist/engine.mjs"), {
  workerData: {stateDir, credentialNamespace, configDir: join(stateDir,"config")},
  env: {...process.env,LINEY_DISABLE_AUTO_RESTORE:"1",LINEY_DISABLE_CALLS:"1",
    LINEY_JC_WALLET_BINARY:resolve("electron/native/jc-wallet")},
});
const read = (method, params) => new Promise((resolve,reject) => {
  const id=randomUUID();
  const timer=setTimeout(()=>{engine.off("message",onMessage);reject(new Error("Engine timeout"));},10000);
  function onMessage(message) {
    if(message.id!==id) return;
    clearTimeout(timer);
    engine.off("message",onMessage);
    if(message.ok) resolve(message.result);
    else reject(new Error("Request rejected"));
  }
  engine.on("message",onMessage);
  engine.postMessage({id,version:1,method,params});
});
const stream = range => handleLineyMediaRequest({
  request:new Request("liney-media://video/"+token,{headers:range?{range}:{}}),read,
});
try {
  assert((await read("ping",{})).pong);
  assert(!readFileSync(preview).includes(video.subarray(0,100)));
  assert(!readFileSync(attachment).includes(file));
  assert.deepEqual(await read("forward.frequent",{ids:["room","friend"]}),["friend"]);
  await assert.rejects(read("forward.frequent",{ids:[null]}));
  const room = () => read("preview.get",{chatId:"room"});
  const {messages}=await room();
  assert(messages.find(m=>m.id==="333").stickerUrl.includes("/123/"));
  assert.equal(messages.find(m=>m.id==="444").emoji[0].start,3);
  assert(!messages.some(m=>"raw" in m || m.id==="666"));
  const media = (messageId,chatId="room") => read("preview.media",{chatId,messageId});
  assert.equal((await media("111")).dataUrl,"data:image/png;base64,"+image.toString("base64"));
  assert.equal((await media("222")).url,"liney-media://video/"+token);
  await assert.rejects(media("111","another"));
  for(const id of ["333","555","666"]) await assert.rejects(media(id));
  assert.equal((await room()).unread,4);
  const whole=await stream();
  assert.equal(whole.status,200);
  assert(Buffer.from(await whole.arrayBuffer()).equals(video));
  const partial=await stream("bytes=262140-524291");
  assert.equal(partial.status,206);
  assert(Buffer.from(await partial.arrayBuffer()).equals(video.subarray(262140,524292)));
  const saved=await read("jc.internal.file",{token});
  assert(Buffer.from(saved.bytes).equals(file) && saved.name===name.toString());
  await assert.rejects(read("jc.internal.range",{token,start:0,length:300000}));
  await read("auth.logout",{});
  assert.equal((await stream()).status,404);
  await assert.rejects(read("jc.internal.file",{token}));
  await read("jc.internal.reset",{});
  console.log("JC Worker validated full video, multi-chunk seek, attachment, range bound and logout");
} finally { await engine.terminate(); }
