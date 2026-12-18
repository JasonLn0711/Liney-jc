# Liney JC v1.14.0 更新設計與驗收

2026-12-18 · Preview · `1.3.25-jc.16` · LINEJS 3.6.14

[原始規劃](JC-1.14-PLAN.md)保留當時的查核、示意版本、流程圖與六階段規劃。[操作入口](UPDATE_FEED.md)說明可用範圍。這次在 Ubuntu amd64 完成本機測試版切換。正式簽章更新清單尚未上線。

## 版本與驗收證據

[逐版紀錄](JC-VERSIONS.md)保留 v1.0.0 至 v1.14.0 的功能、日期及建置編號。[v1.13.0 的授權與復原](JC-1.13.md)是本次升降版時核對草稿和既有權限的基準。新版沿用既有授權，工具配對仍由使用者決定。

| 需要確認的行為 | 可重現的檢查 |
| --- | --- |
| 只有核准的套件能進入安裝準備 | [簽章、拒絕條件與下載取消](../tests/jc-update.test.ts) · [隔離封裝檢查](../scripts/jc-feed-check.mjs) |
| 備份成功才輪替，失敗保留前兩份 | [切換與復原測試](../scripts/jc-switch-test.py) |
| 新舊版讀取同一份設定、歷史、草稿與授權 | [桌面升降版測試](../scripts/jc-upgrade-check.py) |

