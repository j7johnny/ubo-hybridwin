# 介面移植：使用 uBlock Origin 原版的頁面（進行中的工作文件）

原則（D28）：不仿製。把上游 `src/` 的頁面、腳本、樣式**原封不動**複製進套件，只換掉與背景溝通的那一層（`hybrid/ubo/hybrid-shim.js` 取代 `vapi-client.js`），背景端以原版背景的資料格式回應。每個做不到的項目以樣式隱藏並列在此處，不留下按了沒反應的控制項。

## 狀態

| 部分 | 上游檔案 | 背景端 | 狀態 |
|---|---|---|---|
| 彈出面板 | `popup-fenix.html/js/css` | `hybrid/popup-sw.js` | 完成（0.5.1） |
| 每個網站的開關 | 同上（`#extraTools`） | `hybrid/switches.js`、`switches-sw.js`、規則儲存（`dynrules-sw.js`） | 完成（0.5.2） |
| Dashboard 外框 | `dashboard.html/js` | `hybrid/dashboard-sw.js` | 完成（0.5.2） |
| 我的規則 | `dyna-rules.html/js` | 規則儲存（暫時／永久，防火牆＋開關） | 完成（0.5.2） |
| 信任的網站 | `whitelist.html/js` | uBO Lite 的「不過濾」清單 | 完成（0.5.2），只接受主機名稱 |
| 設定 | `settings.html/js` | `hybrid/settings-sw.js`、開關的 `*` 預設、uBO Lite 的徽章設定 | 完成（0.5.2），無對應者隱藏 |
| 過濾清單 | `3p-filters.html/js` | 頁面端轉接層 `hybrid/ubo/hybrid-adapter.js` → uBO Lite 自己的訊息（ruleset 啟用、匯入清單） | 完成（0.5.2） |
| 我的過濾規則 | `1p-filters.html/js` | 同上 → uBO Lite 的使用者規則（sandbox），由它在擴充功能內編譯 | 完成（0.5.2）；外觀規則與 scriptlet 需「允許使用者指令碼」 |
| 關於 | `about.html/js` | 版本資訊＋非官方聲明 | 完成（0.5.2） |
| 備份／還原／重設 | `settings.js` | `dashboard-sw.js` ＋轉接層 | 完成（0.5.2）；可還原原版 uBO 的備份 |
| 記錄器 | `logger-ui.html/js` | `hybrid/logger-sw.js`，資料來自診斷模組的觀察（`diag-sw.js`） | 完成（0.5.4），只有網路請求；見下方「記錄器」一節 |
| 支援 | `support.html` | — | 隱藏 |

實作方式補充：屬於 uBO Lite 自身程式管理的狀態（啟用的 ruleset、匯入清單、使用者規則、徽章），由頁面端的轉接層把原版頁面的訊息翻成 uBO Lite 自己的訊息，讓它完整的處理流程照跑；其餘送到 `dashboard-sw.js`。建置時由進入點 HTML 出發，沿著 script／link／import／url() 把上游 `src/` 需要的檔案全部複製（目前 79 個），頁面用到的訊息文字由 uBlock Origin 的語系檔補進本套件的語系。

## 每個網站的開關：對應方式

開關的狀態由上游的 `HnSwitches` 物件保存（暫時／永久兩組，與防火牆規則同一份「我的規則」文字）。`evaluateZ` 的階層語意（子網域繼承、較明確者優先）在編譯時展開成「區域」：每個設為 true 的主機名稱是一個區域，並排除其下設為 false 的主機名稱。

| 開關 | 原版做法 | 這裡的做法 | 差異 |
|---|---|---|---|
| no-remote-fonts | 擋掉該分頁的字型請求 | DNR `block`，`resourceTypes: font`，`topDomains` | 無已知差異 |
| no-scripting | 擋掉 script 請求；文件加上 CSP `script-src http: https:`；把 `<noscript>` 內容顯示出來 | DNR `block` script ＋ `modifyHeaders` 附加同一個 CSP；上游的 `noscript-spoof.js` 以 content script 注入 | `<noscript>` 只在頂層頁面顯示，子框架內不處理 |
| no-large-media | 回應標頭的 Content-Length ≥ 設定值（預設 50 KB）的 image／media 擋掉；可點擊載入 | DNR `responseHeaders` 條件比對 Content-Length（門檻以樣式字串表示，可在設定頁調整） | 沒有逐一「點擊後載入」；有右鍵選單的「暫時允許大型媒體元素」（0.5.5，見下） |
| no-csp-reports | 擋掉 CSP 報告請求 | DNR `block`，`resourceTypes: csp_report` | 無已知差異（只在設定頁與規則文字中出現） |
| no-cosmetic-filtering | 不做任何元素隱藏 | 在 uBO Lite 註冊 content script 與使用者指令碼時，把 css-* 那幾個腳本、以及 `<清單>-css-specific` 使用者指令碼排除該網站 | 重新整理頁面後生效（原版亦同）。0.5.5 起也涵蓋由使用者指令碼送出的外觀規則（自訂靜態過濾規則、匯入與即時清單） |
| no-popups | 分頁開出的新分頁，若不是使用者剛點的連結，關掉 | `webNavigation.onCreatedNavigationTarget` ＋ 記錄使用者點擊的連結 | 無已知差異；popunder 不處理 |

