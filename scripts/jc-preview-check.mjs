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
    const lang=new URLSearchParams(location.search).get("fixture");
    localStorage.setItem("liney.settings", JSON.stringify({ language: lang||"zh-TW" }));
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
    window.calls = [];
    window.lineyDesktop = {
      start: async () => true,
      stop: async () => {},
      onEngine: (fn) => {
        window.inject = fn;
        return () => {};
      },
      onEvent: () => () => {},
      window: async () => true,
      invoke: async () => ({}),
      request: async (method, p) => {
        window.calls.push({ method, p });
        switch (method) {
          case "localhistory.impact":
            return { count: 0 };
          case "preview.media":
            return p.messageId==="103"?{dataUrl:photo}:p.messageId==="104"?{url:"data:video/webm;base64,"+clip}:{};
          case "media.preview":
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
            return { displayName: "Test" };
          case "chats.list":
            return [chat];
          case "messages.list":
          case "message.list":
            return messages;
          case "drafts.rooms":
            return [chat.id];
          case "preview.get":
            return {
              ...chat,
              latest: chat.lastMessageTime + (window.stale ? 1 : 0),
              messages,
              scope: "off",
              drafts: [{ id: "draft", text: "我會在週四前確認。", revision: 1, replyTo: "113" }],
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
    const photo=rows.nth(3).locator("figure button");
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
    await page.setViewportSize({width:390,height:720});
    assert(await modal.locator(".peek-scroll").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.keyboard.press("Escape");
    await modal.waitFor({state:"hidden"});
    assert.deepEqual(await effects(),[]);
    await page.setViewportSize({width:1120,height:780});
  }
  assert.deepEqual(errors, []);
  console.log("Preview, copy, large type, review, Escape and explicit receipt passed");
} finally {
  await browser.close();
  await server.close();
}
