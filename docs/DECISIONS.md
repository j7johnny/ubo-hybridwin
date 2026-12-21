# 架構決策紀錄

狀態：D1–D4 經使用者於 2026-12-21 同意；D5–D6 為 Phase 0b 實測後的修訂。

## D1 部署：Unpacked + Developer mode 優先
不使用企業政策、不付費上架。manifest 加入固定 `key` 以取得穩定 extension ID。上架 Chrome Web Store 留待日後評估。

## D2 Shadow Engine 放在擴充功能內
上游 SNFE 直接在擴充功能的 service worker 執行，以非阻塞 `webRequest` 取得上下文。依據：`reports/probe.json`（還原 34 ms、判定約 2.7 µs）。不需要常駐程式、不需要登錄檔。

## D3 常駐程式：單一 Node 程序，暫緩 .NET

**犧牲的項目**

| 項目 | Node-only 的情況 | 補救 |
|---|---|---|
| 系統匣圖示 | Node 標準函式庫沒有系統匣 API | 見下方 |
| Windows 原生 API（DPAPI 保護 CA 私鑰、憑證存放區、Named Pipe ACL） | 沒有內建綁定 | 呼叫系統內建的 `certutil` / PowerShell，或加入原生 addon（需預先編譯） |
| 體積 | `node.exe` 約 80 MB | .NET self-contained 也在同一量級，沒有明顯差別 |
| 記憶體 | 引擎載入後約 190 MB（Node 實測） | 引擎本來就必須在 JS runtime 執行，.NET 無法取代這部分 |
| 單一執行檔 | Node SEA 可行但對 ESM 與原生模組有限制 | 先以 ZIP（`node.exe` + JS）交付 |

**Node 能不能做系統匣？** 可以，但都要靠 Node 以外的東西：
1. npm 上的系統匣套件，實際是附帶一個預編譯的小型原生執行檔，由 Node 以子程序驅動。多一個需要審查來源與授權的二進位檔。
2. 由 Node 啟動一段 PowerShell 腳本，使用 Windows 10/11 內建的 .NET Framework `NotifyIcon`。不需要額外 runtime 或二進位檔，但多一個 `powershell.exe` 常駐程序。
3. 不做系統匣：狀態與控制都放在擴充功能的 Popup / Dashboard，常駐程式只是無視窗的背景程序。

建議先採 3，確認需要時再做 2。以上三種做法都尚未實測。

由於 D2，常駐程式在 Lite+ 模式下不是必要元件；只有 Proxy 模式與「不重新載入擴充就更新靜態規則」才需要它。因此常駐程式延後到 Proxy 階段一併處理。

## D4 建置全部在 CI
本機不安裝任何工具。本機只需瀏覽器與下載的 artifact。

## D5 引擎載入方式
以 `tools/assemble-engine.sh` 從鎖定的上游 commit 組合引擎模組，加上 patch P-001 與 `engine/snfe-adapter.mjs`。不使用上游的 `platform/nodejs` 包裝（目前無法載入）。WASM 不啟用。

## D6 Proxy 上下文傳遞
採用 DNR `modifyHeaders` 標記 header（tab、resource type），由 proxy 讀取後移除。HTTP 已驗證，HTTPS 待 Proxy 階段驗證。
