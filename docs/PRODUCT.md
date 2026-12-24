# 成品：Windows 套件（0.5.0）

使用者面向的說明在套件內的 `README.txt`（原文：`hybrid/README.package.zh-TW.txt`）。本文件說明設計、信任邊界、已驗證與未驗證的部分。

## 1. 組成

| 部分 | 內容 | 來源 |
|---|---|---|
| `extension\` | Hybrid 擴充功能（`release` 設定檔，53 個 ruleset） | `tools/build-hybrid.sh`，CI 離線建置兩次、雜湊相同 |
| `companion\UboHybridCompanion.exe` | 常駐程式：Native Messaging host、系統匣圖示、更新套用、對照瀏覽器啟動 | `native/companion/Companion.cs`，以 Windows 內建的 `csc.exe` 編譯；原始碼與建置腳本隨附於 `companion\src\` |
| `scripts\*.ps1`、`*.cmd` | 安裝、解除安裝、殘留檢查、對照啟動 | `product/` |
| `VERSION.json`、`SHA256SUMS` | 版本與每個檔案的雜湊 | `tools/build-product.mjs` |

常駐程式不可重現建置（Windows 內建的舊版編譯器不支援確定性輸出），每次建置的雜湊不同；雜湊記錄在 `VERSION.json` 與發布頁。擴充功能可重現。

## 2. 在使用者主機上的足跡

| 項目 | 何時產生 | 由誰 | 如何移除 |
|---|---|---|---|
| `HKCU\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid` | 執行 `install.cmd` 並回答 Y | 安裝腳本 | `uninstall.cmd` |
| 上層機碼 `HKCU\Software\Google\Chrome\NativeMessagingHosts`（以及更上層的 `…\Google`、`…\Google\Chrome`，若原本不存在） | 同上；只在原本不存在時建立，並記在 `data\install-record.json` 的 `createdKeys` | 安裝腳本 | `uninstall.cmd`：只刪除記錄為本程式建立、且已經是空的那幾層 |
| `companion\host-manifest.json`、`data\install-record.json` | 同上 | 安裝腳本 | `uninstall.cmd` |
| `data\companion.log`、`data\backup\`、`data\staging\`、`data\update-in-progress` | 常駐程式執行、套用更新時 | 常駐程式 | `uninstall.cmd`（詢問後刪除 `data\`） |
| `data\compare\chrome-ubol`、`data\compare\firefox-ubo` | 第一次使用對照時 | 常駐程式建立資料夾，內容由該瀏覽器寫入 | 同上 |
| Chrome 設定檔內的擴充功能資料 | 載入擴充功能後 | Chrome | 在 `chrome://extensions` 移除擴充功能 |
| `HKCU\Control Panel\NotifyIconSettings\<n>` | 系統匣圖示第一次出現（Windows 11） | Windows | `uninstall.cmd`（詢問後刪除指向本程式的那幾筆） |
| Chrome 的「開發人員模式」開關 | 使用者為了載入未封裝擴充功能而開啟 | 使用者 | 使用者自行關閉 |

不產生：服務、排程、開機啟動項目、PATH 或環境變數、防火牆規則、憑證、系統代理設定、HKLM 的任何內容。

Windows 自己對「執行過的程式」所做的記錄（Prefetch、相容性快取等）不在控制範圍內，也不處理。

## 3. 常駐程式的行為與信任邊界