[四筆原始碼與文件提交](https://github.com/JasonLn0711/Liney-jc/compare/6edfb0f66f7ba91316e852b09abca47dc14a11ae...ac4b6f71afe9c38fe235685e8d122e4030125825)對應本機驗收版本。正式發布前另依[更新政策](UPDATE_FEED.md)確認 CI 產物、資料相容性與簽章清單。

## 採用的需求

> 1. 請詳實紀錄下來你剛剛的詳實規劃以及設計。
> 2. 請詳實並徹底執行 v1.14.0 的規劃以及設計，以軟體工程以及系統工程的角度，顧及 UX, UI, 資安等等。

> 並且請設計，我們的備份資料，只留下最近兩次的備份資料，其他舊資料都必須直接刪除。

使用者同意備份後切換本機測試版，沿用原 Profile。跨頻道搬移、替換系統套件、公開發布及 GitHub 權限變更各自需要獨立決策。

## 使用者流程與介面

1. 登入畫面可開啟「軟體更新」。登入後從「設定 → 關於」查看 JC 版本、套件編號、頻道、LINEJS 版本與最近一次成功查核時間。使用現有繁中、英文及泰文介面，發布說明沿用簽章中的文字。原提案提及的日文尚非應用程式支援語系。
2. 視窗顯示後 15 秒才進行啟動檢查。定期檢查每六小時到期，每五分鐘評估一次，休眠恢復與網路重連也會評估。啟動檢查、定期檢查分別可關閉。背景啟動、臨時 Profile 和開發環境皆不安裝。查無清單、查核失敗和已是最新版各有不同狀態。
3. 有新版時，設定按鈕顯示提示點。桌面通知可直接開啟更新頁。「稍後提醒」暫停通知六小時。畫面提供版本差異、大小、更新說明、下載百分比和取消。預設手動下載，啟用自動下載須透過原生對話框確認。
4. 下載完成後，使用者可選立即安裝或下次開啟時安裝。原生視窗預設取消，綁定當次看到的版本。排程保存已簽章清單，下次開啟重新驗章、下載和驗證，可在關閉前取消。遇到忙碌狀態時保留目前版本，等待使用者重試。
5. 更新頁顯示最近一次切換結果。完整歷史列表、手動一鍵回退與更新後的變更彈窗尚未提供。若要手動回退，先確認資料相容性，再參考[相容版本切換](JC-AUTOMATION.md#jc-112-profile)，並使用目標架構自己的可信摘要。

## 來源與發布控制

- [LINEJS 工作流程](../.github/workflows/linejs-auto-update.yml)在 UTC 00、06、12、18 時的第 23 分鐘檢查 JSR。排程只具讀取權限，不保存 checkout 憑證。新候選在暫時環境更新相依套件、執行引擎與工具測試、建置 Worker 和前端。手動 PR 工作另行授權。維護者須檢查兩份鎖檔、完整性基準、adapter 與上游變更，使用測試帳號驗收登入、E2EE、推播、附件及通話後才可簽署。桌面只接收整包。
- [更新模組](../electron/preview-update.mjs)固定使用 GitHub 的 JasonLn0711/Liney-jc，讀取 `releases/download/jc-preview-feed/{amd64,arm64}.json`。套件位於 `releases/download/v<build>/LineyJC-Electron-Preview-<build>-<arch>.deb`。只允許 GitHub 與 release-assets.githubusercontent.com 的 HTTPS 轉址。請求不附 LINE、聊天室或工具授權。網路服務仍可看到連線 IP 和架構。
- [公鑰清單](../electron/update-keys.json)隨程式封裝。Ed25519 是演算法，檔名和鑰匙圈顯示名稱可以更改。初始公鑰的 SPKI DER SHA-256 為 `d5fed51a4488053d4780b806a7bdf927828e5804dc875b3cbf018e3608cd1df8`。加密私鑰與密碼分別保存在專案外與系統鑰匙圈，請在獨立受保護的位置保管可復原副本。輪替時先讓已信任版本納入新公鑰，再切換簽署者並移除舊公鑰。若舊私鑰外洩，暫停發布並透過獨立可信管道重新安裝。此版本沒有遠端緊急撤銷或完整 TUF 角色分權。
- [簽章工具](../scripts/jc-sign-feed.mjs)從標準輸入讀取解密後的私鑰，輸出含 payload 及 signature 的 JSON。只在受信任的離線簽署環境中，將金鑰提供者的輸出直接管接到 `node scripts/jc-sign-feed.mjs <DEB> "<說明>" --compatible-v1`。私鑰不得出現在參數、日誌、Git 或 CI 成品。每個原生架構各自核對 CI 包、版本、SHA-256 和相容性。先上傳經核准的套件，再發布同架構 JSON。14 日內更新清單，逾期停止安裝。簽章工具只產生清單，不發布。
- 清單上限 16 KiB，套件上限 512 MiB。先驗章，再檢查產品、頻道、架構、版本序號、有效期限及資料相容宣告。持久化最高序號和對應摘要，禁止重放舊序號及同序號換包。重新建置內容不同就需新編號。下載串流限制大小並計算 SHA-256。[安裝器](../scripts/jc-install-preview.py)再核對摘要、Debian 中繼資料、ELF、原生元件與系統 sandbox。兼容 Debian 的 `~jc.` 與預覽檔名的 `-jc.`。
- 本機測試包不是公開發布包。正式 CI 若重新建置且摘要不同，應使用下一個 build 編號，避免同名套件衝突。保留 `1.3.25-jc.N` 編號族，變更編號族前需先更新驗證規則。

## 切換、資料保護與失敗回復

[Electron 主程序](../electron/main.mjs)驗證來源視窗，安裝對話框與路徑由主程序控制。Renderer 使用既有 IPC，不能指定要執行的檔案、更新站或公鑰。引擎內部檢查要求原資料庫已落盤、錢包可用、沒有進行中的通話或待送項目。仍有未完成請求、畫面已鎖或使用者尚未解鎖時暫緩。這些檢查不能取代真實網路下的傳送競態測試。

[切換程式](../scripts/jc-switch.py)由 systemd 使用者服務執行，鎖定安裝目錄，等候舊程序退出，檢查 SingletonLock，備份 SQLite 及存在的 WAL、journal。使用者偏好、媒體、草稿、憑證命名空間與授權沿用原 Profile。備份是資料庫快照，沒有匯出系統金鑰或完整複製 Electron 快取。

先在私有暫存目錄逐檔複製、同步到磁碟及核對 SHA-256，再將完整備份改名為 `before-<build>-<隨機碼>`。保留新備份和其餘備份中目錄修改時間最新的一份。其餘可辨識備份直接刪除。範圍包括 Preview 設定目錄內受管備份，以及資料目錄旁舊格式的 `liney-jc-backup-v<版本>-<隨機碼>`。拒絕符號連結、掛載點、非本人所有、權限過寬或包含其他檔案的目錄。備份失敗時保留舊備份。獨立系統備份、另存檔案、舊版程式與使用中的 Profile 均不會被清理。

切換只替換 `liney-jc-current` 符號連結。切換紀錄為 `waiting → testing → installed`。新版主要視窗的 Worker 通過檢查後才寫入健康確認。新版提早退出會回到前一版；中斷於 testing 時，下一次正常啟動會嘗試復原。缺少原資料庫時停止，避免靜默建立空白資料庫。若程序仍存活但 60 秒未確認，保留程序並標為 unconfirmed，避免終止寫入。禁止用舊備份覆蓋新訊息。此路徑只接受已驗證可雙向開啟的資料格式；破壞性遷移需另行設計。

## 2026-12-18 本機驗收紀錄

| 測試 | 結果 |
| --- | --- |
| Worker、桌面、工具、LINEJS 版本篩選、JC 版本及更新模組 | 91 個檔案，473 項通過，0 項失敗 |
| React 正式建置、原生檔案與 LINEJS 雜湊、本機 API 契約 | 通過。Vite 有大型 chunk 提醒，App.tsx 原有六項 React lint 警告 |
| 一次性簽章與實際 DEB | 模擬 GitHub 回應，串流下載、驗證及暫存通過。測試金鑰無法通過內建公鑰驗證。ASAR 內公鑰符合，未發現簽署用 PEM |
| 安全負例 | 拒絕竄改、過期、錯誤架構、非相容格式、降版、替換及截斷內容。取消、404 與站外轉址均未啟動安裝 |
| Preview 封裝 | Xvfb、React、sandbox、Worker、橋接、鎖定及可用測試錢包通過 |
| 隔離升降版 | v1.13.0 → v1.14.0 → v1.13.0 → v1.14.0。逐次檢查 30 個偏好欄位、歷史、草稿版本、授權與已撤銷金鑰。測試版更新提示能從登入畫面開啟，繁中下載按鈕和列寬通過 |
| 切換監督 | 合成程序確認正常切換、提早退出、過期、資料庫缺失及模擬斷電後復原。第三份完成即刪除最舊備份，失敗保留前兩份，含其他檔案的目錄未動 |
| 本機實際切換 | 使用者核准手動引導，從 jc.15 切換至 jc.16。原程式退出後 supervisor 備份並切換，狀態 installed。新進程持有同一 SQLite inode，權限 0600。兩份受管備份、原有啟動設定及服務啟用狀態已確認 |
| 待驗 | 伺服器登入、即時收送、ARM64、跨發行版、實際斷電、遠端 Actions、正式發布與下一個真實簽章更新。CI 尚未啟用，公開 amd64 清單回傳 404 |

本機測試 DEB 的 SHA-256 為 `5a1fa0a3283628a2e693a2f018f159eec0c9ca5b79efb125851b315208fd47bd`。最初的登入前通知驗收找出未顯示更新面板的問題，補上登入頁入口後重新封裝測試。後續輪替測試採用此最終套件。實機沿用原有資料庫的證據限於檔案身分與啟動健康檢查；偏好值、權限及草稿逐項比對使用隔離資料。

### 重現方式

在已完成原生元件與封裝的專案根目錄執行，保留前一版同架構 DEB。套件檢查使用暫時 HOME、隔離顯示器或測試金鑰。

```sh
node_modules/.bin/bun test --timeout 30000 engine tests/jc-*.test.ts electron/*.test.ts scripts/linejs-upstream-version.test.ts scripts/jc-version.test.ts
node scripts/jc-integrity.mjs
node scripts/jc-contracts.mjs --check
python3 scripts/jc-switch-test.py
node scripts/jc-feed-check.mjs
deb=release-electron/LineyJC-Electron-Preview-1.3.25-jc.16-amd64.deb
python3 scripts/jc-deb-smoke.py "$deb"
sh scripts/jc-preview-package-check.sh "$deb" "$(cut -d' ' -f1 "$deb.sha256")"
JC_CHECK_DRAFTS=1 python3 scripts/jc-upgrade-check.py "$deb" release-electron/LineyJC-Electron-Preview-1.3.25-jc.15-amd64.deb
```

測試時讀取本機摘要只驗證建置後內容一致。正式發行要由獨立核准的來源提供摘要與簽章。
