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

## D22 成品型態：可攜式資料夾 + 選用的常駐程式（2026-12-24）
使用者要求直接在平常使用的 Chrome 設定檔長期實測，並核准 `docs/PROPOSAL-NATIVE-MESSAGING.md`。成品是一個解壓縮即用的資料夾：`extension\`（未封裝擴充功能）、`companion\`（常駐程式）、安裝／解除安裝／殘留檢查腳本。唯一的系統變更是提案中的那一個 HKCU 機碼，由使用者自己執行 `install.cmd` 並回答 Y 後才寫入。不使用安裝程式、不需系統管理員權限、不建立開機啟動項目。

## D23 常駐程式以 C# 撰寫，用 Windows 內建的編譯器建置（2026-12-24）
取代先前「先用 Node」的決定（D4）。理由：Windows 10／11 內建 .NET Framework 4.8 與 `csc.exe`，產物約 29 KB，不需隨附任何 runtime，也不需安裝 SDK；系統匣圖示（使用者要求成品必須有）可以直接用 Windows Forms。語言限制在 C# 5。代價：只能在 Windows 編譯與執行，因此擴充功能端的邏輯另以 Node 寫的替身（`tests/product/stand-in-host.mjs`）在 Linux 上測試，真正的執行檔在 Windows runner 上測試。

## D24 常駐程式由 Chrome 啟動，不自行常駐（2026-12-24）
擴充功能的 service worker 啟動時以 `connectNative` 連線，Chrome 便啟動常駐程式；連線存在期間顯示系統匣圖示，Chrome 關閉或擴充功能停用時程式結束。因此不需要開機啟動項目、服務或排程。副作用：連線會讓 service worker 保持存活（Chrome 的既定行為），記憶體占用較高，但也消除了「worker 已停止時第一次造訪」的實體網域規則競速。

## D25 更新：CI 建置整包擴充功能，常駐程式替換檔案後重新載入（2026-12-24）
清單轉換需要 Node 與上游建置腳本，不放到使用者機器上。每個版本由 CI 建置並發布；常駐程式從本專案的 GitHub Releases 取得 `update.json`，下載擴充功能 ZIP、核對 SHA-256、備份現有版本、就地覆寫 `extension\`（`manifest.json` 最後寫入），再由擴充功能呼叫 `chrome.runtime.reload()`（假設 H1，已驗證）。只在使用者按下按鈕時安裝；預設每天自動「檢查」一次。信任基礎是 HTTPS 與本專案的 GitHub 帳號，沒有額外的簽章。常駐程式本身不自動更新。

## D26 對照：使用者已安裝的瀏覽器 + 套件資料夾內的獨立設定檔 + 官方商店版本（2026-12-24）
不隨附第三方瀏覽器或擴充功能。對照用 Chrome 以 `--user-data-dir` 指向 `data\compare\chrome-ubol`，Firefox 以 `-profile` 指向 `data\compare\firefox-ubo`；第一次啟動時開啟官方商店頁面，由使用者自行加入官方 uBO Lite／uBlock Origin。這樣對照組永遠是當下的官方版本，且不碰使用者平常的設定檔。代價：對照設定檔未登入；需要使用者做一次手動加入。

## D27 上游版本基準可由工具推進（2026-12-24）
`tools/refresh-pins.mjs` 把 `upstream.lock.json` 的 commit 推進到上游目前的 HEAD。是否採用新基準，由完整測試套件是否通過決定；發布只在同一次 CI 執行的所有 job 通過後進行。

## D28 彈出視窗直接使用 uBlock Origin 原版的面板（2026-12-24）
使用者表示功能已較接近原版而非 Lite，希望介面多借鏡原版。做法不是仿製，而是把上游 `src/popup-fenix.html`、`popup-fenix.js`、相關樣式與字型**原封不動**複製進套件（建置時由釘選的上游取得），只把 `vapi-client.js` 換成本專案的 `hybrid-shim.js`；背景端由 `hybrid/popup-sw.js` 以原版背景的資料格式回應面板的訊息。面板的文字取自 uBlock Origin 的語系檔。

- 統計與網域清單：以 `webRequest` 被動觀察各分頁的請求（只計數，不能攔截）。這改變了「`webRequest` 只在診斷開啟時使用」的先前說法，已寫入隱私說明；改用 uBO Lite 面板即關閉。
- 防火牆面板：與原版相同，分暫時（工作階段）與永久兩組規則，皆由上游的 `DynamicHostRuleFiltering` 物件保存與比較；實際執行的是由暫時規則編譯出的 DNR 動態規則（D18）。
- 電源按鈕：對應 uBO Lite 的「不過濾」；再按一次回到先前的模式。
- 保留 uBO Lite 的四段過濾模式（面板內的下拉選單），因為指令碼與元素隱藏的層級仍由它決定。
- 「每個網站的開關」那一列尚未實作，以樣式隱藏。Dashboard 仍是 uBO Lite 的。
- 可在設定頁切回 uBO Lite 的面板。

## D29 測試期間的版本可直接發布（2026-12-24，使用者授權）
使用者原話：「發布 0.5.1，測試期間之後的版本可以直接發布」。範圍：使用者實測期間的 prerelease，使用 `release` 設定檔，且必須由 `ci.yml` 的 `release` job 發布（也就是同一次執行的 `build`、`verify`、`branded-chrome`、`product` 全部通過）。不包含：改為正式（非 prerelease）發布、啟用排程自動發布、變更 `release` 設定檔排除的清單；這些仍須先詢問。

## D30 Dashboard 與每個網站的開關：同樣直接使用原版頁面（2026-12-24）
延續 D28。`dashboard.html` 與 `settings`、`3p-filters`、`1p-filters`、`dyna-rules`、`whitelist`、`about` 各頁由上游原封複製；開關由上游的 `HnSwitches` 保存，與防火牆規則同屬「我的規則」。屬於 uBO Lite 自身管理的狀態，由頁面端轉接層翻成 uBO Lite 自己的訊息處理，不重寫它的邏輯。無對應功能的控制項以樣式隱藏。擴充功能的選項頁改為這個 Dashboard；uBO Lite 原本的設定頁仍可由 Hybrid 分頁開啟。細節與狀態表見 `docs/UI-PORT.md`。

## D31 本專案的規則一律在規則內排除信任的網站（2026-12-24）
取代 D21 的局部做法。見 `docs/UI-PORT.md` 最後一節。先前記錄的「信任網站上的動態規則約 1/40 仍擋下一個早期請求」因此消失。

## D32 備份檔沿用原版的欄位名稱（2026-12-24）
`userSettings`、`whitelist`、`dynamicFilteringString`、`hostnameSwitchesString`、`userFilters`、`selectedFilterLists`。因此原版 uBlock Origin 的備份可以還原進來（能對應的部分），這是從原版搬家的途徑。本專案專有的狀態放在 `hybrid` 欄位。

## D33 即時清單：以上游內建的匯入清單機制追蹤官方 quick fixes（2026-12-25）
見 `docs/LIVE-LISTS.md`。上游 uBO Lite 已能在擴充功能內下載、編譯並定期更新匯入的清單；本專案只加兩樣：把 uBlock Origin 專案自己發布的清單位址視為可信來源（一處錨定修改），以及 Hybrid 分頁的開關與「立即更新」。預設關閉，因為它需要使用者開啟 Chrome 的「允許使用者指令碼」，且會讓擴充功能對外連線。這修正了我先前對使用者說的「純擴充功能自行更新清單工作量最大、不建議」。

## D34 記錄器：上游頁面＋引擎重新判定（2026-12-25）
延續 D28。瀏覽器不回報是哪條過濾規則擋下請求，因此規則文字由 Shadow Engine 對同一個請求重新判定，只在與實際結果一致時顯示；否則顯示瀏覽器的規則編號。觀察只在記錄器開啟期間進行，與診斷的「預設關閉」互不影響（記錄器開啟時不寫入診斷記錄）。見 `docs/UI-PORT.md`「記錄器」。

## D35 網址規則：block／allow 以 DNR 優先權重現原版順序；noop 不支援並明確回報（2026-12-25）
見 `docs/UI-PORT.md`「網址規則」。不以近似方式處理 noop（當成 allow 會少擋、忽略會多擋），而是保留文字、列為不支援。

## D36 瀏覽器隱私設定預設關閉（2026-12-25）
原版預設開啟「停用預先擷取」與「停用超連結稽核」。本專案加入這兩項，但預設關閉：更新擴充功能不應在使用者不知情下改變瀏覽器設定。為此新增 `privacy` 權限（未封裝安裝不會提示）。

## D37 「暫時允許大型媒體元素」以回應階段的工作階段規則實作（2026-12-25）
取代先前放棄的「點擊後載入」。只在回應階段生效的 allow 規則不會放行清單或防火牆在請求階段擋下的東西。

## D38 外觀規則的計數與記錄：旁聽 uBO Lite 自己的 insertCSS 訊息（2026-12-25）
不修改 uBO Lite 的 content script。它們本來就把樣式表交給背景程式，本專案多掛一個只讀的監聽器，按文件記在記憶體；面板或記錄器需要時才到頁面內以選擇器查詢。代價：不含程序式規則與使用者指令碼自行插入的樣式；記錄器不是持續觀察。

## D39 「訂閱過濾清單」先詢問再連線（2026-12-25）
與原版相同，由擴充功能自己的一頁顯示清單位址並詢問；按下之前不對該位址發出任何請求。原版在特定網站攔截連結點擊的 content script 不移植（不增加常駐於所有頁面的腳本）。

## D40 記憶體以量測為準；引擎丟棄時要讓上游模組放手（2026-12-25）
HYB-MEM-01 在 CI 的兩個 Google Chrome 工作各跑一次，不作為通過條件。量測發現「清掉自己的參照」不足以釋放上游引擎（模組層級的暫存器仍指向它），改為同時放入空引擎。之後任何關於記憶體的說法都要附這項量測的數字。

## D41 自我檢查：只看擴充功能自己的狀態，不連線、不造訪頁面（2026-12-25）
使用者短期內沒有時間逐項手動測試，因此把「安裝是否正確」中機器看得出來的部分做成 Hybrid 分頁上的一個按鈕。原則：(1) 不發出任何網路請求、不開啟或讀取任何頁面；(2) 過濾是否生效以瀏覽器自己的 `declarativeNetRequest.testMatchOutcome`（只對未封裝安裝可用）詢問 32 個虛構請求，並與 uBlock Origin 引擎對同一批請求的判定比較；(3) 動態規則與開關的「來回測試」只用工作階段規則、只針對 `.invalid` 的主機名稱，結束時一定還原，使用者自己的規則若已經會擋下探測請求就不做、標示為「略過」；(4) 報告不含使用者的規則文字、造訪過的網站或資料夾路徑。它不能取代在真實網站上的檢查（外觀過濾、YouTube、版面）。

## D42 每日上游監看：只建置與測試，不提交、不發布（2026-12-25）
`upstream-watch.yml` 每天以 uBlock Origin、uBO Lite、uAssets 當下的版本與當下的清單建置一次並跑完整測試（含 Firefox 參照組），用來提早知道上游的變動是否讓本專案壞掉。不修改 repository 裡的版本釘選、不產生 Release。失敗時只開（或更新）一則 issue，之後第一次通過時自動關閉。「每日自動發布」是另一件事，需要使用者另外同意（尚未同意）。`tests/probe`（需要可用 `--load-extension` 的瀏覽器）不在其中。

## D43 Popunder：以參照的實際行為為準，只有 `$popunder` 規則會關閉分頁（2026-12-25）
uBO Lite 不處理 popunder。本專案在建置時從清單取出 `$popunder` 規則（目前 28 條，1 條無法表示），背景程式在「某分頁開了新分頁後 10 秒內自己被導向別處」時判定，符合就關閉舊分頁（上游 `tab.js` 的做法）。規則表與 uBlock Origin 引擎對同一批規則的判定以單元測試逐案比對。上游程式另有第二個條件（popup 規則碰到舊分頁新網址的主機名稱時也算），但差異測試 PU-001 顯示 Firefox 上的 uBlock Origin 1.78.2 實際上不會因此關閉分頁（`mapPopunderResult()` 以物件與字串比較，永遠不成立）。本專案先實作了該條件，量到與參照不一致後移除：對照基準是參照版本的實際行為，不是程式碼的原意；關閉分頁是有破壞性的動作，不應比參照更積極。

## D44 被關閉的彈出視窗：計數與記錄（2026-12-25）
彈出視窗仍由 uBO Lite 自己的 content script 關閉（不修改）。本專案在同一份指令之前多放一小段腳本，用相同的資料判斷「popup 規則適用於這份文件」並通知背景程式；背景程式只在該分頁確實是別的分頁剛開出來、而且隨即消失時，才把它計入開啟者的面板數字並寫入記錄器（規則文字來自引擎，記錄器開著時引擎在記憶體中）。「不允許彈出視窗」開關關閉的分頁也寫入記錄器，文字與上游相同；兩者同時適用時只計一次。

## D45 規則變更後，同一份文件中已經在記憶體裡的資源不受影響（量測結果，不修正）（2026-12-25）
HYB-MISC-01：新增規則後重新載入頁面，瀏覽器快取中的資源會被擋下（規則對快取生效）；但不重新載入時，同一份文件再次使用已載入過的圖片不會產生請求（Chromium 158 上量到；頁面自己的記憶體快取在網路層之前），擴充功能的規則無從介入。上游以 `webRequest.handlerBehaviorChanged()` 處理類似情況；在這裡試過，對這個情況沒有可量到的效果，因此沒有加入。參照（Firefox 上的 uBlock Origin）在同一情況下的行為沒有量測，所以這一項不能說是「與參照一致」，只是記錄下來的限制。

## D46 信任的網站：另加一條以「最上層網站」為條件的放行規則（2026-12-25）
uBO Lite 以一條 `allowAllRequests` 規則處理「不過濾」的網站，Chrome 對文件最早的請求套用它時有競速（HYB-TRUST-01：Linux 上 30 次造訪中，官方 uBO Lite 有 3–6 次仍有清單規則擋下請求；Windows runner 上的兩次量測則是 30/30，沒有出現）。D31 只讓本專案自己的規則避開這個問題；內建清單的規則仍會受影響，而這正是使用者按下電源按鈕想排除的東西。0.5.7 起另加一條動態規則：`allow`、條件 `topDomains` 為信任的主機名稱、優先權與 uBO Lite 的規則相同（2,000,000），涵蓋範圍也相同（含子網域）。它不依賴「文件已經被看過」，所以沒有競速（30/30）。uBO Lite 自己的規則原封不動；信任清單一變兩者一起更新。預設模式設為「不過濾」的情況不在這條規則的範圍內（自我檢查會把那種設定標為異常）。


## D47 研究：在本機只用 Node 由清單重建擴充功能（可行；不納入產品）（2026-12-25）
使用者問過能否讓本機每天依官方清單更新（方法 B）。先回答其中最不確定的一題：轉換步驟能否不靠 bash／git／jq 在 Windows 上執行。做法是在上游建置 script 啟動 `make-rulesets.js` 的那一刻複製它擺好的檔案（經 `NODE_OPTIONS` 載入的 `tools/kit-capture.mjs`，不修改上游），加上引擎與本專案的建置步驟組成工具包，再由只用 Node 內建模組的 `tools/local-rebuild.mjs` 依相同順序執行。結果：Windows Server 2025 上以 cmd、只有 Node 22.24.0，重建出的 1,130 個檔案與 Linux 上的 CI 建置逐檔相同（kit-study run 51763801634），約 12–16 秒。過程中量到 Node 在 Windows 上 `fs.cpSync` 對含非 ASCII 字元的路徑會讓行程中止，研究裡以一般檔案函式取代。這些程式只在設定 `UBH_KIT_DIR` 時才有作用，不進入套件、不影響發布。是否把方法 B 做成產品功能是使用者的決定；`docs/STUDY-LOCAL-REBUILD.md` 列出還缺的七項與建議（先做方法 A）。

## D48 本機 HTTPS proxy：盤點後建議現在不做（2026-12-25）
交接文件把 HTTPS 解密列為預設關閉、需要同意的項目；使用者核准的順序中它排最後、只做可行性。這一步只做盤點（`tools/inventory-proxy.mjs`），沒有寫 proxy、沒有動憑證。結果：以參照讀清單的方式，456,359 條規則中只有 proxy 做得到的是 HTML 過濾 568 條、`replace=` 93 條、`ipaddress=` 117 條，合計 0.17%；其中 HTML 過濾的 338 條與 `replace=` 的 65 條寫在 Firefox 專用的條件區塊裡（清單作者通常另給其他瀏覽器替代規則）。這些能力在 Chrome 的 MV2 版 uBlock Origin 也不存在。代價則是一張使用者層級的根憑證與解密經過的 HTTPS。建議現在不做，等實際使用出現可歸因於這幾類規則的具體案例再評估；`uritransform=`（24 條）可以不靠 proxy 以 DNR 嘗試。完整內容：`docs/STUDY-HTTPS-PROXY.md`。是否要做是使用者的決定。
