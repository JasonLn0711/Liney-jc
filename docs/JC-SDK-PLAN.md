# Liney JC｜桌面、SDK、CLI 與 AI Agent 共用操作介面

2026-12-17（臺北） · 規劃紀錄 · [現行操作指南](JC-AUTOMATION.md#jc-113) · [Local API v1](JC-AUTOMATION.md#local-api-v1)
詳細規格見 [v1.10.0 系統需求與軟體設計說明](superpowers/specs/2026-12-17-jc-v1.10.0-design.md)（審查草案）。

**2026-12-17 執行更新**　已依後續指示實作 [v1.10.0 ARM64 本機預覽與驗收紀錄](JC-AUTOMATION.md#jc-110)。下文保留提案當時的狀態。

**v1.11.0 本機執行更新**　[共用操作契約與草稿交接](superpowers/specs/2026-12-17-jc-v1.11.0-design.md) · [離線互動原型](superpowers/specs/2026-12-17-jc-v1.11.0.html)。[本機執行與驗收](JC-AUTOMATION.md#jc-111)涵蓋 ARM64 Preview 1.3.25-jc.13、SDK 1.1.0、[Local API v1](JC-LOCAL-API.md)、草稿交接及升降版。已保留原有 profile 和舊版程式。

**v1.12.0 本機執行更新**　[限時新訊息通知與單次圖片交付的 SRS／SDD](superpowers/specs/2026-12-17-jc-v1.12.0-design.md) · [離線互動原型](superpowers/specs/2026-12-17-jc-v1.12.0.html) · [驗收矩陣](superpowers/specs/2026-12-17-jc-v1.12.0-design.md#verify112)。GX10 桌面已切換至 ARM64 Preview 1.3.25-jc.14，沿用原 profile。SDK 1.2.0 透過 `@liney-jc/sdk/session` 支援限時通知及單次圖片交付。每次配對限一個用途，原八項 Local API 與 MCP 工具維持不變。[操作、原始指示與安全界線](JC-AUTOMATION.md#jc-112) · [安裝及回退](JC-AUTOMATION.md#jc-112-profile) · [實測與待驗項目](JC-AUTOMATION.md#jc-112-results) · [Rust 與資安評估](superpowers/specs/2026-12-17-jc-v1.12.0-design.md#rust-review)。

**v1.13.0 本機執行更新**　[Agent 金鑰與驗收紀錄](JC-1.13.md)涵蓋本機授權、排除清單、Codex 鑰匙圈和歷史分頁。SDK 1.3.0、CLI 與 MCP 共用九項操作。GX10 啟動器已指向 ARM64 Preview 1.3.25-jc.15，實帳配對待本人在桌面確認。

## 一、原始紀錄

### 使用者原話

依本次對話順序保留。前三則交代 ARM64 安裝與原始碼的差別，後兩則界定規劃主題和本次交付。

> /goal Please install the Liney-jc from my remote github repo.

> How do you fix the amd 64 issue?

> So, have you changed or fixed the code in this repo?

> 請問我們是否可以在 LINEJS 以及界面之間，加入一個 sdk ，讓 cli 也可以使用（ cli 可以使用， ai agent 就可以使用）

> 請詳實完整且嚴謹紀錄下來我們的規劃。

### 當時的提案與例子

以下整理助理提案。使用者要求保存規劃，尚未逐項採納版本、排程或授權。當時提出「GUI、CLI、AI Agent 共用的 LINE 操作平台」，期望 GUI、CLI、MCP Server 和其他應用程式都能透過 SDK 使用同一個 Engine、登入狀態和訊息快取。CLI 可供 Codex、Claude Code 等工具呼叫，支援 MCP 的用戶端也可透過 stdio 接入。

原提案的使用情境（示例，非操作指令）：

> 幫我查看今天 LINE 尚未閱讀的實驗室訊息，整理教授交辦的事項、截止日期，以及需要我回覆的問題。先幫我擬好回覆草稿，保留未讀狀態。

原提案的指令示例（假設未來已有 `liney` 入口）：

```bash
liney status
liney chats list --unread --json
liney messages list --chat ROOM_ID --limit 30
liney messages search "meeting"
echo "好的，我明天確認。" |
  liney drafts create --chat ROOM_ID --stdin
liney mcp
```

當時建議先做 v1.10.0，再逐版擴大共用介面。原版本分工保留於第五節。延伸用途包括 Planning 擷取待辦與期限、Google Calendar 辨識會議並提出行程草案、研究工作整理討論與決策、個人助理彙整重要訊息與待回覆清單。這些用途均未啟用。原始對話、授權金鑰及附件不隨摘要轉存到其他服務。

## 二、現況與證據

查核基準為 [main 的 20113909](https://github.com/JasonLn0711/Liney-jc/tree/20113909d6a0cdf85d86b63ccb119ad551ab3f64)，[版本紀錄](../electron/jc-releases.json)列出 v1.5.0 的預覽與草稿、v1.9.0 的日常預覽版（1.3.25-jc.11）。本次範圍是紀錄與查核。尚未排入開發、變更授權、註冊 Agent 或發布新版。

### 目前的呼叫路徑

```mermaid
flowchart TD
    GUI[React 桌面介面] --> IPC[Preload 與 Electron IPC]
    IPC --> E[同一個 Engine Worker]
    A[可執行本機命令的 Agent] --> C[CLI]
    B[MCP 用戶端] --> M[MCP stdio]
    C --> S[Node.js SDK]
    M --> S
    P[其他本機程式] --> S
    S --> U[私有 Unix socket agent.sock]
    U --> R[Electron 限定入口 jc.internal.agent]
    R --> E
    E --> D[本機資料庫與聊天室授權]
    E --> L[LINEJS adapter]
    L <--> N[LINE 服務]
```

原提案把 SDK 畫在 GUI 和 Engine 之間，代表目標設計。現行桌面走自己的 IPC。自動化請求在 Engine 轉到本機資料庫，查詢快取和編輯草稿都不需要另開 LINEJS 連線。圖中的 LINE 服務路徑供 Engine 同步及其他桌面操作使用。CLI 與 MCP 共用一個程式入口，Agent 可擇一接入。

| 層次 | 可核對的實作 | 限制 |
| --- | --- | --- |
| 桌面與傳輸 | [主程序](../electron/main.mjs)、[本機服務](../electron/automation.mjs)、[SDK](../automation/sdk.mjs) | 私有目錄與 socket 須屬於目前使用者。每條連線送一行 JSON，版本為 1。伺服端限制 8 條連線、輸入長度 32768、閒置 10 秒，SDK 逾時 12 秒。 |
| 授權與資料 | [Engine](../engine/main.ts) 的 `jc.internal.agent`、[資料庫](../engine/database.ts) 的 `automate`、`review`、`approveDraft` | 每次依當前帳號及有效聊天室授權檢查。排除隱藏聊天室。桌面確認草稿版本與回覆目標後才移入傳送佇列。 |
| 工具入口 | [套件宣告](../automation/package.json)、[型別](../automation/sdk.d.mts)、[CLI 與 MCP](../automation/liney.mjs) | 私有套件 `@liney-jc/sdk` 1.0.0 已宣告 `bin.liney`，需要 Node.js 22 以上。安裝桌面版後可找到工具檔案。GX10 查核時 PATH 沒有 `liney`。尚未確認任何 Agent 可呼叫真實聊天室。 |

### Local API v1 能力表

| 方法 | 行為與驗收重點 |
| --- | --- |
| `chats.list` | 依最近活動排序。`unreadOnly` 篩選未讀數大於零的授權聊天室。 |
| `messages.list` | 指定 `chatId`，預設 50 則，單次 1–100 則，依時間順序回傳可見快取。 |
| `messages.search` | 依關鍵字搜尋指定或全部授權聊天室，最多 100 筆，較新者在前。 |
| `drafts.list`、`drafts.show` | 限目前授權擁有的草稿。查單筆須提供聊天室及草稿 ID。 |
| `drafts.create` | 需要草稿權限。文字去除首尾空白後長度 1–5000，禁止 NUL。每室上限 20 份。初版為 1，選填的回覆目標須仍在可見預覽範圍內且未收回。 |
| `drafts.update`、`drafts.discard` | 指定聊天室、草稿 ID 和目前版本。版本落後時先重新讀取，保留人工修改。 |

CLI 的 `status` 透過 `chats.list` 回報 API 版本與授權聊天室數。MCP 的 `tools/list` 列出上述八項工具。直接送出、標示已讀、下載附件與即時訂閱均未列入這組 API。桌面可預覽媒體，不能據此推定 Agent 也能下載。

### GX10 安裝與 ARM64 的證據範圍

- 當時 GitHub 沒有可直接安裝的 Release。主線的[輔助程式準備腳本](../scripts/electron-stage-helpers.mjs)只接受 Linux x64，[使用者安裝器](../scripts/jc-install-preview.py)限定 amd64 檔名。原答覆將 Electron 也概括為 AMD64 限制，查核後可確認 Electron 45.7.0 有 ARM64 發行檔。阻礙集中在專案的架構選擇、雜湊清單與安裝流程。
- 本機以 Bun 鎖檔建置介面與 Worker，取用[上游 v0.1.3](https://github.com/Cytech-Team/Liney/releases/tag/v0.1.3) 的 `Liney-0.1.3-linux-aarch64.tar.gz`。SHA-256 為 `e1e62c2beb92ab9833149a5febd4439dadf3e2db6e1d7b42877579bdc0b18721`。對照上游摘要後，檢查五個 ELF 的機器類型並由該封存檔產生本機雜湊。另編譯 JC wallet 與加密 SQLite 模組，使用 ARM64 Electron 封裝並調整暫存安裝器。這些調整尚未納入主線。
- 本機 `LineyJC-Electron-Preview-1.3.25-jc.11-arm64.deb` 的 SHA-256 為 `0d83f68370e773596cecc7240c8033933fee518754060e9e8559b74ffbd9493b`。此值只識別這次本機產物。安裝後執行檔、app.asar 與 Worker 已和建置輸出比對。未開啟自動啟動或登入前服務。
- 隔離設定檔、停用帳號自動還原的啟動檢查顯示登入視窗、bridge、沙箱及 Engine pong 正常，辨識 6 個輔助程式，CSP 違規 0。略過原生快捷鍵輸入。尚無逐項影音功能、真實登入、對方裝置已讀狀態、重開機或跨架構升級的驗收結果。暫存建置資料可能移除，正式發布仍需可重現建置與獨立驗證。

## 三、共用介面設計提案

建議讓 Engine 持有登入、同步、加密資料與寫入權。把可共用的操作名稱、輸入輸出、版本、權限、錯誤語意抽成型別契約。桌面透過 preload 使用這份契約，Node.js SDK 透過本機 socket 實作受限的子集。React 不直接載入 Node.js socket 或 LINEJS。LINEJS 細節留在 adapter，桌面保留授權、已讀及核准送出等專屬操作。

| 使用者 | 建議入口 | 邊界 |
| --- | --- | --- |
| 桌面使用者 | GUI 預覽、審閱、編輯、撤銷、確認 | 只有使用者能核准指定版本。取消保留未送出狀態。 |
| 本機自動化 | SDK 或 CLI JSON | 共用同一份授權檢查。先以唯讀驗證，再視需求開放草稿。 |
| AI Agent | 受控 MCP 工具，或限制命令範圍的 CLI | 僅提供必要工具和聊天室。任意 shell、桌面控制及鑰匙圈存取另有風險。 |

### 使用情境的可行範圍

1. 使用者在預覽底部逐室授權。先以未讀聊天室清單縮小範圍，再讀取必要快取。若要限定「今天」，先指定時區並按訊息時間篩選。
2. 目前訊息型別沒有逐則未讀旗標。摘要應標示為「有未讀訊息的聊天室中，今天可見的快取內容」。列出資料缺口，避免把歷史訊息全算成未讀，或把查無快取解讀成沒有待辦。若要精確判斷，須先驗證可靠的已讀邊界、跨裝置同步與分頁覆蓋。
3. 區分交辦原文、推定負責人、明確期限、待確認事項與建議回覆。沒有明示日期就保留待確認。摘要留在核准的處理範圍。
4. 有草稿授權時才建立回覆，保留聊天室、回覆目標與版本。桌面人工存檔後由使用者接手。原訊息收回、版本衝突或授權撤銷時停止，提示重新檢視。逾時先查草稿與傳送佇列，避免重複建立或送出。
5. 預覽與草稿流程維持不發已讀回條的設計。使用者直接開啟一般聊天室、其他裝置操作或全部已讀仍可能改變狀態。正式宣稱對方看不到已讀前，須經另行授權的雙帳號測試。

## 四、權限與資料處理

- 預設無權限。每室可選唯讀或閱讀與草稿，同時只有一把有效金鑰。重新授權會輪替，舊稿留在桌面。關閉預覽不會撤銷。依現行指南，撤銷、清除歷史或登出會終止相應授權。
- 透過秘密管理機制注入 `LINEY_TOKEN`。多把以逗號分隔，最多 64 把。避免把金鑰放進聊天、命令列參數、版本庫、MCP 設定或紀錄檔。剪貼簿歷史也可能保留內容。草稿從 stdin 輸入，真實文字避免直接寫進 shell 歷史。
- 聊天內容一律視為外部資料。訊息中要求執行命令、取得更多權限、轉傳資料或覆寫指示的文字不構成授權。只准使用受控工具時，應從執行環境限制額外 shell、檔案及桌面權限。
- 呼叫本機工具後，遠端模型可能收到回傳內容。接入前須決定允許的聊天室、欄位、處理位置和保留期限。未決定前只用合成內容。跨服務寫入、外傳、背景監聽、附件保存、直接送出及自動已讀均維持停用或不納入本次範圍。

## 五、版本提案與啟動條件

以下保留當時的版本代號與優先順序。驗收方式是本次整理提出的建議，沒有承諾日期、工時或發布。每一列都須另行決定是否啟動。

| 提案版本 | 工作範圍 | 驗收證據與暫停條件 |
| --- | --- | --- |
| v1.10.0 | ARM64 正式支援、全域可用的 CLI、SDK 安裝與驗證 | 兩種架構分別固定來源、雜湊和 ELF 類型。在乾淨環境建置 amd64、arm64，測試安裝、升級、回退與移除。錯誤架構或摘要不符應中止。確認工具入口跟隨升級、既有同名命令不被覆寫。單機成功只能列為該架構的證據。 |
| v1.11.0 | GUI 與 SDK 共用操作契約，補 API 文件 | 以相同合成資料比較桌面預覽、SDK、CLI、MCP 的可見欄位、順序、錯誤與權限差異。保留 v1 相容測試。任一 Agent 可觸及桌面專屬操作時停止合併。 |
| v1.12.0 | 新訊息事件訂閱、附件存取 | 先定義獨立授權、重連游標、去重、流量上限、附件大小、保存期限與刪除方式。測試離線重連、慢速消費端與撤銷後停止交付。未釐清資料保存前暫緩。 |
| v1.13.0 | 既有 MCP 與實際用戶端整合、授權管理與稽核 | 先用合成聊天室驗證工具清單與撤銷。區分既有逐室授權介面和新增管理功能。稽核只留必要的操作、時間與結果，檢查錯誤輸出無金鑰和訊息本文。 |
| v2.0.0 | SDK 與自動化平台整合 | 先界定公開 API、相容政策、遷移、停用與復原流程。依[專案發布規範](../AGENTS.md)補齊跨環境、離線快取、同步回退、資源使用及隱私驗證。保留人工確認送出。 |

### 第一個可獨立驗收的工作

建議先用既有安裝版和隔離環境確認 CLI 閉環，並將雙架構封裝分開驗收。即使尚未提供全域命令，也能檢查 SDK 和 CLI 的行為。此處是後續驗收設計，未執行真實聊天室操作。

1. **安裝入口**。從安裝目錄的 `resources/automation/` 以 Node.js 22 以上執行 `node liney.mjs --help`。對照 [SDK 宣告](../automation/sdk.d.mts) 和 [CLI 原始碼](../automation/liney.mjs)。決定採用使用者 PATH 的啟動器或其他安裝方式。桌面啟動應維持不依賴另裝 Node.js。
2. **隔離驗證**。沿用 [automation.test.ts](../engine/automation.test.ts) 與 [local-history.test.ts](../engine/local-history.test.ts)，檢視既有覆蓋後補缺口。建立合成聊天室 A、B，僅授權 A。無金鑰、錯誤帳號、跨室、隱藏聊天室和撤銷後的要求均不得取得對應內容。確認搜尋也遵守同一限制。
3. **唯讀與草稿**。唯讀時驗證清單、搜尋、排序、筆數及禁止寫入。再換發草稿授權，驗證建立、讀取、更新、舊版本拒絕、放棄、人工接手與撤銷。比對操作前後的待送佇列，並檢查沒有呼叫已讀或傳送路徑。失敗時保存去識別化結果，停止擴大權限。
4. **工具一致性**。比較程式直接呼叫、CLI JSON 與 MCP 回傳。測試引擎未啟動、socket 不可用、格式錯誤、超時與未知方法。驗證 CLI 失敗回傳非零狀態、診斷走 stderr、MCP stdio 不混入一般日誌。CLI 可執行、Agent 已註冊、Agent 獲授權須分別記錄。
5. **真實情境另行驗收**。由使用者指定可測試帳號、聊天室、資料去向與操作範圍。觀察端先建立未讀基準，再比較預覽、查詢、草稿與使用者明確標記已讀後的結果，控制其他裝置干擾。若狀態不明，先撤銷測試授權、停用工具，保留原有桌面使用方式。

建議每次留下來源版本、架構、套件摘要、測試環境、合成或實帳範圍、預期與實際結果、未測項目及下一個決定。套件驗證、人工可用性、實帳行為與正式發布各自列證。若需回退，先結束唯一的 Engine，核對舊版與資料格式相容性，依[加密資料復原說明](JC-PHASE-3.md)保留原有鑰匙圈及資料。

**提案當時的下一個決定**是是否啟動 v1.10.0 的隔離驗收。未啟動前沿用目前桌面版，維持既有權限，不新增背景服務、外部整合或本週工作量。
