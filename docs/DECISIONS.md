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

**2026-12-21 使用者要求**：狀態與控制放在擴充功能的 Popup / Dashboard；但完成品中，只要有常駐程式在執行，就必須有系統匣圖示讓使用者知道它在運作，且不打擾使用者。這是完成品的必要條件，不可省略。

據此修訂：
- Phase 1–4（僅擴充功能，沒有常駐程式）：沒有背景程序需要提示，以擴充功能的工具列圖示顯示狀態。
- Phase 5 起（有常駐程式）：系統匣圖示列為驗收項目。圖示只顯示狀態（執行中 / 降級 / 錯誤）並提供「開啟 Dashboard」與「結束」，不做其他控制。
- 候選實作在 Phase 5 以實測決定：
  - (a) Node 啟動 PowerShell 腳本顯示 `NotifyIcon`。不需編譯，但多一個常駐的 `powershell.exe`。
  - (b) 以 C# 寫一個只負責圖示的小型執行檔，目標為 Windows 10/11 內建的 .NET Framework 4.8，在 CI 的 Windows runner 編譯。不需隨附 runtime，使用者端也不必安裝任何東西；代價是多一個需要建置與（日後）簽章的二進位檔。
  - 兩者都由 Node 主程序以子程序啟動並監控；圖示程序結束不影響過濾。
  - 以上尚未實測，「Windows 內建 .NET Framework 4.8 足以執行 (b)」需在 Windows runner 與使用者主機確認。

由於 D2，常駐程式在 Lite+ 模式下不是必要元件；只有 Proxy 模式與「不重新載入擴充就更新靜態規則」才需要它。因此常駐程式延後到 Proxy 階段一併處理。

## D4 建置全部在 CI
本機不安裝任何工具。本機只需瀏覽器與下載的 artifact。

## D5 引擎載入方式
以 `tools/assemble-engine.sh` 從鎖定的上游 commit 組合引擎模組，加上 patch P-001 與 `engine/snfe-adapter.mjs`。不使用上游的 `platform/nodejs` 包裝（目前無法載入）。WASM 不啟用。

## D6 Proxy 上下文傳遞
採用 DNR `modifyHeaders` 標記 header（tab、resource type），由 proxy 讀取後移除。HTTP 已驗證，HTTPS 待 Proxy 階段驗證。

## D7 清單快照以 GitHub Release 保存（2026-12-21 使用者決定）
手動觸發的 workflow 產生快照並發布為 prerelease；`lists.lock.json` 鎖定採用的版本。建置不連網。

## D8 固定上游的隨機包裝函式名稱（2026-12-21 使用者決定）
Patch P-002 以內容雜湊取代隨機 UUID，使建置逐位元可重現。

## D9 身分與品牌
- 產品名稱與圖示不使用「uBlock」「uBO」字樣與上游圖示；目前為暫定值，集中於 `hybrid/branding.json`。
- Extension ID 由 manifest `key` 固定；私鑰已銷毀。
- 產物內含非官方聲明與建置來源資訊。

## D10 移除向上游回報的功能
非官方修改版不把使用者導向 uBlock Origin 的 issue tracker。

## D11 診斷預設關閉、只觀察、不落地（Phase 2）
Shadow Engine 需使用者手動開啟；記錄只在記憶體與 `storage.session`；預設移除查詢字串；關閉即清除。理由：`SECURITY.md` 要求診斷預設最少資料，且啟用時會讓 service worker 持續運作。

## D12 Shadow Engine 的參照語意（Phase 2）
引擎載入「目前啟用的 ruleset」的原始規則，前置處理環境採 Chromium 上的 uBO（`ublock`、`chromium`），不是 uBOL 的環境。它回答的是「完整版 uBO 在這個瀏覽器會怎麼判定」。

## D13 引擎資料隨擴充封裝（Phase 2）
各 ruleset 的網路規則在建置時以上游編譯器預先編譯並封裝；執行期不下載、不解析原始清單。代價是產物增加約 13 MB。

## D14 預設過濾模式為 Complete（Phase 3）
理由：uBO 預設就套用通用 cosmetic 規則；官方 uBOL 的預設（Optimal）不套用。實測切換後三個差異消失。代價是上游註明的額外資源使用。

## D15 實體網域規則：建置期轉換、執行期依網站安裝（Phase 3）
- 轉換一律交給上游的 filter→DNR 轉換器，不自行解讀規則語意。
- 以 `webNavigation` URL 篩選器喚醒，避免每次導覽都喚醒背景程序。
- 使用 DNR 動態規則（ID 7,000,000–7,999,999），因為實測 session 規則更新過慢。
- 預設開啟，可關閉。已知且接受的限制：首次造訪與頁面載入競速。

## D16 清單快照存原始清單，建置時以 fetch shim 重播（2026-12-23）
快照保存每個清單檔由伺服器送出的原樣內容。建置時以 `NODE_OPTIONS=--import tools/fetch-shim.mjs` 取代 `fetch`，讓未修改的上游建置腳本完全離線執行。理由：上游建置快取的每個 ruleset 文字已經用 uBOL 的前置處理環境裁剪過，拿它編譯 Shadow Engine 會漏掉 `badfilter` 等規則，造成不存在的差異（實測：真實網站巡覽由 29 個「漏擋」變為 0）。上游的建置 secret 改由快照雜湊推導，以維持可重現。

## D17 Shadow Engine 一律由原始清單 + 完整 uBO 環境編譯（2026-12-23）
D12 的做法沿用，但資料來源改為 D16 的原始快照，並使用上游自己的 `fetchList` 展開 `!#include`。

## D18 動態過濾（My rules）：以上游引擎的判定表編譯成 DNR（2026-12-23）
不重寫 uBO 動態過濾的語意。規則載入上游 `DynamicHostRuleFiltering`，對規則能區分的每種組合詢問其判定，再輸出 DNR 規則；`noop` 與「無規則」不輸出。以 `topDomains` 對應 uBO 的分頁來源；`inline-script` 以 CSP 回應標頭實作。優先權 1,900,000：高於靜態規則與使用者 DNR 規則，低於 uBOL 的信任網站規則。已知差異：第一／第三方由發起框架判定，不是分頁。

## D19 嚴格封鎖的修正：`$~doc` 規則不封鎖導覽（2026-12-23）
上游轉換無法區分 `||host^$~doc` 與 `||host^`，會對前者顯示「頁面已封鎖」，而 uBO 不會。建置時把只有 `$~doc` 規則的主機名從嚴格封鎖清單移除。這是本專案第一個刻意偏離上游產出的過濾資料，CI 以「套用同一修正後必須與未修改建置相同」驗證。

## D20 Release 設定檔排除授權未釐清的清單（2026-12-23）
`full` 供自用；`release` 排除 `licenses/release-excluded.json` 所列清單（目前 4 個，含預設啟用的 Peter Lowe 清單）。依據見 `docs/LIST-LICENSES.md`。這是保守的專案決定，不是法律意見。

## D21 信任網站不安裝實體網域規則（2026-12-23）
實測 Chrome 對頁面最早期的請求套用 allow-all 規則有競速（簡單頁面約 10% 的造訪）。因此網站設為「不過濾」時，直接撤除並不再安裝該網站的實體網域規則。動態過濾規則仍可能受同一競速影響（實測約 1/40），已記錄為限制。