規則 ID：開關用 5,100,000–5,199,999；優先權 1,950,000（高於動態過濾 1,900,000，低於信任網站 2,000,000），對應原版「開關先於動態過濾、信任網站一律不過濾」的順序。

## Dashboard：對應方式

`dashboard.html` 以 iframe 載入各分頁。各分頁的訊息與對應：

- `dyna-rules`：`getRules` → 永久與暫時規則（防火牆＋網址規則＋開關）的字串陣列；`modifyRuleset` → 加入／移除規則。網址規則 0.5.5 起支援 block 與 allow（見下）。
- `whitelist`：`getWhitelist`／`setWhitelist` ↔ uBO Lite 的「不過濾」主機名稱。只支援主機名稱，其他形式（網址、正規表示式）回報為無效。
- `settings`：`userSettings`／`getLocalData`／備份／還原／重設。沒有對應的項目隱藏（雲端同步、CNAME、被擋元素的佔位）。0.5.5 起有「停用預先擷取」「停用超連結稽核」「使用右鍵選單」（見下）。uBO Lite 特有的設定（預設過濾模式、自動重新載入、嚴格封鎖）另放 Hybrid 分頁。
- `3p-filters`：`getLists` ↔ ruleset 清單；`applyFilterListSelection` ↔ 啟用／停用 ruleset；「立即更新」↔ 常駐程式的檢查更新。自訂清單匯入隱藏。
- `about`：`getAppData`。
- 另加「Hybrid」分頁：現有的 `hybrid/diag.html`（常駐程式、對照、問題記錄、診斷）。

## 信任的網站與本專案自己的規則

uBO Lite 以一條高優先權的 allow-all 規則處理「不過濾」的網站。實測 Chrome 對頁面最早的請求套用這條規則時有競速：簡單頁面上，我們的封鎖規則約每 8 次造訪就有 1 次仍擋下一個 script。因此動態過濾與開關的每一條規則在編譯時都直接排除信任的主機名稱（`excludedTopDomains`／`excludedRequestDomains`），信任清單一變就重新編譯。修正後 24/24 次造訪皆不受影響。

## 試過但沒有採用：大型媒體的「點擊後載入」

把上游的 `load-large-media-interactive.js` 註冊為 content script、並以一條只針對該分頁、條件與封鎖規則相同的暫時 `allow` 規則放行（2026-12-25 試作）。腳本有執行，但沒有標記任何元素：Chrome 會把被擴充功能擋下的圖片直接收合（計算後的 `display` 為 `none`），而上游腳本以「未載入且未被隱藏」判斷哪些元素要顯示佔位框，因此一個都找不到。要做出這個功能必須自行判斷哪些元素是被收合的，或修改上游腳本；兩者都不符合「原封使用上游檔案」的做法，先不做。暫時放行規則的設計（回應標頭條件相同，所以只會抵銷開關、不會放行被清單擋下的請求）可以沿用。

## 記錄器（0.5.4）

頁面是上游的 `logger-ui.html`，原封不動。背景端（`hybrid/logger-sw.js`）以上游的格式回答 `readAll` 等訊息。

每一列的資料從哪裡來：

| 欄位 | 來源 |
|---|---|
| 請求（網址、類型、方法、分頁、來源頁面） | `webRequest` 的觀察（只觀察，不攔截），與診斷共用同一組監聽器 |
| 是否被擋 | 瀏覽器回報的結果：`net::ERR_BLOCKED_BY_CLIENT`、被導向擴充功能資源、或正常完成 |
| 開關的規則文字（例如 `no-remote-fonts: example.com true`） | 瀏覽器回報命中的規則編號落在開關的範圍 → 由上游的 `HnSwitches` 物件產生文字 |
| 動態規則的文字（例如 `example.com cdn.test * block`） | 以上游的 `DynamicHostRuleFiltering` 對同一個請求求值，且結果與實際結果一致時採用 |
| 清單規則的文字（例如 `||doubleclick.net^`） | uBlock Origin 的靜態過濾引擎（Shadow Engine）對同一個請求的判定；與實際結果一致時採用 |
| 以上皆無、但請求確實被擋 | 顯示瀏覽器的規則編號，例如 `[DNR easylist #1234]` |
| 「過濾規則清單」查詢 | 與上游相同的做法：把規則編譯後，在各清單的已編譯內容中找完全相同的一行 |

與原版的差異：

