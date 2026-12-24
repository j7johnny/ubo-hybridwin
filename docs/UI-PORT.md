# 介面移植：使用 uBlock Origin 原版的頁面（進行中的工作文件）

原則（D28）：不仿製。把上游 `src/` 的頁面、腳本、樣式**原封不動**複製進套件，只換掉與背景溝通的那一層（`hybrid/ubo/hybrid-shim.js` 取代 `vapi-client.js`），背景端以原版背景的資料格式回應。每個做不到的項目以樣式隱藏並列在此處，不留下按了沒反應的控制項。

## 狀態

| 部分 | 上游檔案 | 背景端 | 狀態 |
|---|---|---|---|
| 彈出面板 | `popup-fenix.html/js/css` | `hybrid/popup-sw.js` | 完成（0.5.1） |
| 每個網站的開關 | 同上（`#extraTools`） | `hybrid/switches.js`、`switches-sw.js`、規則儲存 | 進行中（0.5.2） |
| Dashboard 外框 | `dashboard.html/js` | `hybrid/dashboard-sw.js` | 計畫中 |
| 我的規則 | `dyna-rules.html/js` | 規則儲存（暫時／永久，防火牆＋開關） | 計畫中 |
| 信任的網站 | `whitelist.html/js` | uBO Lite 的「不過濾」清單 | 計畫中 |
| 設定 | `settings.html/js` | 見下 | 計畫中 |
| 過濾清單 | `3p-filters.html/js` | uBO Lite 的 ruleset 啟用狀態；更新交給常駐程式 | 計畫中 |
| 我的過濾規則 | `1p-filters.html/js` | 待評估（需要在擴充功能內把規則轉成 DNR） | 計畫中 |
| 關於 | `about.html/js` | 版本資訊＋非官方聲明 | 計畫中 |
| 記錄器 | `logger-ui.html` | — | 不做；沿用診斷頁 |

## 每個網站的開關：對應方式

開關的狀態由上游的 `HnSwitches` 物件保存（暫時／永久兩組，與防火牆規則同一份「我的規則」文字）。`evaluateZ` 的階層語意（子網域繼承、較明確者優先）在編譯時展開成「區域」：每個設為 true 的主機名稱是一個區域，並排除其下設為 false 的主機名稱。

| 開關 | 原版做法 | 這裡的做法 | 差異 |
|---|---|---|---|
| no-remote-fonts | 擋掉該分頁的字型請求 | DNR `block`，`resourceTypes: font`，`topDomains` | 無已知差異 |
| no-scripting | 擋掉 script 請求；文件加上 CSP `script-src http: https:`；把 `<noscript>` 內容顯示出來 | DNR `block` script ＋ `modifyHeaders` 附加同一個 CSP；上游的 `noscript-spoof.js` 以 content script 注入 | 無已知差異 |
| no-large-media | 回應標頭的 Content-Length ≥ 設定值（預設 50 KB）的 image／media 擋掉；可點擊載入 | DNR `responseHeaders` 條件比對 Content-Length | 沒有「點擊後載入」；門檻固定 |
| no-cosmetic-filtering | 不做任何元素隱藏 | 在 uBO Lite 註冊 content script 時，把 css-* 那幾個腳本排除該網站 | 重新整理頁面後生效（原版亦同） |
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
