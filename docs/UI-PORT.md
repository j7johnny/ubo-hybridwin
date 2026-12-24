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
| no-large-media | 回應標頭的 Content-Length ≥ 設定值（預設 50 KB）的 image／media 擋掉；可點擊載入 | DNR `responseHeaders` 條件比對 Content-Length（門檻以樣式字串表示，可在設定頁調整） | 沒有「點擊後載入」 |
| no-csp-reports | 擋掉 CSP 報告請求 | DNR `block`，`resourceTypes: csp_report` | 無已知差異（只在設定頁與規則文字中出現） |
| no-cosmetic-filtering | 不做任何元素隱藏 | 在 uBO Lite 註冊 content script 時，把 css-* 那幾個腳本排除該網站 | 重新整理頁面後生效（原版亦同）；**不影響**由使用者指令碼送出的外觀規則（自訂靜態過濾規則、匯入與即時清單） |
| no-popups | 分頁開出的新分頁，若不是使用者剛點的連結，關掉 | `webNavigation.onCreatedNavigationTarget` ＋ 記錄使用者點擊的連結 | 無已知差異；popunder 不處理 |

規則 ID：開關用 5,100,000–5,199,999；優先權 1,950,000（高於動態過濾 1,900,000，低於信任網站 2,000,000），對應原版「開關先於動態過濾、信任網站一律不過濾」的順序。

## Dashboard：對應方式

`dashboard.html` 以 iframe 載入各分頁。各分頁的訊息與對應：

- `dyna-rules`：`getRules` → 永久與暫時規則（防火牆＋開關）的字串陣列；`modifyRuleset` → 加入／移除規則。網址規則不支援。
- `whitelist`：`getWhitelist`／`setWhitelist` ↔ uBO Lite 的「不過濾」主機名稱。只支援主機名稱，其他形式（網址、正規表示式）回報為無效。
- `settings`：`userSettings`／`getLocalData`／備份／還原／重設。沒有對應的項目隱藏（隱私類設定需要 `privacy` 權限；雲端同步）。uBO Lite 特有的設定（預設過濾模式、自動重新載入、嚴格封鎖）另放 Hybrid 分頁。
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