- 瀏覽器執行的是編譯後的規則，不會回報「是哪一條過濾規則」。規則文字是由引擎**重新判定**同一個請求得到的；在測過的範圍內（真實網站約 13,400 個請求）兩者對靜態網路規則的判定一致，但這是推定，不是瀏覽器的回報。
- 只有網路請求。外觀過濾、scriptlet 的記錄沒有（uBO Lite 的外觀過濾不回報）。
- 隱藏的功能：DOM 檢視器、詳細資料裡的「網址規則」、元素選擇器、暫時停用某條規則。
- 「建立靜態過濾規則」會把規則加進「自訂靜態過濾規則」。
- 只有記錄器頁面開著的時候才觀察；關閉約 30 秒內停止，並釋放引擎佔用的記憶體。第一次開啟需要約 1 秒建立引擎，之後用快照。
- 工具列的盾牌按鈕（在記錄器內顯示該分頁的彈出面板）可用。

測試：HYB-LOG-01（16 項）。

## 0.5.5 補上的部分

### 網址規則（dynamic URL filtering）

格式與原版相同：`來源 網址 類型 動作`，例如 `* https://cdn.example.com/ads/ script block`。規則由上游的 `DynamicURLRuleFiltering` 物件保存，與防火牆規則、開關同在「我的規則」的文字裡（暫時／永久兩組）；備份檔用原版的欄位 `urlFilteringString`。

原版的判定順序（`evaluateZ`）：來源越明確越優先；同一來源內，指定類型的規則先於 `*`；其中網址最長者勝。這個順序在編譯時變成 DNR 規則的優先權（1,910,000 起，高於防火牆規則、低於開關），因此瀏覽器挑到的是同一條規則。網址以 `urlFilter` 的 `|` 前綴比對（區分大小寫）；含有 `*`、`^`、`|` 的網址改用正規表示式。

| 動作 | 這裡的做法 |
|---|---|
| block | DNR `block` |
| allow | DNR `allow`（高於防火牆規則與清單規則，與原版「網址規則先判定、allow 即放行」一致） |
| noop | **無法強制執行**。原版的意思是「動態規則到此為止，交給清單判定」；DNR 沒有「只否決某些規則」的動作。這類規則保留在文字裡，並在套用結果中列為不支援 |

類型用瀏覽器的請求類型名稱（`script`、`image`、`stylesheet`、`xmlhttprequest`、`sub_frame`…，與原版相同）；`*` 不含主文件。

驗證：HYB-UNIT-01 以固定亂數種子產生 300 組規則、對 9 萬多個（來源、網址、類型）組合比對上游物件與編譯後規則的判定，全部一致；HYB-URL-01（26 項）在瀏覽器裡以實際請求比對，並涵蓋 allow 壓過清單規則與防火牆規則、信任網站不受影響、Dashboard 分頁、記錄器對話框、備份還原。

記錄器的詳細資料面板因此開放「網址規則」分頁（原版的對話框）：列出該請求網址的各層前綴，可按綠色／紅色設定暫時規則，鎖頭存為永久。noop 那一格隱藏。

### 鍵盤快速鍵與右鍵選單

與原版相同的指令（`commands.js`）：開啟記錄器、開啟 Dashboard、放寬封鎖模式、切換外觀過濾、切換 JavaScript；元素移除與元素選擇器沿用 uBO Lite 的兩個指令。都沒有預設按鍵，到 `chrome://extensions/shortcuts` 指定。

「放寬封鎖模式」照原版的 profile（`11111 11010 11001 00001`）逐步放寬，只改暫時規則：把該網站的第三方／第三方腳本／第三方框架封鎖改成 noop、關掉 no-scripting，必要時重新載入分頁。

右鍵選單（設定頁可關閉，預設開啟，與原版相同）：

- 「封鎖元素…」：啟動 uBO Lite 的元素選擇器。原版會以滑鼠所在的元素為起點，這裡只是進入選擇模式。
- 「暫時允許大型媒體元素」：只在該分頁有大型媒體被「大型媒體」開關擋下時出現。按下後，該分頁在載入下一份文件之前不再擋大型媒體，並重新載入剛才被擋的圖片與影音。做法：一條只針對該分頁的工作階段 `allow` 規則，條件同樣是回應標頭——這類規則在回應抵達時才判定，能否決的只有「大型媒體」那條規則；清單或防火牆擋下的請求在送出前就已被擋，不受影響（HYB-CMD-01 驗證）。
- 原版另有「訂閱過濾清單」「檢視原始碼」「封鎖框架內的元素」，這裡沒有。

### 瀏覽器隱私設定

設定頁的「停用預先擷取」與「停用超連結稽核」（`chrome.privacy`）。**預設關閉**——原版預設開啟；本專案不在使用者沒有要求時更動瀏覽器設定。開啟後 Chrome 的設定頁會顯示該項目由擴充功能控制；在這裡關閉、重設、或移除擴充功能時交還給瀏覽器。還原原版 uBO 的備份時會照備份內的值套用。「防止 WebRTC 洩漏本機 IP」原版只在 Android 版 Firefox 提供，這裡同樣不顯示。

新增權限：`privacy`、`contextMenus`。實測（Chromium 158）：以「載入未封裝項目」安裝的擴充功能在重新載入後取得新權限，不會被停用，也沒有提示。

測試：HYB-CMD-01 21 項、HYB-URL-01 26 項、HYB-DASH-01 增為 43 項、HYB-SWITCH-01 增為 32 項、HYB-UNIT-01 增為 20 項。
