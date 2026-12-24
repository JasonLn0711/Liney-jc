# Liney JC v1.16.0｜在預覽中複製圖片與影片

2026-12-24 · Ubuntu amd64 本機 Preview · `1.3.25-jc.20` · LINEJS 3.6.14

[英文操作說明](../README.md#media-copy) · [版本紀錄](JC-VERSIONS.md#jc-116) · [安裝與回復](UPDATE_FEED.md#local-jc-116) · [v1.15.0 測試結果](JC-1.15.md#media-copy)

<a id="media-copy"></a>

## 按 Ctrl+C 後可以貼上什麼

| 想複製的內容 | 操作 | 按 Ctrl+V 的結果 |
| --- | --- | --- |
| 圖片 | 開啟圖片，等畫面載入後按 Ctrl+C | 在圖片編輯器貼上 PNG。尺寸取自當下已載入的圖片，放大、縮小和拖曳不會裁切。 |
| 編輯中的圖片 | 完成畫記，再按 Ctrl+C | 貼上包含畫記的圖片。 |
| 影片 | 點一下播放器，播放中或暫停時皆可按 Ctrl+C | 看到「已複製影片檔」後，在 Ubuntu「檔案」的資料夾或接受貼上檔案的應用程式貼上整支影片。 |
| 文字 | 在輸入框或訊息中反白文字，按 Ctrl+C | 貼上選取的文字。[複製多則對話](JC-AUTOMATION.md#copy-messages)沿用原有操作。 |

**影片請在 5 分鐘內貼上。** 若目的地只接受文字或圖片，可先貼到資料夾，再用該程式的附件功能選取檔案。複製本身不會傳送訊息。Liney JC 的聊天輸入框在貼上圖片時可能直接送出，貼上前請先確認收件人。

## 暫存與隱私

[預覽介面](../src/components/MediaClipboard.tsx)只處理目前檢視的圖片或取得焦點的播放器。圖片會進入系統剪貼簿，剪貼簿歷史工具可能另存副本。

[桌面程式](../electron/media-clipboard.mjs)透過[影片串流](../electron/media-protocol.mjs)讀取完整影片，在 Linux 記憶體檔案系統建立僅限目前使用者讀寫的暫存檔。貼上時，接收程式從該檔案複製內容。一般播放器沿用 250 MiB 上限，本機記錄內嵌影片與 PNG 各以 50 MiB 為限。

暫存檔在 5 分鐘後清除。成功複製另一張圖片或影片、鎖定畫面、暫停系統、登出或結束程式時會提早清除。已貼到目的地的檔案由接收程式保留。暫存逾時時，回到播放器重新複製即可。

<a id="checks"></a>

## 驗證結果

- [Electron 操作測試](../scripts/jc-media-copy-check.mjs)在獨立的 X11 桌面使用測試素材與模擬聊天室。放大後的 128 × 128 PNG 逐像素相同，編輯後的像素符合修改結果。聊天室預覽與輸入框選取文字均通過，沒有發出傳送請求。
- 另一個 GTK 4 程式讀回圖片，並將播放中及暫停時複製的無聲影片分別貼到測試資料夾。兩份檔案都是 660,110 位元組，SHA-256 與來源一致。已從安裝包取出介面、預載程式及剪貼簿模組重測。各接收程式是否支援檔案貼上，仍取決於該程式。
- [檔案測試](../electron/media-clipboard.test.mjs)涵蓋加密來源、失敗時保留前一份副本、取消與不完整檔案。另以實際時間核對，暫存檔在第 299 秒仍存在，第 301 秒已清除。

在 Linux 安裝專案依賴並備妥 Xvfb、FFmpeg 與 libx264 後，可執行以下測試。

```sh
npm run electron:web
bun test electron/media-clipboard.test.mjs electron/edit-menu.test.mjs
sh scripts/jc-chat-bench.sh . --media-copy
```
