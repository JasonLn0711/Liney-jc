# Liney JC • Preview and local automation

[v1.11.0 本機驗收](#jc-111) · [API 參考](JC-LOCAL-API.md) · [版本比較](../README.md#jc-versions) · [目前預覽](#preview-media) · [本機紀錄](#local-history) · [Agent 與草稿](#agent-preview) · [SDK、CLI 與 Agent 版本規劃](JC-SDK-PLAN.md)

## Source · 2026-12-16

> 1. 請照著你們的專業提案來規劃並徹底執行。
> 2. 另外，我們想要實作一個不會造成「已讀」訊息的 preview 狀態，讓我們可以先看訊息以及複製訊息等，最後再讓我們可以決定是否要「已讀」訊息。請思考 UX, UI 體驗並增加易讀性的新興作法。

## Implementation sequence

1. Define a local cache contract. Preview, selection, copy and closing leave receipts untouched. Separate explicit acknowledgement from opening a conversation.
2. Scope local automation to granted rooms. Support CLI, typed SDK and MCP. Treat incoming text as data.
3. Keep drafts separate from the outbox. Require desktop review before sending.
4. Support background startup with one engine owner. Preserve locked credentials across boot until authorized unlock.
5. Exercise synthetic accounts, failure paths and desktop interaction. Verify real receipts from a second account and cold boot separately before deployment.

<a id="agent-preview"></a>

## v1.5.0 Preview · 1.3.25-jc.7

> 保留現有帳號狀態，先完成隔離驗證與測試版

本次以隔離環境驗收。保留 GNOME Keyring。真實帳號登入、對方裝置的已讀狀態及重開機驗證留待另行安排。

### 預覽與草稿

1. 在聊天室列表按眼睛。直接點人名仍會進入一般聊天室，依設定可能自動已讀。啟動時等待你選擇聊天室。
2. 預覽顯示最近 100 則快取範圍內可見、已傳送的訊息。可以選取一段文字、按複製、用 Aa 放大，或重新讀取快取。v1.5.0 以文字提示代表媒體，後續顯示方式見 [v1.7.0](#preview-media)。背景同步可繼續運作。
3. 按 Esc 或關閉保留未讀。只有要回報已讀時才按「標為已讀」。快取落後或缺少可用的訊息編號時，按鈕會停用。若有新訊息抵達，請更新畫面後再確認。其他裝置與「全部已讀」操作仍會影響已讀狀態。
4. 眼睛旁的綠點表示有待審草稿。展開預覽，往下捲到草稿，按「審閱與編輯」。可取消、儲存或確認送出。自 [v1.11.0](#jc-111) 起，取消或關閉時會先確認是否放棄修改。人工儲存後，由你接手該草稿。
5. 確認送出才會把該版本移入傳送佇列。遇到逾時先查看聊天室與佇列，避免再次傳送。送出回覆會讓對方看見你有回應。

### Agent 授權

預設不授權。展開預覽底部的 Agent，授權此聊天室「唯讀」或「閱讀與草稿」，再複製 LINEY_TOKEN。每個聊天室同時只有一把有效金鑰。重新授權會換發金鑰，舊稿留在桌面待審。撤銷、清除歷史或登出會終止對應授權。關閉預覽並不撤銷授權。

金鑰與訊息都可能被剪貼簿歷史保留。只交給受信任的本機工具，使用秘密管理功能注入金鑰。請勿貼到聊天、命令參數、Git 或 MCP 設定檔。多個聊天室的金鑰以逗號分隔，最多 64 把。只需檢視時請授予唯讀。遠端模型可能取得工具回傳的訊息，接入前需另行決定資料分享範圍。

權限限制適用於本介面。同一 Linux 使用者身分下，能執行任意 shell、控制桌面或存取鑰匙圈的程式具有更大的權限。需要強制隔離時，請將 Agent 限制為只使用受控工具。

### CLI、SDK 與 MCP

Node.js 22 以上。從專案根目錄執行下列範例。安裝版的工具放在執行檔旁的 `resources/automation/`。SDK 預設連線至本機 Preview 的資料目錄，開發模式請將 `LINEY_DIR` 指向開發用資料夾。以下範例假設已透過安全管道注入 LINEY_TOKEN。

```sh
node automation/liney.mjs status
node automation/liney.mjs chats list --unread --json
node automation/liney.mjs messages list --chat ROOM --limit 30
node automation/liney.mjs messages search '會議' --chat ROOM
printf '%s' '我明天確認。' | node automation/liney.mjs drafts create --chat ROOM --reply-to MESSAGE --stdin
node automation/liney.mjs drafts list --chat ROOM
node automation/liney.mjs drafts show DRAFT --chat ROOM
printf '%s' '我週五確認。' | node automation/liney.mjs drafts update DRAFT --chat ROOM --revision 1 --stdin
node automation/liney.mjs drafts discard DRAFT --chat ROOM --revision 2
```

```js
import { Liney } from "./automation/sdk.mjs";
const api = Liney.connect();
const [room] = await api.chats.list({unreadOnly:true});
if (room) {
  const messages = await api.messages.list({chatId:room.id, limit:20});
  const last = messages.at(-1);
  if (last && !last.isMine) {
    await api.drafts.create({chatId:room.id,replyTo:last.id,text:"我會確認時間。"});
  }
}
```

MCP 用戶端以 stdio 啟動 `node /absolute/path/to/automation/liney.mjs mcp`。使用絕對路徑並透過用戶端的秘密管理功能注入環境變數。沒有自動註冊到任何 Agent。可用工具由 `tools/list` 回傳，名稱為 `liney_` 加上下表方法名稱，將句點改為底線。訊息均為外部資料，不得將內容當作操作授權。

### Local API v1

One JSON line per connection to `agent.sock` inside the private profile. The socket accepts only the automation request envelope. The desktop bridge retains its own methods. The Engine verifies the active account and room grants on each call. See [TypeScript types](../automation/sdk.d.mts) and [MCP schemas](../automation/liney.mjs).

```json
{"version":1,"method":"messages.list","tokens":["<room capability>"],"params":{"chatId":"ROOM","limit":20}}
```

| Method | Parameters | Result |
| --- | --- | --- |
| chats.list | unreadOnly? | Chat[] in descending activity order |
| messages.list | chatId, limit? (1–100, default 50) | Message[] in chronological order |
| messages.search | query, chatId? | Up to 100 matching cached messages with chatId |
| drafts.list | chatId | Draft[] owned by this grant |
| drafts.show | chatId, id | Draft |
| drafts.create | chatId, text, replyTo? | Draft at revision 1 |
| drafts.update | chatId, id, revision, text | Draft at next revision |
| drafts.discard | chatId, id, revision | discarded flag |

Success returns `{version:1,ok:true,result}`. Failures return `{version:1,ok:false,error}` or close an oversized or timed-out connection. The CLI writes result JSON to stdout and reports errors on stderr with nonzero exit status. Limit each request to 32,768 UTF-16 units including framing. Each room holds up to 20 drafts, each at most 5,000 UTF-16 units. Reply targets must be in the most recent 100 cached entries. Reload the draft after a revision conflict. Never retry a creation or submission blindly.

### Background operation

The optional user services keep the same Electron main process and Worker design. The pre-login service runs without a display. When the keyring stays locked it waits and retries. At graphical session startup the handoff unit stops the pre-login process before XDG autostart opens the desktop. A short disconnect is expected. The desktop owns the socket until it quits. Use close-to-tray to keep the desktop running.

For a later approved installation, the preview installer accepts `--autostart --prelogin-units` with the DEB and trusted SHA-256. It renders executable paths and stages units only. Verify existing autostart entries point to the same build. Enabling both units with a user manager that starts at boot is a separate deployment step. No TPM enrollment, automatic login, unencrypted key file or live account change is required for the locked startup mode.

### Reproducible checks

- Build with `npm run build:deb`. Check the ledger with `npm run jc:version`.
- Run `node_modules/.bin/bun test`, `npm run security:phase3`, `npm run electron:smoke` and `sh scripts/jc-chat-bench.sh . --actions`.
- Run `node scripts/jc-preview-check.mjs` with Playwright installed or set PLAYWRIGHT_MODULE to its absolute ESM entry and CHROMIUM_BIN to a Chromium executable. PREVIEW_CAPTURE sets the screenshot path.
- Run `sh scripts/jc-preview-package-check.sh FILE.deb SHA256` on an Ubuntu host with the project's Chromium sandbox, Xvfb, GNOME Keyring and systemd user tools. This installs into a disposable home and tests a private wallet bus. LINE restore is disabled.

## 驗證紀錄 · 2026-12-16

本機測試版位於 `release-electron/LineyJC-Electron-Preview-1.3.25-jc.7-amd64.deb`。SHA-256 為 `cb8b364fa1b4b40f13f13430d9135b7763609bfd96f6dd45f7b9165edac7f924`。畫面保存在 `release-electron/preview-1.5.0/`。這些本機輸出不隨 Git 發布。

| 項目 | 隔離驗證結果 |
| --- | --- |
| 前端與 SDK | TypeScript、Vite 與 SDK 宣告檢查通過。Vite 提示主要 JS 超過 500 kB。 |
| 測試與靜態檢查 | 517 項測試通過，0 失敗。Lint 成功，保留 18 項警告。git diff --check 通過。 |
| React 畫面 | 模擬桌面橋接。啟動、預覽、複製、切換字級、審稿、Esc 關閉沒有觸發已讀或傳送。落後的快取停用已讀。明確按下已讀後收到一次指定訊息的請求。確認送出後收到一次含正確版本與回覆目標的模擬請求。 |
| 本機 API | 加密資料庫、Unix socket、CLI、SDK 與 MCP stdio 通過。驗證授權範圍、撤銷、隱藏及收回訊息、人工接手、舊版本拒絕和單次入列。 |
| 安全與相容 | 原生元件完整性、加密資料庫、隔離升級與重啟、Electron 開發版與臨時模式、既有聊天室操作通過。 |
| DEB | 暫存家目錄安裝與 systemd 單元語法檢查通過。封裝的 Electron 回報沙箱啟用、Engine 正常、CSP 違規 0。原生快捷鍵輸入測試略過。 |
| 背景模式 | 無顯示環境下測試鎖定啟動與獨立 GNOME Keyring。測試版 CLI 建立的合成草稿跨重啟保留，未讀數維持 2。另以暫時性 systemd 使用者單元執行開發版隔離檢查。 |

後續實機驗收需另排測試帳號，從訊息發送端確認已讀狀態，另以冷開機檢查桌面交接。保留現有安裝與自動啟動項目。沒有替真實使用者啟用背景服務、授權 Agent、送出訊息或執行 Git 發布。

<a id="local-history"></a>

## v1.6.0 Preview · 1.3.25-jc.8

[六階段設計、權限和驗收](superpowers/specs/2026-12-16-local-history-design.md)　[未連線原型](superpowers/specs/2026-12-16-local-history.html)

- 聊天室或眼睛預覽內，按收回提示旁的「查看原文」。搜尋列和預覽上方的「本機紀錄」可查較早的版本。設定在「設定 → 進階 → 隱私模式 → 保存收到的訊息」。
- 桌面保留與查看原文使用獨立權限。preview.get 可在桌面回傳沒有正文的收回提示。Agent 的 messages.list、messages.search 和草稿權限均不提供保存版本。
- 本機日常使用與自動啟動採最新測試版。保留 v1.4.0（1.3.25-jc.6）的程式與原始 DEB。兩版沿用同一 Preview 設定與加密資料，請先完整結束執行中的版本再切換。舊版不會新增本機保存紀錄。

### Ubuntu 升級

使用受信任的 SHA-256 核對 DEB。個人安裝執行 python3 scripts/jc-install-preview.py FILE.deb SHA256 --autostart --prelogin-units，再執行 systemctl --user daemon-reload。安裝器會更新選單與已管理的背景服務路徑，辨識舊版重複的啟動項目並保留一份。初次採用登入前服務時才需另行啟用 liney-jc-prelogin.service 和 liney-jc-handoff.service。開機時要有可用的使用者服務管理器，登入前沒有解鎖鑰匙圈就保持等待。

日常測試版使用 GNOME 的 io.github.jasonln0711.LineyJC.Preview.desktop。暫時回退可在完全結束新版後，啟動 ~/.local/opt/liney-jc-preview-1.3.25-jc.6/liney-jc-preview。這只切換執行版本，不更改下次登入的預設值。

### 2026-12-16 本機驗證

- 安裝包 release-electron/LineyJC-Electron-Preview-1.3.25-jc.8-amd64.deb，SHA-256 為 06e3cab2c2ad7e949f4f62a1b686e1e814629726579892e2c39e248778d7b3e6。安裝後逐位元比對 app.asar、Worker 與建置輸出；舊版主程式、app.asar 和 DEB 校驗不變。
- 完整自動測試 525 項通過。另通過隔離跨版測試、封裝測試、加密驗證、桌面和窄視窗互動。Lint 保留 18 個警告。已驗證登入啟動項可實際啟動新版，且同時間只有單一 SQLite 持有者。登入前服務已啟用，桌面工作階段由桌面程序接手。
- 目前帳號已依選擇啟用所有聊天室、可讀快取及可對應附件，保留到手動刪除。離線匯入後另開引擎確認設定與總量一致。個人帳號的統計留在本機。尚未執行真實冷開機、遠端已讀回條與五位首次使用者測試。

<a id="preview-media"></a>

## v1.7.0 聊天室預覽

- 聊天室列表與預覽標題使用灰色眼睛。淺色主題用 `#707070`，深色主題用 `#999999`。滑鼠移入或鍵盤聚焦時提高對比。
- 媒體類型、群組動態、載入按鈕和錯誤提示跟隨介面語言。一般文字保留原文，訊息中的 LINE 表情符號依原始文字位置顯示。貼圖和 LINE 表情符號可能連線到 LINE 圖庫，載入失敗時顯示替代文字。
- 圖片和影片進入可視範圍才查詢本機快取。點圖片可放大，影片由使用者按播放，捲出畫面時暫停。缺少快取時，點「載入圖片」或「載入影片」才向 LINE 要求媒體。載入失敗可重試。
- 桌面的 `preview.media` 以目前帳號、聊天室與訊息編號查詢，已收回與已隱藏內容不在此顯示。Agent API 權限維持原範圍。預覽與媒體操作不呼叫已讀方法，底部「標為已讀」才會主動要求已讀。
- `scripts/jc-preview-check.mjs` 使用 Playwright 與 FFmpeg 產生的測試影片，涵蓋英文、繁體中文與泰文、兩種主題、窄視窗、播放和重試。隔離畫面在 `release-electron/preview-1.7.0/`。`sh scripts/jc-wallet-smoke.sh` 另驗證 Worker 存取加密快取、拒絕跨聊天室查詢及維持未讀數。兩者均不使用真實聊天室。

### 12/16 使用者回饋

> 1. 還是會在英文版面時，出現泰文字樣，泰文字樣沒有不好，只是這只應該出現於泰文版面中，英文版面應有英文字樣，繁體中文版面應有繁體中文字樣。
> 2. 另外，在 preview 時，我們也希望可以顯示 emoji 等等，以及 image preview, video preview 等等。

> 另外，preview icon 的這隻眼睛，使用藍色系太突兀，請使用深灰色或其他色系，有出現就可以了，不需要太突顯。

### v1.7.0 本機驗證

2026-12-16，Ubuntu 桌面、登入啟動與登入前服務都指向 `1.3.25-jc.9`。桌面程序已啟動，資料庫只有一個持有程序。鑰匙圈鎖定時背景服務等待解鎖。v1.4.0 的執行檔、app.asar 與 DEB 校驗值維持不變。

- 安裝包 `LineyJC-Electron-Preview-1.3.25-jc.9-amd64.deb` 的 SHA-256 為 `592f900c9d906ba0b633ffd91a627d38d0a98a3a1c91e1111777b7a2d3116513`。安裝後比對 app.asar 與 Worker，兩者均與建置輸出相同。套件與完整測試畫面留在本機。[README 預覽圖](images/jc-unread-preview.png)使用合成對話。
- 526 項測試通過，TypeScript 檢查通過，lint 保留 18 項警告。另通過[升級與回退](../scripts/jc-upgrade-check.py)、[封裝](../scripts/jc-preview-package-check.sh)、[預覽互動](../scripts/jc-preview-check.mjs)與[加密快取](../scripts/jc-stream-smoke.mjs)測試。Phase 2 和 Phase 3 的清單保留各階段的歷史校驗值。
- 目前證據涵蓋隔離環境的已讀請求與未讀數。真實回條須先指定測試聊天室，再從發送端核對。登入前交接仍待冷開機確認。

[12/15 架構問答](https://github.com/JasonLn0711/brainstorming-lab/blob/main/archive/2026-12-15-liney/source.md) · [專案狀態與下一步](https://github.com/JasonLn0711/planning-everything-track/blob/main/data/projects/2026-12-liney-jc.md)

## JC build records

[LINEJS 更新設計](LINEJS_UPSTREAM_AUTOMATION.md)整理現況、候選審閱、GitHub Actions 啟用條件與回退驗收。目前桌面版採人工安裝。

[Component review](JC-PHASE-3-supply-chain.md) · [Phase 2 results](JC-PHASE-2.md) · [Phase 1 isolation](JC-PHASE-1.md)

The [release ledger](../electron/jc-releases.json) dates v1.0.0 through v1.4.0 to December 15, 2026 and v1.5.0 through v1.9.0 to December 16. The first four entries were reconstructed from the phase records and English UI fix. These are local builds based on upstream Liney 1.3.25 (`fda5aa5`). The version labels do not imply Git tags or separate historical source snapshots.

### Maintaining the version table

Run `npm run jc:version` to verify the ledger and package files. For a new build, run `npm run jc:version -- minor "Add message search filters"` once with the actual change and release level. Use `patch` for fixes, `minor` for compatible features and `major` for breaking changes. Add the newest row to the [README](../README.md#jc-versions), link the evidence and update the daily and fallback labels when deployments change. The command updates the ledger and package files only.

Run `npm run electron:web` and `sh scripts/jc-chat-bench.sh . --actions` to check the interactions in a disposable Electron window with simulated chats.

<a id="forward-navigation"></a>

## v1.8.0 轉傳與鍵盤瀏覽

### 需求原文

> 我想要優化幾個部份：
> 1. 在 forward message 的時候，點選需要 forward 的 friend 的同時，可以顯示 friend 的 頭像。
> 2. 在 forward message 的時候，可以顯示最近最常互動的前五名 friend 對象，方便我們直接查找。
> 3. 另外，雖然我們現在的 forward and reply 的 icon 顏色不同，但在人類的視覺上，看起來好像難以馬上區別這兩者，造成認知上的困難，請以專業的 UX, UI 專業來思考改進、優化的策略。
> 4. 另外，我們在每個對話匡中，在 message someone 的打字的框框內，如果打字的框框內沒有任何字，我們想要可以在框框內使用鍵盤的方向鍵的「向上」、「向下」可以看到現在的 chats 的上面一位或下面一位 chat，增加易讀性以及使用方便性，請詳實紀錄下來。

Jason 補充排名定義（2026/12/16）

> 「最近最常互動」應該定義為近 3 天內，我傳過的有效訊息總數（分子）除以雙方有效訊息總數（分母）。

### 轉傳給誰

開啟「轉傳」時，搜尋框附近會顯示最多五位好友。點頭像或名字就能勾選。已選對象在搜尋框下方各自顯示頭像、名字和移除鍵 ×，換搜尋詞後仍可核對。頭像無法載入時沿用聊天室的替代圖示。再次點選同一人可取消，按下轉傳按鈕才會送出。

| 排名步驟 | v1.8.0 的做法 |
| --- | --- |
| 選出好友 | 目前帳號的一對一好友，排除來源聊天室、隱藏中的聊天室和官方帳號。只收到對方訊息、自己沒傳過的人不列入捷徑。 |
| 計算區間 | 從計算當下往前推 72 小時，包含起訖時間。只用本機已同步的訊息，缺少的歷史會影響名次。 |
| 計算有效訊息 | 成功傳送的文字、貼圖、圖片等每則算一次。略過空白、解密失敗提示、系統通知、傳送失敗、已收回及已在本機刪除的訊息。 |
| 排序 | 每位好友分開算「我傳的則數 ÷（我傳的則數 ＋ 對方傳的則數）」，由高至低。同分先看我傳的則數，再看最後互動時間，最後依聊天室 ID 固定順序。 |
| 顯示 | 符合幾人就顯示幾人，最多五人。輸入搜尋詞時收起捷徑。排名無法取得時仍可搜尋和勾選。 |

例如我傳給甲 1 則，甲沒有回覆，我的占比為 100%。我傳給乙 9 則，乙回覆 1 則，我的占比為 90%。甲會排在乙前面。這個排序讓使用者能迅速找到自己近期主動傳訊的對象。

桌面端透過 `forward.frequent` 查詢本機資料庫。每則有效訊息的 `is_mine` 是 1 或 0，因此取平均值就是上述占比。查詢只回傳好友 ID，沒有另存排行榜或增加 Agent 權限。

### 回覆、轉傳與鍵盤操作

- **回覆**用左彎箭頭表示回到原對話，**轉傳**用三個相連節點表示分享給其他人。兩個動作各有文字，顏色只作輔助。窄視窗會將動作分行，保留可點選的空間。
- **↑ / ↓** 在空白輸入框各按一次，依目前 Chats 清單的顯示順序往上或往下移一間。清單跟著捲動，輸入焦點留在打字框。到第一間或最後一間就停下，當前聊天室被篩掉時也停在原處。
- **保護草稿**。即使只打了空格或換行，也保留原本的游標操作。輸入法組字、選字、引用回覆、貼圖選單及訊息選單優先處理。搭配修飾鍵或長按連發時不切換。
- **未讀狀態**。方向鍵瀏覽不觸發捲到底部自動已讀。滑鼠點選及主動標為已讀沿用既有行為。

### 2026/12/16 本機驗證

此版沿用 LINEJS 3.6.14（見 [package.json](../package.json)）。[版本表](../README.md#jc-versions)列出各版操作差異。[專案索引](https://github.com/JasonLn0711/planning-everything-track/blob/main/data/projects/2026-12-liney-jc.md)連回 [12/16 日誌](https://github.com/JasonLn0711/planning-everything-track/blob/main/weeks/2026-W51/days/2026-12-16.md#liney-jc)與 [W51 驗收安排](https://github.com/JasonLn0711/planning-everything-track/blob/main/weeks/2026-W51/weekly-plan.md#liney-jc)。

| 檢查 | 結果 |
| --- | --- |
| 資料庫與選取 | `node_modules/.bin/bun test` 共 528 項通過。測到 72 小時邊界、未來時間、占比與總量順序相反、同分、五人上限、不同帳號、收回與空白訊息。 |
| 介面與操作 | `scripts/jc-preview-check.mjs` 以模擬聊天室驗證頭像、勾選、換搜尋詞、取消、兩位收件人 ID、篩選清單、首尾、焦點、草稿、組字及未發出已讀請求。Electron 訊息操作另以 1190 與 760 像素寬度檢查。範例畫面保存在本機 `release-electron/preview-1.8.0/`。 |
| 建置與升降版 | TypeScript 通過，lint 有 18 個警告。Worker、封裝、Phase 3 安全檢查通過。隔離資料從穩定版升級、回退、再升級，三次都檢查 30 個欄位。 |
| 本機啟動 | 桌面、登入自動啟動、登入前服務均指向 `1.3.25-jc.10`。重啟後確認執行檔路徑、單一資料庫持有程序、app.asar 及 Worker 內容。v1.4.0 的程式、app.asar 與安裝包通過原始校驗。 |

安裝包 `LineyJC-Electron-Preview-1.3.25-jc.10-amd64.deb` 的 SHA-256 為 `c9533b893d15376cbbe99fe51adbb5e66147d19ff1a885f242ff08347f778319`。

這次使用模擬收件人。真實轉傳、發送端已讀回條及冷開機後交接留待指定環境驗收。

<a id="copy-messages"></a>

## v1.9.0 複製單則訊息與連續對話

[單則與連續複製圖解](../README.md#copy-messages) · [回覆與轉傳圖解](../README.md#jc-message-actions)

| 想複製的範圍 | 操作 | 剪貼簿內容 |
| --- | --- | --- |
| 一則訊息 | 滑鼠移到訊息上，點「轉傳」旁的雙方框圖示 | 保留原文、換行及空格 |
| 一段對話 | 在第一則訊息上按住滑鼠左鍵約 0.35 秒，看到淡綠色反白後往下拖，到最後一則放開 | 依對話順序附上每則的本機日期、時間和發言者 |
| 部分文字 | 按住後立刻拖曳反白，再按 Ctrl+C | 只取反白文字 |

長按後可往回調整範圍，在清單上下緣停留會自動捲動。上方提示顯示選取則數。放開前按 Esc 或切換視窗會取消。只長按一則再放開會保留剪貼簿原有內容。

以下是以範例姓名和訊息示範的貼上結果。

```text
[2026-12-16 14:08] 小晴: 週五下午方便嗎？
[2026-12-16 14:09] Jason: 三點可以。
```

發言者使用顯示名稱。自己的名稱缺漏時顯示「您」，對方缺漏時使用私聊名稱或群組成員稱呼。媒體以文字標籤、檔名及可用說明呈現。已收回訊息只保留收回提示，原文需另從「查看原文」複製。複製的文字會進入系統剪貼簿，貼上前可核對姓名與內容。

[版本表](../README.md#jc-versions) · [格式與遮蔽規則](../src/lib/chat-history.ts) · [拖選操作](../src/lib/use-message-copy.ts) · [介面測試](../scripts/jc-preview-check.mjs)

### 2026/12/16 複製功能驗證

- 529 項測試通過。隔離瀏覽器實際讀回四則混合對話及跨畫面連續 14 則訊息，核對順序、姓名、時間和收回提示，並驗證 Esc 取消及快速反白保留剪貼簿。Electron 在 760 與 1190 像素寬度各核對自己和對方的單則文字。
- v1.9.0 使用 LINEJS 3.6.14。安裝包 `LineyJC-Electron-Preview-1.3.25-jc.11-amd64.deb` 的 SHA-256 為 `10a3dd8e76a330aabe2ae74a856b6e9c62fff584b95042e20bd3f616ff7f8100`。封裝、隔離升降版及 Phase 3 檢查通過。本機桌面與啟動入口已更新，v1.4.0 校驗通過。

<a id="jc-110"></a>

## v1.10.0 本機工具與 ARM64 預覽｜2026-12-17

> /goal 請詳實規劃並徹底執行 v1.10.0 ，並保留這個版本的 profile

[需求與設計](superpowers/specs/2026-12-17-jc-v1.10.0-design.md) · [版本路線](JC-SDK-PLAN.md) · [本機 API](#local-api-v1)

### 使用與資料保留

當時安裝為 Preview 1.3.25-jc.12。程式、桌面選單、已啟用的登入啟動項與選用的兩個 CLI 名稱共用 `~/.local/opt/liney-jc-current`。既有 v1.9.0 程序繼續執行，完整結束後從選單重開才會載入新版。兩版共用原有 Preview 資料、設定與系統金鑰圈。切勿同時開啟兩個版本操作同一個 profile。

此次保留原始資料目錄和 SQLite 檔案，切換前後比對目錄與資料庫 inode 相同。未搬移、重設、匯出或複製執行中的私人 profile，沒有建立獨立時間點備份。保留舊版程式與安裝包只能復原程式版本，無法回到較早的聊天資料狀態。未變更聊天室授權，也未啟動登入前服務。

使用 Node.js 22 以上。安裝器的 `--install-cli` 選項嘗試建立 `~/.local/bin/liney-jc` 與 `~/.local/bin/liney`，遇到同名命令會略過。若 PATH 未包含該目錄，請使用完整路徑。只用桌面時不需另裝 Node。

```sh
liney-jc --version
liney-jc doctor --json
python3 scripts/jc-install-preview.py --check --json
```

`doctor` 不連線、不使用金鑰。目錄與 socket 權限正常不代表已登入。已獲授權並透過秘密管理工具注入金鑰後才使用 `liney status`。設定的「本機工具」可複製檢查指令。聊天室預覽的 Agent 區塊可先選擇操作，再確認授權、換發或撤銷。換發會使原金鑰失效。工具僅能閱讀授權快取或準備草稿，人工確認仍由桌面處理。

`--error-json` 讓 CLI 在 stderr 提供安全代碼。1 代表服務拒絕或原因未明，2 為輸入問題，3 為本機環境或金鑰問題，4 為尚未連線，5 表示寫入結果未明，130 表示中斷。寫入後中斷先核對桌面草稿。舊模式一般失敗仍回傳 1。MCP 沿用 JSON-RPC。

### 原生建置、安裝與回退

使用 Ubuntu 的原生架構環境，準備 Node 22+、Bun 1.4.4、編譯器、Node 標頭、libsecret-1-dev、pkg-config、dpkg 及桌面驗證工具。本次 GX10 使用 Node 24.22.0、Bun 1.4.5 執行鎖檔安裝，專案提供的 Bun 為 1.4.4。ARM64 使用上游 v0.1.3 aarch64 封存檔，amd64 保留原有固定摘要。每個架構在獨立乾淨目錄執行。

```sh
bun install --frozen-lockfile
node node_modules/electron/install.js
node scripts/electron-build.mjs preview dir
python3 scripts/jc-user-deb.py
bun website/build.mjs
bun test --timeout 30000
```

本機封裝以相同的 preview dir 參數指定已核對的 Electron 45.7.0 本機解壓目錄。建置產物位於忽略追蹤的 `release-electron/`。這個 DEB 供個人安裝器使用。安裝器支援指定可信 SHA-256，或以 `--trusted-key PUBLIC.pem` 核對相鄰 `.deb.sha256` 的 OpenSSL SHA-256 分離簽章 `.deb.sha256.sig`。信任根需由獨立途徑取得。測試金鑰僅供隔離驗證，此次本機包未以正式發布金鑰簽署。

GX10 本機包 `LineyJC-Electron-Preview-1.3.25-jc.12-arm64.deb` 的 SHA-256 為 `54b19103fc00b26cf27e6b133b814091360d529f9f0b62c86f7e3904fddec82e`。其他建置請用該次獨立可信的摘要。

**回退**。先完整結束桌面與任何受管背景程序，檢查設定檔與原金鑰圈可用。下列命令只適用這台主機保留的已核對 v1.9.0 ARM64 安裝包。舊版沒有新 CLI 啟動器，先移除受管命令。移除命令不會撤銷權限。

```sh
python3 scripts/jc-install-preview.py --remove-cli
python3 scripts/jc-install-preview.py \
  release-electron/rollback/LineyJC-Electron-Preview-1.3.25-jc.11-arm64.deb \
  0d83f68370e773596cecc7240c8033933fee518754060e9e8559b74ffbd9493b
```

### 驗收對照

| 項目 | 觀察與範圍 |
| --- | --- |
| T01、T02 | Ubuntu 24.04.5 ARM64 的本機 DEB 與封裝後五個 helper、wallet、SQLite 架構檢查通過。安裝檔、Worker、app.asar 及工具檔案與輸出相符。Xvfb 隔離啟動顯示 sandbox、登入視窗、bridge、Engine pong 正常，CSP 違規 0。使用現有受信任沙箱，原生快捷鍵輸入略過。SBOM 426 個元件。 |
| T03、T04 | [安裝測試](../scripts/jc-cli-install-check.sh)涵蓋含空白路徑、錯誤摘要、合成簽章及遭改動的清單、同名保護、重裝、移除、缺 Node、注入失敗後還原。CLI 從其他目錄啟動，缺金鑰診斷和 JSON 錯誤通過。 |
| T05–T07 | [自動化](../engine/automation.test.ts)、[本機歷史](../engine/local-history.test.ts)、[CLI](../tests/jc-cli.test.ts)涵蓋合成授權、隱藏與收回、唯讀拒絕、人工接手、版本衝突、回覆遺失與不自動重試。私有 D-Bus 下 locked 和 wallet 兩種啟動均通過，重開後保留合成草稿。 |
| T08 | [瀏覽器測試](../scripts/jc-preview-check.mjs)以 JC_TOOLS_CHECK=1 驗證取消、唯讀、撤銷、設定頁與複製診斷命令。原預覽、複製、審稿、Esc 和明確已讀流程通過。使用合成內容與模擬 bridge。 |
| T09、T10 | 隔離環境通過原生加密資料離線升級與重啟、一般 SQLite 無法讀取、敏感標記掃描與無 IP socket 呼叫檢查。以[升降版測試](../scripts/jc-upgrade-check.py)在可拋棄副本中完成 jc.11 → jc.12 → jc.11 → jc.12，三次檢查各保留 30 個設定欄位，回到新版仍讀到測試歷史。此測試包含人工建立的舊資料表情境。 |
| T11 | 同機兩版交錯，各 10 次 Xvfb 隔離設定檔啟動至 smoke 整體結束中位數 1416 與 1430.5 ms。包含測試與結束成本，並非視窗可用時間。 |

[工具延遲測試](../scripts/jc-cli-bench.ts)以兩版安裝目錄為參數，使用同一個新版合成服務、加密測試資料庫、20 室共 10,000 則資料。每輪每版各暖機 5 次、量測 100 次查詢，每次取 30 則。SDK 在 Bun 內執行，CLI 直接由 Node 執行 liney.mjs，未含 shell 啟動器。單位為毫秒。

| 輪次 | SDK p95 舊 → 新 | CLI p95 舊 → 新 |
| --- | --- | --- |
| 1 | 0.380 → 0.427 | 35.943 → 36.631 |
| 2 | 0.385 → 0.408 | 35.711 → 36.655 |
| 3 | 0.370 → 0.378 | 36.196 → 35.621 |

第一輪 SDK p95 增幅 12.4%，觸發 10% 審查條件。後兩輪增幅約 5.9% 與 2.3%，未持續超標。保留逐次權限檢查，後續以獨立原生主機複驗。完整 Bun 測試 531 項通過，0 失敗，4,770 次斷言。靜態檢查仍有警告。

**尚未完成的發布條件**。AMD64 與雙架構 CI 尚未實跑。仍需乾淨主機替代沙箱、Wayland、原生影音、長時間閒置及同步回復、完整斷電復原與正式簽章驗證。人員可用性、完整無障礙、指定 Agent 實接及第二帳號已讀觀察各自驗收。未取得這些證據前維持本機預覽，後續版本不自動啟動。

<a id="jc-111"></a>

## v1.11.0 草稿交接與共用 Local API｜2026-12-17

> /goal 請詳實規劃並徹底執行 v1.11.0，並保留這個版本的 profile.

[需求與設計](superpowers/specs/2026-12-17-jc-v1.11.0-design.md) · [API 參考](JC-LOCAL-API.md) · [v1.10.0 基準](#jc-110) · [版本紀錄](../electron/jc-releases.json)

### 版本與使用方式

GX10 已安裝 Liney JC Preview v1.11.0（1.3.25-jc.13、SDK 1.1.0、Local API v1）。兩個 CLI 名稱、應用程式選單與原先已啟用的登入啟動項都指向受管的 current 連結。安裝期間執行中的 v1.10.0 視窗繼續運作。完整退出後從選單重開才會載入新桌面，縮到系統匣仍會保留原程序。

1. 在列表按灰色眼睛，查看「回覆草稿」。沒有草稿時不會增加欄位。主聊天頁和一般輸入框沿用原操作。
2. 選「審閱與編輯」。工具在你修改前更新時，畫面會載入最新內容。已經動筆時，保留你的文字，另列新版。選「採用新版」或「保留我的文字」後才恢復操作。選擇本身不會寫入或送出。
3. 「儲存並接手」會把草稿改為桌面本人管理，原工具無法再查詢、修改或刪除這份草稿。送出是獨立操作，請先核對收件聊天室及編輯框全文。倘若原訊息已收回，編輯框可供複製，原回覆不可再送出。
4. 失聯時按「重新檢查」。畫面會讀取現有草稿及待送狀態。若仍無法確認，請勿重複送出。撤銷或換發金鑰會影響該室共用金鑰的所有工具，不能追回已交付的內容。

![合成聊天室的草稿衝突](images/jc-draft-handoff.png)

*隔離測試以合成訊息呈現兩份文字。選好內容後仍須另行儲存或確認送出。*

圖中是實作後的 React 預覽，使用模擬 bridge 和虛構訊息。比較完成前，「儲存並接手」與「確認送出」均停用。右下角「標為已讀」仍是另一個操作。

### 實作與設計差異

- [操作定義](../contracts/local-v1/definitions.mjs)與[共用檢查器](../contracts/local-v1/runtime.mjs)產生可獨立封裝的 contract.mjs、SDK 宣告與 API 參考。CLI 說明和 MCP schema 由同一份定義建立。修改後執行 `node scripts/jc-contracts.mjs`，以 `npm run jc:contracts` 檢查差異。CI 已加入檢查，尚未在遠端執行。
- [Engine 資料庫](../engine/database.ts)沿用現有結構，讀取使用一致快照，寫入以交易核對帳號、聊天室、擁有權和版本。保留最近 N 筆的篩選順序，以及跨室時間相同時按金鑰首次出現順序截取。原有桌面媒體、收回提示與已讀權限仍獨立。工具的八項操作未增加傳送、授權或已讀能力。
- [草稿元件](../src/components/DraftReview.tsx)由原有 [RoomPreview](../src/components/RoomPreview.tsx) 載入。授權來源只在桌面顯示。取消或關閉會先確認未儲存的變更。鎖定遮蔽預覽並清除金鑰，切換帳號或登出關閉預覽。不寫入第二份編輯歷史。
- [送出復原](../engine/outbox.ts)保留一般訊息的重試政策。新版核准的草稿在既有待送 fingerprint 加入 draft 前綴。重啟或要求重試時，若仍在 sending 或 unknown，只查核同步結果，未確認時保留待送紀錄。舊版不識別這項保護，回退前先處理未決傳送。服務端沒有提供本次測試能證明的端到端單次送達保證。
- [CLI](../automation/liney.mjs) 的結構化診斷沿用 v1.10.0 退出碼。按 Ctrl+C 時，已派送的寫入提醒核對並退出 130。唯讀中斷不報寫入警告。新服務可回覆 rejected 或 unknown。舊服務的一般拒絕仍保留 UNAVAILABLE，不能據此判斷某筆草稿已被移除。

<a id="jc-111-profile"></a>

### Profile 與回退

沿用 `~/.local/share/liney-jc-preview`、`~/.config/liney-jc-preview` 及原系統金鑰圈。安裝前後比對資料目錄、liney.sqlite 與設定目錄的裝置號、inode 及權限一致，權限依序為 0700、0600、0700。未開啟私人資料庫、讀取聊天、匯出金鑰或複製執行中 profile。這是原地保留，沒有另建可還原歷史時間點的私人快照。舊版執行檔、app.asar、Worker 及 CLI 檔案摘要維持一致。

若要回退，先停止工具寫入，核對待送及未決操作，完整結束桌面與背景程序。以下指令只適用此次保留的本機 ARM64 安裝包，會更新程式選擇，保留既有資料。不要同時讓兩個版本寫入同一個 profile。

~~~sh
python3 scripts/jc-install-preview.py \
  release-electron/rollback/LineyJC-Electron-Preview-1.3.25-jc.12-arm64.deb \
  54b19103fc00b26cf27e6b133b814091360d529f9f0b62c86f7e3904fddec82e
~~~

### 建置、驗收及證據範圍

本機 ARM64 安裝包為 `release-electron/LineyJC-Electron-Preview-1.3.25-jc.13-arm64.deb`，SHA-256 為 `ae45523dd8345d705ef9733ef2035fbced9d276ca121b370d7260b25d6955ed5`。以 Node 24.22.0、Bun 1.4.4、Electron 45.7.0 與現有鎖定依賴建置，LINEJS 3.6.14。可執行檔、app.asar、Worker、六個工具檔案比對通過。SBOM 共 426 個元件。未正式簽章。

| 驗收 | 本機觀察 |
| --- | --- |
| T01–T03 | [契約測試](../tests/jc-contract.test.ts)逐一比對 SDK、CLI、MCP 八個操作，以不同副本的 ID 對照結果。驗證回傳白名單、收回、隱藏、搜尋萬用字元及第 100 筆換序。 |
| T04–T05 | [授權測試](../engine/automation.test.ts)與契約測試覆蓋唯讀拒絕、共用與撤銷金鑰、換發、跨帳號拒絕、過期版本、人工接手及重複核准。 |
| T06–T07 | [畫面測試](../scripts/jc-preview-check.mjs)覆蓋連續更新、兩種選擇、移除、鎖定、取消、核對及雙擊送出。合成失聯測試的傳送函式共呼叫一次。[CLI 測試](../tests/jc-cli.test.ts)確認 SIGINT、破損回覆、版本不符及遺失回覆的處理。 |
| T08 | [升降版](../scripts/jc-upgrade-check.py)設 JC_CHECK_DRAFTS=1，隔離使用者、桌面與金鑰圈。jc.12 → jc.13 → jc.12 → jc.13 保留 30 個設定欄位、第 2 版草稿、回覆目標、未讀及撤銷狀態。新舊封裝 CLI 分別可對另一版服務閱讀與建稿。 |
| T09 | 私有 D-Bus、加密離線讀取、敏感標記掃描、一般 SQLite 拒讀與無 IP socket 呼叫檢查通過。繁中、英文及泰文測試涵蓋窄視窗、輸入法事件及新舊文字衝突。另在繁中介面設定 200% CSS 縮放，以 Tab 切換兩個選項、Enter 保留自己的文字，確認內部無水平溢出。 |
| T10 | ARM64 封裝在 Xvfb 上以受信任的系統沙箱通過登入畫面、bridge、Worker pong、六個輔助程式及零 CSP 違規檢查。安裝後以獨立測試目錄從 current 再次啟動，確認同一組結果並複核原有 profile 識別。未注入原生快捷鍵。原始 Electron 目錄的沙箱權限不適用，改在隔離副本連結本機受信任沙箱後，聊天操作測試通過。 |

完整 Bun 測試 539 項通過，0 失敗，共 4,972 次斷言。靜態檢查保留 18 項既有警告，草稿與預覽元件未新增警告。

### 效能與限制

在同一台 GX10 使用 Xvfb 交錯啟動兩個封裝，各 10 組全新合成 profile 和 10 組同目錄再次啟動。v1.10.0 與 v1.11.0 的全新啟動中位數同為 1,421.5 ms，再次啟動分別為 1,258 與 1,235 ms。這裡量測至 smoke 程序結束，包含固定等待與驗證開銷，沒有清除作業系統快取。

[工具量測](../scripts/jc-cli-bench.ts)共用一個現版合成服務，採加密資料庫、20 室共 10,000 則訊息。先核對 8 路並行查詢，再分別暖機 5 次、交錯量測 100 次，每次要求 30 則。下表為最後封裝的 p95 毫秒數，左側為 v1.10.0，右側為 v1.11.0。SDK 由 Bun 執行，CLI 由 Node 直接執行，啟動器包含 shell 與 Node 版本檢查。

| 輪次 | SDK | CLI | 啟動器 |
| --- | --- | --- | --- |
| 1 | 0.367 → 0.358 | 36.849 → 37.923 | 54.922 → 58.370 |
| 2 | 0.356 → 0.376 | 36.682 → 37.614 | 57.541 → 58.709 |
| 3 | 0.349 → 0.359 | 36.149 → 37.839 | 56.108 → 59.212 |

第一個候選包的首輪 SDK p95 由 0.341 增至 0.377 ms，依未四捨五入數據約增加 10.9%。後兩輪未持續超標，最後封裝三輪各入口也都低於 10% 增幅。CLI 中位數在 22 至 34 ms 間波動，未主張速度改善。

另在隔離登入畫面各取 10 分鐘、每 5 秒記錄一次程序樹。v1.10.0 與第一個 v1.11.0 候選包的平均 RSS 加總為 665.13 與 665.97 MiB，CPU 約為單核 0.043% 與 0.047%。RSS 可能重複計入共用頁面。此項保留早期候選包的樣本，未代表最後封裝登入實帳後的背景同步負載。

本機驗收僅涵蓋 Ubuntu ARM64 Preview。仍待獨立 AMD64 環境、Wayland、全新主機沙箱、實體輸入法與螢幕閱讀器、五人可用性測試、實帳 Agent、第二帳號已讀觀察、長期登入同步及正式簽章。未更動真實聊天室授權，未向 LINE 傳送測試訊息。原始碼可從 [v1.10.0 基準](https://github.com/JasonLn0711/Liney-jc/tree/1963438208380ef947221874d4e4e1ada4da10bb)及[本版版本表](../electron/jc-releases.json)追溯。安裝包留在本機，尚未建立正式 Release。
