import {execFileSync} from "node:child_process";
import { createServer } from "vite";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 780 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) =>
    route.request().url().startsWith(server.resolvedUrls.local[0]) ? route.continue() : route.abort(),
  );
  const clip=execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=size=240x136:rate=8","-t","1","-c:v","libvpx","-f","webm","pipe:1"]).toString("base64");
  await page.route("https://stickershop.line-scdn.net/**",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><circle cx="48" cy="48" r="44" fill="#ffcf50"/><path d="M29 35h6m26 0h6M26 55Q48 82 70 55" fill="none" stroke="#603315" stroke-width="7" stroke-linecap="round"/></svg>'}));
  await page.addInitScript((clip) => {
    const guide=location.search.includes("guide");
    const lang=new URLSearchParams(location.search).get("fixture");
    localStorage.setItem("liney.settings", JSON.stringify({ language: guide ? "en" : lang||"zh-TW" }));
    const photo="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#bde4fc"/><circle cx="210" cy="60" r="34" fill="#ffe682"/><path fill="#487374" d="M0 127L95 42L260 180H0Z"/><path fill="#24816f" d="M0 172L215 89L320 143V180H0Z"/></svg>');
    const messages = Array.from({ length: 14 }, (_, i) => ({
      id: String(100 + i),
      text: i === 13 ? "可以在週五前確認會議資料嗎？" : "討論事項 " + (i + 1),
      createdTime: 1700000000000 + i * 60000,
      senderName: "小晴",
    }));
    messages[11] = { ...messages[11], unsent: true, text: "" };
    if(lang)messages.splice(0,messages.length,...[
      {text:"圖片",contentType:0},
      {text:"Hi 👋 (smile)!",contentType:0,emoji:[{start:6,end:13,productId:"123",sticonId:"001",resourceType:"STATIC"}]},
      {text:"สติกเกอร์",contentType:7,stickerUrl:"https://stickershop.line-scdn.net/stickershop/v1/sticker/123/android/sticker.png"},
      {text:"รูปภาพ",contentType:1},
      {text:"วิดีโอ",contentType:2},
      {text:"Sam เข้าร่วมกลุ่ม",contentType:18},
      {text:"รูปภาพ",contentType:1},
      {text:"วิดีโอ",contentType:2},
      {text:"ข้อความเข้ารหัส — ไม่สามารถถอดรหัสได้",contentType:0,placeholder:true},
      {text:"สติกเกอร์",contentType:7}
    ].map((m,i)=>({...messages[i],...m})));
    const key = { id: "111", chatId: "u-test" };
    const policy = {
      all: true,
      rooms: {},
      enabled: true,
      days: 0,
      count: 1,
      bytes: 0,
      textBytes: 36,
      media: false,
      cap: 1073741824,
    };
    const history = {
      ...key,
      sender: "小晴",
      sent: messages.at(-3).createdTime,
      firstAt: messages.at(-3).createdTime + 1,
      recalled: messages.at(-3).createdTime + 6000,
      versions: [
        { observed: 3, body: "週五下午三點，圖書館二樓。" },
        { observed: 2, body: "原定下午兩點，圖書館三樓。" },
      ],
      files: [],
    };
    const chat = {
      id: "u-test",
      kind: "dm",
      name: "讀書會",
      unread: 2,
      lastMessageTime: messages.at(-1).createdTime,
      preview: messages.at(-1).text,
    };
    const actions=location.search.includes("actions");
    if(actions) messages[12].isMine=true;
    const friends=["Avery","Blair","Casey","Dana","Emil","Finn","Gina","Bot"].map((name,i)=>({
      ...chat,id:"user"+i,name,lastMessageTime:chat.lastMessageTime-i*60000-60000,
      isOfficialAccount:i===7,avatarUrl:i===6?undefined:"https://stickershop.line-scdn.net/avatar/"+i,
    }));
    if(guide) {
      Object.assign(chat,{name:"Avery",unread:0});
      messages.splice(0,14,...["Is Friday still good for you?", "Yes. How about 3 pm?",
        "Perfect. Let’s meet at the library.", "I’ll bring the notes."].map((text,i)=>({
          id:String(110+i),text,isMine:i%2===1,senderName:i%2?"Alex":"Avery",
          createdTime:new Date(2026,11,16,14,8+i).getTime(),
        })));
      friends.forEach((friend,i)=>{friend.name=["Morgan","Blair","Casey","Dana","Emil","Finn","Gina","Studio"][i];friend.avatarUrl=undefined;});
    }
    window.calls = [];
    const sessionEvent=(phase,more={})=>window.inject({type:"event.session",payload:{
      viewId:window.task.viewId, generation:"test",purpose:window.task.purpose,phase,remainingMs:60000,...more}});
    window.sessionEvent=sessionEvent;
    window.lineyDesktop = {
      start: async () => true,
      stop: async () => {},
      onEngine: (fn) => {
        window.inject = fn;
        return () => {};
      },
      onEvent: () => () => {},
      window: async () => true,
      invoke: async key => key === "updater_state" ? {arch:"arm64",jcVersion:"1.13.0",tools:"listening"} : {},
      request: async (method, p) => {
        window.calls.push({ method, p:method==="session.confirm"?{language:p.language}:p });
        switch (method) {
          case "session.prepare": {
            window.task=p;
            const result={name:chat.name,purpose:p.purpose,generation:"test",phase:"prepared",remainingMs:120000};
            if(p.purpose==="image"){
              const canvas=document.createElement("canvas");
              canvas.width=240;canvas.height=120;
              const ctx=canvas.getContext("2d");
              ctx.fillStyle="#204e54";ctx.fillRect(0,0,240,120);
              ctx.fillStyle="#fff";ctx.font="bold 24px sans-serif";ctx.fillText("Test PNG",50,70);
              const data=canvas.toDataURL().split(",")[1];
              return {...result,image:{data,width:240,height:120,size:atob(data).length}};
            }
            return result;
          }
          case "session.arm": sessionEvent("armed");return true;
          case "session.confirm": {
            if(p.code!=="000321")return false;
            sessionEvent("confirming");
            sessionEvent(window.task.purpose==="watch"?"watching":"ready",{remainingMs:30000,delivered:0});
            return true;
          }
          case "session.stop":sessionEvent("closed",{reason:"STOPPED"});return true;
          case "localhistory.impact":
            return { count: 0 };
          case "preview.media":
            return p.messageId==="103"?{dataUrl:photo}:p.messageId==="104"?{url:"data:video/webm;base64,"+clip}:{};
          case "media.preview":
            if(p.verifySource)return {dataUrl:photo,ticket:"verified"};
            if(!window.retry){window.retry=true;throw Error("Offline");}
            return {dataUrl:photo};
          case "media.video":return {url:"data:video/webm;base64,"+clip};
          case "localhistory.status":
            return ["111"];
          case "localhistory.settings":
            return policy;
          case "localhistory.get":
            return history;
          case "localhistory.search":
            return [{ ...history, hit: p.query === "兩點" ? 2 : 3, versions: 2 }];
          case "capabilities":
            return { authenticated: true, storage: { mode: "wallet" } };
          case "profile.get":
            return { displayName: guide ? "Alex" : "Test" };
          case "openchat.list": return location.search.includes("square") ? [{...chat,kind:"openchat",id:"m-square",name:"Test Square"}] : [];
          case "chats.list":
            return actions ? [chat,...friends] : [chat];
          case "friends.list":return actions ? [chat,...friends] : [];
          case "message.forward":return {results:p.targets.map(t=>({chatId:t.chatId,ok:true}))};
          case "forward.frequent":return ["user4","user2","user3","user5","user1"];
          case "messages.list":
          case "message.list":
            return messages;
          case "drafts.rooms":
            return [chat.id];
          case "clients.list":
            return {profile:"demo",clients:window.agents||[],rooms:[{id:"A",name:"Avery",kind:"dm"},{id:"B",name:"Book club",kind:"group"}]};
          case "clients.create":
          case "clients.update":
            window.agents=[{...p,id:"sample",revision:"r1"}];
            return p.id?{updated:true}:{token:"sample-only"};
          case "clients.revoke":
            window.agents=[];
            return {revoked:true};
          case "clients.rotate":return {token:"rotated-sample"};
          case "access.set":
            window.grant = p.scope;
            return p.scope === "off" ? {} : {token:"synthetic"};
          case "drafts.update":
            if (window.loseSave) {
              window.latestDraft={...window.latestDraft,text:p.text,revision:p.revision+1,source:"desktop"};
              throw Error("synthetic lost ack");
            }
            return {};
          case "drafts.outcome": return {state:window.outcome||"draft"};
          case "message.send":
            if(p.chatId==="m-square"){window.pending=p;await new Promise(resolve=>window.done=resolve);return {};}
            if(window.loseSend) {window.noDraft=true;throw Error("synthetic timeout")}
            return {};
          case "preview.get":
            return {
              ...chat,
              latest: chat.lastMessageTime + (window.stale ? 1 : 0),
              messages,
              scope: window.grant || "off",
              drafts: window.noDraft?[]:[window.latestDraft??{ id: "draft", text: "我會在週四前確認。", revision: 1, replyTo: "113", source:"tool" }],
            };
          default:
            return [];
        }
      },
    };
  },clip);
  await page.goto(server.resolvedUrls.local[0]);
  const peek = page.locator(".peek-open").first();
  await page.waitForTimeout(500);
  assert.equal(await peek.getAttribute("data-draft"), "true");
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE + ".list.png" });
  await peek.click();
  const modal = page.locator("dialog.room-preview");
  if (process.env.JC_TOOLS_CHECK) {
    const action = label => modal.getByRole("button",{name:label,exact:true});
    await modal.locator("details summary").last().click();
    await action("授權唯讀").click();
    await action("取消").click();
    assert.equal(await page.evaluate(() => window.grant),undefined);
    await action("授權唯讀").click();
    await action("確認").click();
    await modal.getByText(/LINEY_TOKEN/).waitFor();
    assert.equal(await page.evaluate(() => window.grant),"read");
    await action("撤銷").click();
    await action("確認").click();
    await modal.getByText(/LINEY_TOKEN/).waitFor({state:"hidden"});
    assert.equal(await page.evaluate(() => window.grant),"off");
    await page.keyboard.press("Escape");
    await page.locator('.rail-button[title="設定"]').first().click();
    await page.getByText("本機工具",{exact:true}).first().click();
    await page.getByText("本機服務執行中，尚未檢查授權").waitFor();
    const manager=page.locator(".agent-access");
    const choose=label=>manager.getByRole("button",{name:label,exact:true}).click();
    await choose("新增 Agent");
    assert.equal(await manager.locator("select").inputValue(),"read");
    await manager.getByLabel("所有一對一聊天").check();
    await manager.getByLabel(/Avery/).uncheck();
    await manager.getByLabel(/Book club/).check();
    await choose("建立金鑰");
    await choose("取消");
    assert.equal(await page.evaluate(()=>window.agents),undefined);
    await choose("建立金鑰");
    await choose("確認");
    await choose("複製 LINEY_TOKEN");
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),"sample-only");
    assert.deepEqual(await page.evaluate(()=>window.agents[0].exclude),["A"]);
    await choose("完成");
    await manager.locator(".agent-item").click();
    await manager.locator("select").selectOption("draft");
    await choose("儲存權限");
    await choose("確認");
    await manager.locator(".agent-item").click();
    await choose("換發金鑰");
    await choose("確認");
    await choose("完成");
    await manager.locator(".agent-item").click();
    await choose("撤銷");
    await choose("確認");
    await manager.getByText("新增 Agent").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.agents),[]);
    await page.getByText("複製檢查指令").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),"liney-jc doctor --json");
    assert.deepEqual(errors, []);
    console.log("Local tools, clipboard, grant, cancel and revoke passed");
    await page.goto(server.resolvedUrls.local[0]);
    await peek.click();
  }
  const button = label=>modal.getByRole("button",{name:label,exact:true});
  const edit = modal.locator("textarea");
  const update = revision=>page.evaluate(revision=>{
    window.grant="draft";
    window.latestDraft={id:"draft",replyTo:window.latestDraft?.replyTo===null?null:"113",revision,
      text:revision===4?"我週三就能整理好，會先傳摘要給大家。":"新版 "+revision,source:"tool"};
    window.inject({type:"event.drafts.updated",chatId:"u-test"});
  },revision);
  const resetRoom=async()=>{
    await page.goto(server.resolvedUrls.local[0]);
    await peek.click();
    await modal.getByText("審閱與編輯").waitFor();
  };
  await button("審閱與編輯").click();
  await update(2);
  await page.waitForFunction(()=>document.querySelector("textarea")?.value==="新版 2");
  await edit.fill("我會先核對數據，週四下午再回覆你。");
  await update(3);
  await modal.getByText("新版 3").waitFor();
  assert(await button("儲存並接手").isDisabled());
  assert(await button("確認送出").isDisabled());
  await update(4);
  await modal.getByText("我週三就能整理好，會先傳摘要給大家。").waitFor();
  assert.equal(await edit.inputValue(),"我會先核對數據，週四下午再回覆你。");
  for(const width of [320,620,1120]){
    await page.setViewportSize({width,height:780});
    assert(await modal.locator(".peek-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await modal.locator(".review-item").evaluate(el=>el.scrollIntoView({block:"center"}));
  if(process.env.PREVIEW_CAPTURE)await page.screenshot({path:process.env.PREVIEW_CAPTURE+".review.png"});
  await page.evaluate(()=>document.documentElement.style.zoom="2");
  await page.waitForFunction(()=>document.querySelector(".draft-review")?.offsetWidth>0);
  assert(await modal.locator(".peek-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth));
  await edit.focus();
  await page.keyboard.press("Tab");
  assert(await button("採用新版").evaluate(el=>el===document.activeElement));
  await page.keyboard.press("Tab");
  assert(await button("保留我的文字").evaluate(el=>el===document.activeElement));
  await page.keyboard.press("Enter");
  await page.evaluate(()=>document.documentElement.style.zoom="");

  await modal.getByText("已選擇文字，尚未儲存").waitFor();
  assert.equal(await edit.inputValue(),"我會先核對數據，週四下午再回覆你。");
  await page.evaluate(()=>{window.loseSave=true});
  await button("儲存並接手").click();
  await modal.getByText("尚未確認是否儲存").waitFor();
  assert(await button("確認送出").isDisabled());
  await button("重新檢查").click();
  await modal.getByText("已儲存，尚未送出").waitFor();
  await modal.getByText("你已接手").waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls.filter(c=>c.method==="drafts.update").map(c=>c.p.revision)),[4]);
  assert.equal(await page.evaluate(()=>window.calls.some(c=>c.method==="message.send"||c.method==="chat.mark_read")),false);
  await resetRoom();
  await button("審閱與編輯").click();
  await edit.fill("暫存內容");
  await update(2);
  await button("採用新版").click();
  await page.waitForFunction(()=>document.querySelector("textarea")?.value==="新版 2");
  await edit.fill("私人編輯");
  await page.evaluate(()=>window.inject({type:"event.history.lock"}));
  await edit.waitFor({state:"hidden"});
  assert.equal(await modal.getByText("私人編輯").count(),0);
  await page.evaluate(()=>window.inject({type:"event.history.unlock"}));
  await edit.waitFor();
  assert.equal(await edit.inputValue(),"私人編輯");
  await page.evaluate(()=>{window.noDraft=true;window.inject({type:"event.drafts.updated",chatId:"u-test"})});
  await modal.getByText("這份草稿已不存在").waitFor();
  assert(await button("確認送出").isDisabled());
  assert.equal(await edit.inputValue(),"私人編輯");
  page.once("dialog",d=>d.dismiss());
  await page.keyboard.press("Escape");
  assert(await edit.isVisible());
  await resetRoom();
  await button("審閱與編輯").click();
  await page.evaluate(()=>{window.loseSend=true;window.outcome="queued"});
  await button("確認送出").dblclick();
  await modal.getByText("目前無法確認是否送出").waitFor();
  await button("重新檢查").click();
  await modal.getByText("已排入傳送佇列").waitFor();
  assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.method==="message.send").length),1);
  assert.equal(await modal.locator(".draft-review").count(),0);
  await resetRoom();
  console.log("Draft conflict, handoff, lock, removal and lost response checks passed");
  const original = modal.getByRole("button", { name: "查看原文" });
  await original.waitFor();
  assert.equal(await page.evaluate(() => window.calls.some((c) => c.method === "localhistory.get")), false);
  await original.click();
  await modal.getByText("收回前的內容").waitFor();
  await modal.getByText("複製原文").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "週五下午三點，圖書館二樓。");
  await modal.getByText("查看詳情").click();
  await modal.getByText("原定下午兩點，圖書館三樓。").waitFor();
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE + ".history.png" });
  await page.keyboard.press("Escape");
  await original.waitFor();
  await modal.getByText("本機紀錄").click();
  const search = page.locator("dialog.lh-dialog");
  await search.getByPlaceholder("關鍵字").fill("兩點");
  await page.waitForTimeout(350);
  await search.locator(".lh-hit").click();
  await search.getByText("命中舊版，後續曾更正").waitFor();
  await page.setViewportSize({ width: 390, height: 720 });
  assert(await search.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await search.getByText("回到對話").click();
  await page.setViewportSize({ width: 1120, height: 780 });
  await original.click();
  await modal.getByText("收回前的內容").waitFor();
  await page.evaluate(() => window.inject({ type: "event.history.lock" }));
  await original.waitFor({state:"hidden"});
  await page.evaluate(() => window.inject({type:"event.history.unlock"}));
  await original.waitFor();
  assert.equal(await modal.getByText("週五下午三點，圖書館二樓。").count(), 0);
  await modal.locator("article").last().locator("button").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "可以在週五前確認會議資料嗎？");
  assert.equal(
    await modal
      .locator("article")
      .last()
      .locator("p")
      .evaluate((el) => getComputedStyle(el).userSelect),
    "text",
  );
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE + ".view.png" });
  await modal.getByLabel("放大文字").click();
  await modal.getByText("審閱與編輯").click();
  await modal.locator("textarea").fill("測試");
  await page.waitForTimeout(750);
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE });
  page.once("dialog",d=>d.accept());
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  const effects = () => page.evaluate(() => window.calls.filter((c) => /mark_?read|message.send/i.test(c.method)));
  assert.deepEqual(await effects(), []);
  await page.evaluate(() => {
    window.stale = true;
    document.documentElement.dataset.theme = "dark";
  });
  await peek.click();
  await modal.locator("article").last().waitFor();
  assert.equal(await modal.getByText("標為已讀", { exact: true }).isDisabled(), true);
  await page.setViewportSize({ width: 390, height: 720 });
  assert.equal(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE + ".dark.png" });
  await page.keyboard.press("Escape");
  assert.deepEqual(await effects(), []);
  await page.evaluate(() => {
    window.stale = false;
  });
  await page.setViewportSize({ width: 1120, height: 780 });
  await peek.click();
  await modal.getByText("標為已讀", { exact: true }).click();
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual(
    (await effects()).map((c) => [c.method, c.p.messageId]),
    [["chat.mark_read", "113"]],
  );
  await peek.click();
  await modal.getByText("審閱與編輯").click();
  await modal.locator("textarea").fill("確認內容");
  await modal.getByText("確認送出").click();
  await modal.getByText("已送交傳送").waitFor();
  const sent = await effects();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], {
    method: "message.send",
    p: {
      chatId: "u-test",
      kind: "dm",
      text: "確認內容",
      localId: "draft",
      draftRevision: 1,
      relatedMessageId: "113",
    },
  });
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await page.locator(".chat-item").first().click();
  const inline = page.locator(".conversation-panel").getByRole("button", { name: "查看原文" });
  await inline.waitFor();
  await page.waitForTimeout(700);
  const prior = await effects();
  await inline.click();
  await page.locator(".conversation-panel .lh-body").getByText("週五下午三點，圖書館二樓。").waitFor();
  await page.waitForTimeout(700);
  assert.deepEqual(await effects(), prior);
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE + ".timeline.png" });
  await page.keyboard.press("Escape");
  await inline.waitFor();
  await page.locator(".rail-button[title=設定]").click();
  await page.getByText("進階", { exact: true }).first().click();
  await page.getByRole("button", { name: "保存收到的訊息" }).click();
  const settings = page.locator("dialog.lh-settings");
  await settings.getByText("包含目前仍在此機的可讀快取").click();
  await settings.getByText(/保存已取得的附件/).click();
  if (process.env.PREVIEW_CAPTURE) await page.screenshot({ path: process.env.PREVIEW_CAPTURE + ".settings.png" });
  await settings.getByRole("button", { name: "儲存", exact: true }).click();
  await settings.waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.calls.find((c) => c.method === "localhistory.configure")?.p), {
    enabled: true,
    media: true,
    all: true,
    days: 0,
    import: true,
  });
  for(const [lang,sticker,load,video,join] of [
    ["en","Sticker","Load image","Load video","Sam joined the group"],
    ["zh-TW","貼圖","載入圖片","載入影片","Sam 加入群組"],
    ["th","สติกเกอร์ที่ส่ง","โหลดรูปภาพ","โหลดวิดีโอ","Sam เข้าร่วมกลุ่ม"]
  ]){
    await page.goto(server.resolvedUrls.local[0]+"?fixture="+lang);
    await peek.waitFor();
    for(const [theme,gray] of [["dark",153],["light",112]]){
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      assert.equal(await peek.locator("svg").evaluate(el=>getComputedStyle(el).color),"rgb("+[gray,gray,gray].join(", ")+")");
      if(process.env.PREVIEW_CAPTURE&&lang==="en")await page.screenshot({path:process.env.PREVIEW_CAPTURE+".eye-"+theme+".png"});
    }
    await peek.click();
    const rows=modal.locator("article");
    await rows.last().waitFor();
    assert.equal(await rows.last().locator("p").innerText(),sticker);
    assert.equal(await rows.nth(5).locator("p").innerText(),join);
    if(lang!=="th")assert.doesNotMatch(await modal.innerText(),/[ก-๛]/);
    await rows.nth(1).scrollIntoViewIfNeeded();
    for(const selector of [".chat-preview-emoji",".peek-sticker","figure img"]){
      const img=modal.locator(selector).first();
      await img.scrollIntoViewIfNeeded();
      await img.evaluate(el=>el.decode());
    }
    assert.equal(await rows.nth(1).locator("p").textContent(),"Hi 👋 !");
    await rows.nth(1).evaluate(el=>el.scrollIntoView({block:"start"}));
    if(process.env.PREVIEW_CAPTURE)await page.screenshot({path:process.env.PREVIEW_CAPTURE+".emoji-"+lang+".png"});
    const photo=rows.nth(3).locator("figure button[aria-expanded]");
    await photo.click();assert.equal(await photo.getAttribute("aria-expanded"),"true");await photo.click();
    const player=rows.nth(4).locator("video");
    await rows.nth(4).scrollIntoViewIfNeeded();
    await player.waitFor();
    assert.equal(await player.evaluate(el=>el.paused),true);
    await player.evaluate(el=>el.play());
    await player.evaluate(el=>el.pause());
    assert.equal(await player.evaluate(el=>el.videoWidth),240);
    if(process.env.PREVIEW_CAPTURE)await page.screenshot({path:process.env.PREVIEW_CAPTURE+".media-"+lang+".png"});
    assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.method.startsWith("media.")).length),0);
    const missing=rows.nth(6);
    await missing.scrollIntoViewIfNeeded();
    await missing.getByRole("button",{name:load}).click();
    await missing.locator("figcaption").waitFor();
    await missing.locator("figure button").click();
    await missing.locator("img").waitFor();
    await rows.nth(7).getByRole("button",{name:video}).click();
    await rows.nth(7).locator("video").waitFor();
    if (process.env.JC_TOOLS_CHECK) {
      const panel=modal.locator(".session-panel");
      const arm=panel.locator(".session-body button.peek-action");
      const stop=panel.locator(".session-stop");
      const signal=(phase,more={})=>page.evaluate(([phase,more])=>window.sessionEvent(phase,more),[phase,more]);
      const fit=()=>panel.evaluate(el=>[el,...el.querySelectorAll(".session-body,.session-controls")]
        .every(e=>e.clientWidth>0 && e.scrollWidth<=e.clientWidth+1 && e.clientHeight>0));
      const share=rows.nth(3).locator(".session-media");
      assert(!await page.evaluate(()=>window.calls.some(c=>c.method.startsWith("session."))));
      await share.click();
      await page.waitForFunction(()=>window.calls.some(c=>c.method==="media.preview" && c.p.verifySource));
      assert(!await page.evaluate(()=>window.calls.some(c=>c.method.startsWith("session."))));
      await share.click();
      await panel.locator(".session-image img").evaluate(el=>el.decode());
      assert(await stop.evaluate(el=>el===document.activeElement));
      await panel.locator(".session-image").click();
      assert(await fit());
      await arm.click();
      await panel.getByText(/attachments receive/).waitFor();
      await signal("pairing");
      const code=panel.locator("input");
      await code.fill("000321");
      await arm.click();
      await signal("closed",{reason:"OUTCOME_UNKNOWN"});
      await panel.locator("img").waitFor({state:"detached"});
      assert.equal(await panel.locator("img").count(),0);
      await stop.click();
      await panel.waitFor({state:"hidden"});
      await modal.locator("details summary").last().click();
      const start=modal.locator(".session-launch button");
      await start.dblclick();
      await arm.waitFor();
      assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.method==="session.prepare" && c.p.purpose==="watch").length),1);
      await arm.click();
      await panel.getByText(/events watch/).waitFor();
      await signal("pairing");
      await code.waitFor();
      assert(await code.evaluate(el=>el===document.activeElement));
      await code.fill("123");
      await code.dispatchEvent("keydown",{key:"Enter",isComposing:true});
      assert(await arm.isDisabled());
      await code.fill("000000");
      await arm.click();
      await panel.locator("[role=alert]").waitFor();
      for(const width of [320,390,620]) {
        await page.setViewportSize({width,height:780});
        await page.evaluate(()=>document.documentElement.style.fontSize="200%");
        if(!await fit()) {
          const detail=await panel.evaluate(el=>[el,...el.querySelectorAll("*")].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth]));
          assert.fail("Pairing controls overflow at "+width+" in "+lang+" "+JSON.stringify(detail));
        }
        await page.evaluate(()=>document.documentElement.style.fontSize="");
      }
      await code.fill("000321");
      await code.press("Tab");
      assert(await arm.evaluate(el=>el===document.activeElement));
      await page.keyboard.press("Enter");
      await code.waitFor({state:"hidden"});
      assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.method==="session.confirm").at(-1).p.language),lang);
      await signal("watching",{delivered:3,remainingMs:900000});
      await panel.locator("span").filter({hasText:/3( 筆)?$/}).last().waitFor();
      for(const [width,theme] of [[320,"dark"],[390,"light"],[620,"dark"]]){
        await page.setViewportSize({width,height:720});
        await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
        assert(await fit(),"Watch controls overflow at "+width+" in "+lang);
        assert((await stop.boundingBox()).height>=44);
        if (process.env.PREVIEW_CAPTURE && lang==="zh-TW") await modal.screenshot({path:process.env.PREVIEW_CAPTURE+".session-"+width+".png"});
      }
      await signal("detached");
      await page.keyboard.press("Escape");
      await page.waitForFunction(()=>window.calls.some(c=>c.method==="session.stop"));
      await stop.click();
      await panel.waitFor({state:"hidden"});
      assert(await start.evaluate(el=>el===document.activeElement));
      await start.click();
      await arm.waitFor();
      await page.evaluate(()=>window.inject({type:"event.history.lock"}));
      await panel.waitFor({state:"hidden"});
      await page.evaluate(()=>window.inject({type:"event.history.unlock"}));
      await page.setViewportSize({width:1120,height:780});
      assert.deepEqual(await effects(),[]);
      console.log("Temporary session controls, consent, image and lock passed · "+lang);
    }
    await page.evaluate(()=>{
      window.latestDraft={id:"draft",replyTo:null,text:"Sample",revision:1,source:"tool"};
      window.inject({type:"event.drafts.updated",chatId:"u-test"});
    });
    await modal.getByText("Sample",{exact:true}).waitFor();
    await modal.locator(".draft-review button").first().click();
    await edit.fill("第二版 · ภาษาไทย · 🗨️");
    if(process.env.JC_TOOLS_CHECK){
      const start=modal.locator(".session-launch button");
      if(!await start.isVisible())await modal.locator("details summary").last().click();
      await start.click();
      const panel=modal.locator(".session-panel");
      await panel.locator(".session-body button.peek-action").click();
      await panel.getByText(/events watch/).waitFor();
      await page.evaluate(()=>{
        const original=window.confirm;
        const offset=window.calls.length;
        window.confirm=(question)=>{
          window.confirm=original;
          window.stoppedBeforeDiscard=window.calls.slice(offset).some(c=>c.method==="session.stop");
          return original.call(window,question);
        };
      });
      page.once("dialog",d=>d.dismiss());
      await modal.locator("footer button").first().click();
      assert(await page.evaluate(()=>window.stoppedBeforeDiscard));
      assert.equal(await edit.inputValue(),"第二版 · ภาษาไทย · 🗨️");
      await panel.locator(".session-stop").click();
      await panel.waitFor({state:"hidden"});
      assert(await edit.isVisible());
      console.log("Temporary access stops before draft discard confirmation · "+lang);
    }
    await edit.press("Enter");
    await edit.dispatchEvent("keydown",{key:"Enter",code:"Enter",isComposing:true});
    await update(2);
    await modal.locator(".review-notice").waitFor();
    assert.equal(await modal.locator(".review-notice button").count(),2);
    if(lang!=="th")assert.doesNotMatch(await modal.locator(".review-notice").innerText(),/[ก-๛]/);
    await page.setViewportSize({width:320,height:720});
    await page.evaluate(()=>document.documentElement.dataset.theme="dark");
    if(process.env.PREVIEW_CAPTURE&&lang==="zh-TW"){
      await modal.locator(".review-item").evaluate(el=>el.scrollIntoView({block:"center"}));
      await page.screenshot({path:process.env.PREVIEW_CAPTURE+".review-dark.png"});
    }
    page.once("dialog",d=>d.accept());
    assert(await modal.locator(".peek-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.keyboard.press("Escape");
    await modal.waitFor({state:"hidden"});
    assert.deepEqual(await effects(),[]);
    await page.setViewportSize({width:1120,height:780});
  }
  await page.goto(server.resolvedUrls.local[0]+"?actions");
  await page.locator(".chat-item").first().click();
  const input=page.locator(".conversation-composer textarea");
  await input.focus();
  const title=page.locator(".conversation-title-row h2");
  const roomIs=async name=>{await title.filter({hasText:name}).waitFor({timeout:2000});};
  await page.waitForTimeout(550);
  const initial=await effects();
  await input.press("ArrowUp");
  assert.equal(await title.innerText(),"讀書會");
  await input.press("ArrowDown");
  await roomIs("Avery");
  assert(await input.evaluate(el=>el===document.activeElement));
  await input.press("ArrowDown");
  await roomIs("Blair");
  await input.press("ArrowUp");
  await roomIs("Avery");
  for(const text of [" ","draft","第一行\n第二行"]){
    await input.fill(text);
    await input.press("ArrowDown");
    assert.equal(await input.inputValue(),text);
  }
  await input.fill("");
  await input.press("Shift+ArrowDown");
  await input.dispatchEvent("keydown",{key:"ArrowDown",isComposing:true});
  await input.dispatchEvent("keydown",{key:"ArrowDown",repeat:true});
  await page.waitForTimeout(500);
  await roomIs("Avery");
  assert.deepEqual(await effects(),initial);
  const tools=page.locator(".message-tools").filter({has:page.locator(".forward-action")}).last();
  await tools.locator("..").hover();
  const callout=tools.locator(".forward-action");
  assert.equal(await callout.innerText(),"轉傳");
  assert.equal(await tools.locator(".reply-action").innerText(),"回覆");
  await callout.locator("svg.lucide-share-2").waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll(".message-tools")].some(el=>getComputedStyle(el).opacity==="1"));
  if(process.env.PREVIEW_CAPTURE)await page.screenshot({path:process.env.PREVIEW_CAPTURE+".actions.png"});
  const copy=tools.locator(".copy-action");
  assert.equal(await copy.innerText(),"");
  assert.equal(await copy.getAttribute("aria-label"),"複製");
  await copy.click();
  const clipboard=()=>page.evaluate(()=>navigator.clipboard.readText());
  assert.equal(await clipboard(),"可以在週五前確認會議資料嗎？");
  const point=async id=>{
    const box=await page.locator(`[data-copy-id="${id}"] .bubble`).first().boundingBox();
    assert(box);
    return [box.x+12,box.y+box.height/2];
  };
  async function drag(from,to) {
    await page.mouse.move(...await point(from));
    await page.mouse.down();
    await page.locator(".copy-selected").first().waitFor({timeout:1500});
    await page.mouse.move(...await point(to),{steps:8});
  }
  async function releaseAndRead() {
    await page.mouse.up();
    await page.locator(".copy-notice").filter({hasText:/^(已複製|Copied) · \d+$/}).waitFor();
    return clipboard();
  }
  await drag(110,113);
  assert.equal(await page.locator(".copy-selected").count(),4);
  if(process.env.PREVIEW_CAPTURE) await page.screenshot({path:process.env.PREVIEW_CAPTURE+".copy.png"});
  const transcript=await releaseAndRead();
  const lines=transcript.split("\n");
  assert.equal(lines.length,4);
  assert.match(lines[0],/^\[2023-11-\d{2} \d{2}:\d{2}\] 小晴: 討論事項 11$/);
  assert.match(lines[1],/收回/);
  assert.match(lines[2],/Test: 討論事項 13$/);
  assert.match(lines[3],/小晴: 可以在週五前確認會議資料嗎？$/);
  await drag(113,112);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await clipboard(),transcript);
  const [x,y]=await point(113);
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+84,y,{steps:4});
  await page.mouse.up();
  assert(await page.evaluate(()=>!!window.getSelection().toString()));
  assert.equal(await clipboard(),transcript);
  await page.evaluate(()=>window.getSelection().removeAllRanges());
  const stage=page.locator(".message-stage");
  await stage.evaluate(el=>{el.scrollTop=0;});
  await page.waitForTimeout(200);
  await drag(100,102);
  const rect=await stage.boundingBox();
  await page.mouse.move(rect.x+60,rect.y+rect.height-5);
  await page.locator('[data-copy-id="113"].copy-selected').waitFor({timeout:3500});
  const allLines=(await releaseAndRead()).split("\n");
  assert.equal(allLines.length,14);
  assert.match(allLines[0],/討論事項 1$/);
  assert.match(allLines.at(-1),/確認會議資料嗎？$/);
  await tools.locator("..").hover();
  await callout.click();
  const quick=page.locator(".forward-recent button");
  await quick.first().waitFor();
  assert.deepEqual(await quick.locator("strong").allTextContents(),["Emil","Casey","Dana","Finn","Blair"]);
  const ids=await page.evaluate(()=>window.calls.find(c=>c.method==="forward.frequent").p.ids);
  assert(!ids.includes("user0")&&!ids.includes("user7"));
  await quick.first().click();
  await page.locator(".forward-selected img").first().evaluate(el=>el.decode());
  await page.locator(".forward-search input").fill("Gina");
  assert.equal(await quick.count(),0);
  const row=page.locator(".forward-row");
  await row.locator(".avatar").waitFor();
  await row.click();
  assert.equal(await page.locator(".forward-selected button").count(),2);
  await page.locator(".forward-search input").fill("");
  await page.locator(".forward-selected button").last().click();
  assert.equal(await quick.first().getAttribute("aria-pressed"),"true");
  if(process.env.PREVIEW_CAPTURE)await page.screenshot({path:process.env.PREVIEW_CAPTURE+".forward.png"});
  await page.locator(".forward-selected button").first().click();
  assert(await page.locator(".forward-footer .primary-button").isDisabled());
  await page.keyboard.press("Escape");
  await page.locator(".forward-modal").waitFor({state:"hidden"});
  assert(!await page.evaluate(()=>window.calls.some(c=>c.method==="message.forward")));
  await tools.locator("..").hover();
  await callout.click();
  await page.locator(".forward-row[aria-label='Gina']").click();
  await quick.first().click();
  await page.locator(".forward-footer .primary-button").click();
  await page.locator(".forward-results").waitFor();
  assert.deepEqual(await page.evaluate(()=>window.calls.filter(c=>c.method==="message.forward").map(c=>c.p.targets)),
    [[{chatId:"user6",kind:"dm"},{chatId:"user4",kind:"dm"}]]);
  await page.keyboard.press("Escape");
  await page.locator(".forward-modal").waitFor({state:"hidden"});
  await page.locator(".chat-list-panel .search-box input").fill("e");
  await input.press("ArrowDown");
  await roomIs("Casey");
  await input.press("ArrowDown");
  await roomIs("Emil");
  await input.press("ArrowDown");
  await roomIs("Emil");
  await input.press("ArrowUp");
  await roomIs("Casey");
  await tools.locator("..").hover();
  await tools.locator(".reply-action").click();
  await input.press("ArrowUp");
  await roomIs("Casey");
  await page.locator(".reply-composer-bar").waitFor();
  assert.deepEqual(await effects(),initial);
  assert.deepEqual(errors, []);
  if (process.env.JC_README_CAPTURE) {
    const snap=async (selector,name)=>page.locator(selector).screenshot({path:process.env.JC_README_CAPTURE+"/jc-"+name+".png"});
    await page.setViewportSize({width:1120,height:630});
    await page.goto(server.resolvedUrls.local[0]+"?actions&guide");
    await page.locator(".chat-item").first().click();
    const anchor=page.locator('[data-copy-id="110"] .message-action-anchor');
    await anchor.hover();
    await page.waitForFunction(()=>getComputedStyle(document.querySelector(".message-tools")).opacity==="1");
    await snap('[data-copy-id="110"]',"copy-one");
    await drag(110,113);
    await page.locator(".copy-notice").filter({hasText:"4 messages"}).waitFor();
    await snap(".message-stage-wrap","copy-range");
    const copied=await releaseAndRead();
    assert.equal(copied.split("\n").length,4);
    console.log(copied);
    await anchor.hover();
    await page.setViewportSize({width:1120,height:780});
    await anchor.locator(".forward-action").click();
    await page.locator(".forward-recent button").first().click();
    await page.locator(".forward-recent button").nth(1).click();
    await page.locator(".forward-list").evaluate(el=>{el.scrollTop=0;});
    await page.waitForTimeout(400);
    await snap(".forward-modal","recipients");
    await page.goto(server.resolvedUrls.local[0]+"?guide");
    await peek.waitFor();
    await page.evaluate(()=>{window.noDraft=true});
    await peek.click();
    await modal.locator("details summary").last().click();
    await modal.locator(".session-launch button").click();
    const panel=modal.locator(".session-panel");
    const arm=panel.locator(".session-body button.peek-action");
    await arm.click();
    await panel.getByText(/events watch/).waitFor();
    await page.evaluate(()=>window.sessionEvent("pairing"));
    await panel.locator("input").fill("000321");
    await arm.click();
    await panel.locator("input").waitFor({state:"hidden"});
    await page.evaluate(()=>window.sessionEvent("watching",{delivered:3,remainingMs:735000}));
    await modal.locator("details summary").last().click();
    await modal.locator(".peek-scroll").evaluate(el=>{el.scrollTop=0});
    await page.mouse.move(1,1);
    await panel.getByText(/3$/).last().waitFor();
    await snap("dialog.room-preview","session-watch");
    await panel.locator(".session-stop").click();
    assert.deepEqual(errors, []);
  }
  console.log("Preview, copy, large type, review, Escape and explicit receipt passed");
  await page.goto(server.resolvedUrls.local[0]+"?square");
  await page.locator('.nav-rail button[aria-label="社群"]').click();
  await page.getByText("Test Square",{exact:true}).first().click();
  const squareInput=page.locator('textarea:visible').first();
  await squareInput.fill("synthetic echo");
  await squareInput.press("Enter");
  await page.waitForFunction(()=>window.pending);
  await page.evaluate(()=>{
    const {chatId,text,localId}=window.pending;
    if(chatId!=="m-square")throw Error("wrong room");
    const message={id:"99999999999999999",isMine:true,chatId,text,createdTime:Date.now(),contentType:0};
    window.inject({type:"event.message",payload:{message,source:"openchat"}});
    window.inject({type:"message.sent",payload:{localId,chatId,serverId:message.id}});
    window.inject({type:"event.message",payload:{message:{...message,localId},source:"openchat"}});
    window.inject({type:"event.message.updated",payload:{chatId,message:{id:message.id,readCount:1},source:"openchat"}});
    window.done({});
  });
  const receipt=page.locator(".message-read-receipt");
  await receipt.filter({hasText:"已讀 1 人"}).waitFor();
  await page.evaluate(()=>window.inject({type:"event.message.updated",payload:{chatId:"m-square",source:"openchat",message:{id:"99999999999999999",readCount:3}}}));
  await receipt.filter({hasText:"已讀 3 人"}).waitFor();
  assert.equal(await page.locator(".message-row").filter({hasText:"synthetic echo"}).count(),1);
  assert.equal(await page.locator(".send-state").count(),0);
  assert.deepEqual(errors,[]);
  console.log("OpenChat synthetic echo, ACK, repeat push and 1→3 receipt passed");
} finally {
  await browser.close();
  await server.close();
}