- 只在第一個命令列參數等於 `chrome-extension://<Hybrid 的固定 ID>/` 時進入 host 模式；Chrome 另外以 `host-manifest.json` 的 `allowed_origins` 限制誰能啟動它。
- 以 stdin／stdout 與擴充功能交換長度前綴的 JSON；不開任何連接埠。
- 指令：`hello`、`setStatus`、`checkUpdate`、`applyUpdate`、`rollback`、`compare`、`quit`。沒有「執行任意程式」或「讀寫任意檔案」的指令。
- 寫入範圍：`<套件>\data\`；套用更新或回復時寫入 `<套件>\extension\`。
- 對外連線：只有 `checkUpdate`／`applyUpdate`，對象是 `api.github.com/repos/j7johnny/ubo-hybridwin/releases` 與 `github.com/j7johnny/ubo-hybridwin/releases/download/…`（其他下載位置一律拒絕）。GitHub 會把下載轉址到它自己的檔案主機（`*.githubusercontent.com`），常駐程式會跟隨；轉址不影響完整性檢查，因為 SHA-256 來自同一份 `update.json`。更新來源清單讀取最新 100 筆 release，從中取版本號最高的 `hybrid-` release。
- 更新包：大小上限 64 MB；SHA-256 必須等於 `update.json` 所載；解壓時拒絕指向資料夾外的路徑；`manifest.json` 的 `key` 必須與現有的相同（同一個擴充功能）；套用前先把現有版本壓成備份（保留兩份；同一版本已有備份時不覆寫）。複製中途失敗時自動還原成備份的版本；若連還原也失敗，留下 `data\update-in-progress` 標記，下次「安裝更新」會重新套用，且不會拿這個不完整的資料夾去覆寫備份。舊版遺留、刪不掉的檔案只記錄，不視為失敗。
- `compare`：只接受 `ubol` 與 `ubo-firefox` 兩個目標；只把 `http(s)` 網址傳給瀏覽器；瀏覽器經由 shell 啟動，不繼承常駐程式與 Chrome 之間的管道；瀏覽器路徑由登錄檔的 App Paths（唯讀）或標準安裝位置找出。
- 測試用後門：若 `data\dev-update-feed.url` 存在且是 `http://127.0.0.1` 的位址（以 URI 解析後比對主機，不接受帶帳號的寫法），改用該 loopback 位址當更新來源。能寫入該資料夾的人本來就能替換整個程式，因此不構成新的風險；CI 用它測試更新流程。
- **信任假設**：更新的完整性靠 HTTPS 與本專案 GitHub 帳號的安全，沒有獨立的簽章。能寫入套件資料夾的程式可以替換常駐程式或擴充功能；資料夾應放在只有使用者本人可寫入的位置。執行檔沒有程式碼簽章。

## 4. 擴充功能端

`extension/hybrid/companion-sw.js`：service worker 啟動時連線；常駐程式未註冊時狀態為「無法使用」，其餘功能不受影響。設定頁可關閉常駐程式、關閉每日檢查。套用更新或回復後擴充功能自行重新載入。

連線會讓 service worker 保持存活。未量測記憶體占用的差異。

## 5. 驗證

| 測試 | 內容 | 環境 |
|---|---|---|
| 常駐程式自我測試 | 版本比較、JSON、解壓路徑檢查、SHA-256、下載位置限制、對照參數 | Windows runner |
| PRODUCT-01（package） | 安裝後在 Google Chrome 中：連線、系統匣程序存在、設定頁、對照（含實際啟動一個獨立設定檔的 Chrome）、雜湊錯誤的更新被拒絕、套用更新、更新移除的檔案確實消失、重新載入後執行新版、回復、問題記錄、關閉／開啟常駐程式、瀏覽器關閉後程序結束 | Windows runner，Google Chrome 159，套件解壓在含空白與中文的路徑 |
| PRODUCT-01（stand-in） | 同上的擴充功能端邏輯，對象是 Node 寫的替身；另含「未註冊常駐程式時擴充功能照常運作」 | Linux，Chrome for Testing |
| PRODUCT-02 | 移除擴充功能後設定檔內的殘留 | 兩個平台 |
| 安裝／解除安裝 | 安裝前無殘留 → 安裝 → 使用 → 解除安裝 → 殘留檢查為乾淨、登錄機碼不存在 | Windows runner |
| PRODUCT-03 | 從真正的 GitHub Release 檢查、下載、驗證、套用更新 | Windows runner，發布後於同一個 CI 執行中進行 |

結果數字見 `docs/PRODUCT-REPORT.md`。

## 6. 未驗證

- 使用者主機上的實際安裝（CI 的 runner 是全新的 Windows Server 映像，不是使用者的 Windows 11 桌面）。
- 系統匣圖示的外觀與選單點擊（CI 只確認程序存在、Windows 記錄了圖示）。
- 防毒軟體或 SmartScreen 對未簽章執行檔的反應。
- Firefox 對照的實際啟動（只做了參數的乾跑；runner 上有 Firefox，路徑偵測成功）。
- 使用者手動在對照設定檔加入官方擴充功能的流程。
- 長時間執行、休眠喚醒、多個 Chrome 設定檔同時載入擴充功能（預期會各有一個常駐程式與圖示）。
- 更新時 Chrome 正在讀取擴充功能檔案的競速。套用是就地覆寫，CI 中未出現問題，但樣本只有少數幾次。
