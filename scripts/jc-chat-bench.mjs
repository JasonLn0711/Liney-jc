// Run only under the disposable wrapper. The real React build and preload
// talk to an in-process synthetic transport; no engine or LINE network access.
import { app, BrowserWindow, ipcMain, session, clipboard } from "electron";
import { join, resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const root = resolve(process.argv[2] || ".");
const temp = mkdtempSync(join(tmpdir(), "jc-render-"));
app.setPath("userData", temp);
app.enableSandbox();
app.on("quit", () => rmSync(temp, {recursive:true,force:true}));
const actions = process.argv.includes("--actions");
const time = Date.now();
const chats = Array.from({length: 20}, (_,i) => ({
  id:"u" + String(i+1).padStart(32,"0"), name:"Room" + (100+i), kind:"dm", lastMessageTime:time-i, preview:"synthetic",
}));
if (actions) {
  Object.assign(chats[2], { name: "Rin", pinned: true, unread: 7 });
  Object.assign(chats[3], { name: "Tao", unread: 133 });
  Object.assign(chats[4], { name: "Mei" });
  Object.assign(chats[5], { id: "c" + "5".repeat(32), name: "Hiking Group", kind: "group", memberCount: 5, unread: 12 });
}
const actionTime = i => {
  const date = new Date(time);
  date.setDate(date.getDate() - 1);
  if (i < 97) return date.setHours(0, 0, 0, i);
  return date.setHours([9, 13, 23][i-97], [5, 15, 59][i-97], 0, 0);
};
const message = (chat, i) => ({chatId:chat.id, kind:chat.kind, id:String(1000000+i+chats.indexOf(chat)*1000),
  text:chat.name+" text "+i, createdTime:actions && i<100 ? actionTime(i) : time+i*1000, status:"sent", isMine:actions && i % 2 === 0});
const requests = new Set();
const measure = async (checkActions) => {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const wait = async (read,what) => {
    const start = performance.now();
    while (!read()) {
      if(performance.now()-start>4000) throw new Error("Missing "+what);
      await frame();
    }
    await frame();
  };
  const results = {};
  const find = selector => document.querySelector(selector);
  const has = text => Array.from(document.querySelectorAll(".message-row")).some(el=>el.textContent.includes(text));
  const room = name => Array.from(document.querySelectorAll(".chat-item")).find(el=>el.textContent.includes(name));
  await wait(()=>room("Room101"), "synthetic chats");
  room("Room100").click();
  await wait(()=>has("Room100 text"),"first room");
  await new Promise(resolve => setTimeout(resolve,400));
  if (checkActions) {
    const shortcuts = [...document.querySelectorAll(".recent-chats button")];
    if (shortcuts.map(el => el.title.split(" · ")[0]).join() !== "Mei,Rin,Tao,Hiking Group" || room("Rin") || room("Hiking Group") || !room("Room106")
      || shortcuts.map(el=>el.querySelector(".unread-badge")?.textContent).join() !== ",7,99+,12") throw Error("Wrong recent chats");
    const times = [...document.querySelectorAll(".message-meta time")].map(el=>el.innerText);
    if (times.slice(-4).join() !== "00:00,09:05,13:15,23:59" || times.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))
      throw Error("Incorrect message times "+times.slice(-5));
    results.times=times.slice(-4);
    const download=find('.history-download[title="Download chat history"]');
    if(!download?.querySelector("svg")) throw Error("Missing download icon");
    await move(download);
    download.click();
    await wait(()=>find(".history-dialog[open]"),"history warning");
    if(!find(".history-dialog").innerText.includes("unencrypted")) throw Error("Missing plaintext warning");
    await move(find(".history-dialog footer button:last-child"));
    find(".history-dialog footer button:last-child").click();
    await wait(()=>find(".history-dialog [role=status]").innerText.includes("Saved 102 messages"), "download all pages");
    results.history=find(".history-dialog [role=status]").innerText;
    find(".history-dialog footer button").click();
    const field = find(".composer-area textarea");
    async function move(el) {
      const r = el.getBoundingClientRect();
      const x = Math.round(r.left+r.width/2), y = Math.round(r.top+r.height/2);
      await window.lineyDesktop.invoke("move",{x,y});
      await wait(()=>el.matches(":hover"), "hover "+el.className+" "+x+","+y);
      if (!el.contains(document.elementFromPoint(x,y))) throw Error("Covered "+el.className);
    };
    for (const side of ["mine","theirs"]) {
      const row = [...document.querySelectorAll(".message-row."+side)].reverse().find(el=>{
        const r=el.getBoundingClientRect();
        return r.top>150 && r.bottom<innerHeight-180;
      });
      if (!row) throw Error("No visible "+side+" message");
      await move(find(".conversation-composer"));
      const tools=row.querySelector(".message-tools");
      if(getComputedStyle(tools).pointerEvents!=="none") throw Error("Exposed inactive actions");
      await move(row.querySelector(".bubble"));
      const labels = ["Reactions","Reply","Forward","Copy"];
      if (side==="mine") labels.push("Unsend message");
      if (tools.querySelector('[title="Delete for me"],.lucide-trash') ||
          !!tools.querySelector('[title="Unsend message"]') !== (side==="mine")) throw Error("Wrong shortcuts "+side);
      for (const label of labels) {
        const button=tools.querySelector('button[title="'+label+'"]');
        if (!button?.querySelector("svg")) throw Error("Missing icon "+label);
        await move(button);
      }
      results[side]=labels;
      const theme = document.documentElement.dataset.theme;
      for (const mode of ["light","dark"]) {
        document.documentElement.dataset.theme=mode;
        const colors=["Reply","Forward"].map(label=>getComputedStyle(tools.querySelector('button[title="'+label+'"] svg')).color);
        if(colors[0]===colors[1]) throw Error("Indistinguishable action colors in "+mode);
        results[mode]=[...colors,getComputedStyle(tools).backgroundColor];
      }
      document.documentElement.dataset.theme=theme;
      const click = label=>tools.querySelector('button[title="'+label+'"]').click();
      click("Copy");
      await wait(()=>find(".copy-notice")?.textContent==="Copied","copy feedback");
      if (await window.lineyDesktop.invoke("check_copy") !== row.querySelector(".bubble").innerText) throw Error("Wrong clipboard text");
      let prompt="";
      window.confirm = text=>{prompt=text;return false;};
      if (side==="mine") {
        click("Unsend message");
        if(!prompt.includes("everyone") || !row.isConnected) throw Error("Unsend confirmation");
        window.confirm=()=>true;
        click("Unsend message");
        continue;
      }
      click("Reactions");
      await wait(()=>find(".reaction-choice"),"reaction picker");
      const icons=[...document.querySelectorAll(".reaction-choice")].slice(1).map(el=>el.firstChild.textContent);
      if(icons.join("")!=="👍❤️😂🤩😢😮") throw Error("Reaction choices "+icons);
      find('.reaction-choice[title="Love"]').click();
      await wait(()=>row.querySelector(".reaction-pill.active")?.innerText.includes("❤️"),"reaction pill");
      results.reaction=row.querySelector(".reaction-pill.active").innerText;
      click("Forward");
      await wait(()=>find(".forward-modal"),"forward dialog");
      find(".forward-header button").click();
      await wait(()=>!find(".forward-modal"),"close forward dialog");
      tools.querySelector(".message-action-trigger").click();
      await wait(()=>find('.message-action-menu [title="Delete for me"]'), "local deletion menu");
      const localDelete=find('.message-action-menu [title="Delete for me"]');
      if(localDelete.querySelector("svg")) throw Error("Unexpected delete icon");
      localDelete.click();
      if(!prompt || !row.isConnected) throw Error("Delete confirmation");
      click("Reply");
      await wait(()=>find(".reply-composer-bar") && document.activeElement===field,"reply focus");
      if(!find(".reply-composer-bar").innerText.includes(row.querySelector(".bubble").innerText)) throw Error("Wrong reply");
      document.execCommand("insertText",false,"draft");
      await wait(()=>field.value==="draft","typing after reply");
      results.reply=field.value;
    }
    await window.lineyDesktop.invoke("reply_fixture");
    await wait(()=>find(".reply-reference")?.innerText.includes("Room100 text 98"), "incoming quote");
    const quote = find(".reply-reference");
    if (!quote.innerText.includes("You")) throw Error("Wrong original author");
    await wait(()=>find('[data-copy-id="1000098"] .reaction-pill:not(.active)'),"incoming reaction");
    const peer = find('[data-copy-id="1000098"] .reaction-pill:not(.active)');
    if (!peer?.innerText.includes("😂") || !peer.innerText.includes("3")) throw Error("Wrong incoming reaction");
    await wait(()=>find('[data-copy-id="1000099"] .reaction-pill:not(.active)')?.innerText.includes("❤️"), "reaction on peer message");
    quote.click();
    await wait(()=>find('[data-copy-id="1000098"] .notification-target'), "reply jump");
    await window.lineyDesktop.invoke("older_reply_fixture");
    await wait(()=>find('[data-copy-id="1000103"] .reply-reference'), "older quote");
    find('[data-copy-id="1000103"] .reply-reference').click();
    await wait(()=>find('[data-copy-id="999998"] .notification-target'), "last history page");
    shortcuts[3].click();
    await wait(()=>has("Hiking Group text") && shortcuts[3].hasAttribute("aria-current"),"fourth shortcut opens a group");
    shortcuts[1].click();
    await wait(()=>has("Rin text") && shortcuts[1].hasAttribute("aria-current"),"shortcut selection");
    const search = find(".chat-list-panel .search-box input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(search,"Rin");
    search.dispatchEvent(new InputEvent("input",{bubbles:true}));
    await wait(()=>!find(".recent-chats") && room("Rin")?.querySelector(".pin-icon"), "preserved pin in search");
    results.incomingQuote = results.peerReaction = results.recentChats = true;
    return results;
  }
  let start = performance.now();
  room("Room101").click();
  await wait(()=>has("Room101 text"),"switch");
  results.switchMs = Math.round(performance.now()-start);
  const field = find(".composer-area textarea");
  field.focus();
  start=performance.now();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(field,"早安 JC");
  field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:"早安 JC"}));
  await wait(()=>find(".send-button.enabled"),"composer");
  results.inputMs=Math.round(performance.now()-start);
  start=performance.now();
  find(".send-button.enabled").click();
  await wait(()=>has("早安 JC"),"local echo");
  results.sendMs=Math.round(performance.now()-start);
  start=performance.now();
  await window.lineyDesktop.invoke("inject");
  await wait(()=>has("Room101 text 101"),"incoming");
  results.receiveMs=Math.round(performance.now()-start);
  let view = find(".message-row");
  while(view && view.scrollHeight <= view.clientHeight+50) view = view.parentElement;
  if(!view) throw new Error("Missing scroll container");
  const original = view.scrollTop;
  start=performance.now();
  for (let i=0;i<60;i++) { view.scrollTop -= 10; await frame(); }
  results.fps=Math.round(60000/(performance.now()-start));
  results.scrolledPx=Math.round(original-view.scrollTop);
  if(results.scrolledPx<100) throw new Error("Did not scroll");
  return results;
};
app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*","ws://*/*","wss://*/*"]},(_d,done)=>done({cancel:true}));
  const win = new BrowserWindow({width:1190,height:780,webPreferences:{preload:join(root,"electron/preload.cjs"), sandbox:true,contextIsolation:true,nodeIntegration:false}});
  for (const name of ["start","stop"]) ipcMain.handle("liney:engine:"+name,()=>true);
  for (const name of ["window","emit"]) ipcMain.handle("liney:desktop:"+name,()=>false);
  ipcMain.handle("liney:desktop:command",(_,cmd,args)=>{
    if(actions && cmd==="save_file") {
      const history=new TextDecoder().decode(args.data);
      if(!args.suggestedName.endsWith(".txt") || !history.startsWith("Room100\n") ||
         !history.includes("Older fixture") || !history.includes("23:59] Room100: Room100 text 99") ||
         history.indexOf("Older fixture")>history.indexOf("Room100 text 0")) throw Error("Bad history export");
      return {saved:true};
    }
    if(actions && cmd==="check_copy") return clipboard.readText();
    if(actions && cmd==="move") win.webContents.sendInputEvent({type:"mouseMove",x:args.x,y:args.y});
    if(actions && cmd==="reply_fixture") {
      win.webContents.send("liney:engine:event",{type:"event.message",payload:{source:"talk",
        message:{...message(chats[0],101),replyToId:"1000098"}}});
      win.webContents.send("liney:engine:event",{type:"event.message.reaction",payload:{source:"talk",
        chatId:chats[0].id,messageId:"1000098",reactions:[{type:4,count:3}]}});
      win.webContents.send("liney:engine:event",{type:"event.message.reaction",payload:{source:"talk",
        chatId:chats[0].id,messageId:"1000099",reactions:[{type:3,count:1}]}});
    }
    if(actions && cmd==="older_reply_fixture") {
      win.webContents.send("liney:engine:event",{type:"event.message",payload:{source:"talk",
        message:{...message(chats[0],103),replyToId:"999998"}}});
    }
    if(cmd==="inject") win.webContents.send("liney:engine:event",{type:"event.message",message:message(chats[1],101)});
    return {};
  });
  const reactions=[], unsent=[];
  ipcMain.handle("liney:engine:request",(_,method,params)=>{
    requests.add(method);
    if(method==="message.unsend") unsent.push(params.messageId);
    if(method==="message.react") {
      reactions.push(params.reaction);
      win.webContents.send("liney:engine:event", {type:"event.message.reaction",source:"talk",
        chatId:params.chatId,messageId:params.messageId,reactions:[{type:params.reaction,count:1,mine:true}]});
    }
    switch(method){
      case "ping": return {pong:true};
      case "capabilities": return {authenticated:true,storage:{mode:"wallet"},features:[]};
      case "profile.get": return {mid:"self",displayName:"Fixture"};
      case "chats.list": case "chat.list": return chats;
      case "chat.recent_sent": return actions ? [4,2,3,5,6].map((index,i)=>({
        id:chats[index].id,total:33-i,expiresAt:time+60000,
      })) : [];
      case "message.history": {
        if (!actions || params.chatId!==chats[0].id) return {messages:[], hasMore:false};
        const first=params.beforeMessageId==="1000000";
        return {messages:[{...message(chats[0],1),id:first?"999999":"999998",text:"Older fixture",
          createdTime:params.beforeCreatedTime-1000}],hasMore:first};
      }
      case "message.list": return Array.from({length:100},(_,i)=>message(chats.find(c=>c.id===params.chatId)||chats[0],i));
      default: return [];
    }
  });
  try {
    await win.loadFile(join(root,"dist/index.html"));
    console.log("JC_CHAT="+JSON.stringify(await win.webContents.executeJavaScript("("+measure.toString()+")("+actions+")")));
    if(actions && (reactions.join()!=="3" || unsent.length!==1 || Number(unsent[0])%2!==0 || requests.has("message.delete_for_me"))) throw Error("Unexpected action RPC");
    app.exit(0);
  } catch (error) {
    console.error(String(error),[...requests]);
    app.exit(1);
  }
});
