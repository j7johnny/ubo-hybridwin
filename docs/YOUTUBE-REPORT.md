# YouTube 研究（2026-12-24）

目的：在把成品交給使用者日常使用之前，先了解 Hybrid 在 YouTube 上相對於官方 uBO Lite 與 Firefox 上的官方 uBlock Origin 的表現。

- 執行位置：GitHub Actions（`windows-2025`、`ubuntu-24.04`）。run [51495298386](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51495298386)（第一輪）、[51501205805](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51501205805)（第二輪，本文的數字以此為準）。
- 版本：Google Chrome 159.0.8154.59（Windows）、Chrome for Testing 159.0.8154.112（Linux）、Firefox 162／161；官方 uBO Lite 2026.1223.54；官方 uBlock Origin 1.78.2（測試前確認其清單顯示「一分鐘前更新」）；Hybrid 0.5.0（上游 `1b6e0e07`，清單快照 `lists-20261224-0246`）。
- 測試程式：`tests/youtube/`。每一組使用全新的拋棄式設定檔，未登入。

## 1. 結論

1. 在能測到的範圍內，**Hybrid、官方 uBO Lite、Firefox 上的官方 uBlock Origin 三者結果相同**：播放器沒有出現廣告、影片從頭正常播放、搜尋結果與首頁的廣告版位為 0、沒有出現「請停用廣告攔截器」訊息。未裝擴充功能的對照組在相同頁面確實收到並播出廣告。
2. Hybrid 在 YouTube 上的網路層判定與完整 uBO 引擎一致：約 2,800 個請求，漏擋 0、多擋 0。
3. **能測到的範圍很窄**（見第 4 節）。這份結果足以說明「Hybrid 沒有比官方 uBO Lite 差、基本機制有效」，不足以說明「在您的帳號與網路下長期有效」。
4. 對 YouTube 而言，決定成敗的主要是**清單的新鮮度**，不是引擎差異。這是成品必須處理的事（第 5 節）。

## 2. 靜態分析：YouTube 的規則靠什麼機制

以清單快照中 uBlock filters 系列的原始清單統計（含所有條件區塊）：提到 YouTube 的規則 215 行，其中 scriptlet 109、網路規則 88、cosmetic 11、其他 7。

| 機制 | Chrome MV3 可否實作 | 清單的處理方式 |
|---|---|---|
| Scriptlet（改寫播放器回應中的廣告欄位、攔截特定呼叫） | 可以 | YouTube 擋廣告的主力。預設清單中適用於 Chromium 的 YouTube scriptlet 都在 Hybrid 的建置產物中找得到對應的參數 |
| 網路規則（阻擋、例外、redirect 到空資源） | 可以（DNR） | 已轉換 |
| `replace=`（改寫 XHR 回應內容）16 行 | **不行** | 清單把它們放在 `!#if cap_html_filtering` 的 Firefox 分支；Chromium 分支改用功能相同的 scriptlet（`trusted-replace-xhr-response`、`trusted-rpfr`） |
| HTML 過濾（`##^script:has-text`）1 行 | **不行** | 同上，Chromium 分支以 `rmnt, script` scriptlet 代替 |

也就是說，清單維護者已經為 YouTube 準備了不需要改寫回應的 Chromium 版本規則。Hybrid 與官方 uBO Lite 使用的就是這一組；兩者的差別只在清單日期。

非預設的清單（Annoyances、experimental）另有約 15 條 YouTube 規則，需使用者自行啟用該清單才會生效，官方 uBO Lite 亦同。

## 3. 實測

每組造訪 16 個觀看頁、2 個搜尋頁、首頁、1 個內嵌頁，各 2 輪。觀看頁在載入後靜音播放，每 4 秒取樣一次，共約 40 秒。量測全部取自頁面本身（`tests/youtube/probe.js`）：播放器回應中的廣告欄位、播放器是否處於廣告狀態、影片時間是否前進、廣告版位元素、錯誤與偵測訊息。

### 3.1 觀看頁

16 部影片中有 **15 部對每一組（包含未裝擴充功能的對照組）都被 YouTube 拒絕**（「請登入以確認您不是機器人」）。這是 YouTube 對資料中心 IP 的處理，與擴充功能無關。以下只有那 1 部可播放的影片，2 輪 × 2 個 runner，每組 4 次造訪。

| 組別 | 頁面中仍有廣告資料 | 播放中出現廣告 | 內容播放超過 20 秒 | 偵測訊息／播放器錯誤 |
|---|---|---|---|---|
| Chrome，無擴充功能 | 4/4 | 2/4 | 4/4 | 0 |
| Firefox，無擴充功能 | 4/4 | 2/4 | 4/4 | 0 |
| Chrome + 官方 uBO Lite | 0/4 | 0/4 | 4/4 | 0 |
| Chrome + Hybrid | 0/4 | 0/4 | 4/4 | 0 |
| Firefox + 官方 uBlock Origin | 0/4 | 0/4 | 4/4 | 0 |

對照組第二輪的時間軸（Linux）：40 秒內 9 次取樣全部是廣告。同一輪的三個擋廣告組：第一次取樣時影片已播到約 5 秒，之後每 4 秒前進 4 秒。

### 3.2 搜尋與首頁（每組 6 次造訪合計，兩個 runner 的範圍）

| 組別 | 廣告版位（`ytd-ad-slot-renderer`） | 動態消息內廣告 |
|---|---|---|
| Chrome，無擴充功能 | 28 | 29–37 |
| Firefox，無擴充功能 | 27–28 | 29–34 |
| Chrome + 官方 uBO Lite | 0 | 0 |
| Chrome + Hybrid | 0 | 0 |
| Firefox + 官方 uBlock Origin | 0 | 0 |

### 3.3 網路層（僅 Chrome 各組可量測）

| 組別 | 請求數 | 被擴充功能擋下 | 仍完成的廣告相關請求 |
|---|---|---|---|
| 無擴充功能 | 約 2,700 | 0 | 163–166 |
| 官方 uBO Lite | 約 3,000–3,200 | 239–468 | 108 |
| Hybrid | 約 2,800–3,000 | 249 | 108 |

兩者「仍完成」的 108 個完全相同：`googleads.g.doubleclick.net/pagead/id`（70，清單刻意放行）與 `static.doubleclick.net/instream/ad_status.js`（38，被導向空白替代資源）。這是 uBO 清單的設計，不是漏擋。

Hybrid 的診斷（Shadow Engine）在 YouTube 上：agree-block 約 400、agree-allow 約 2,400–2,500、**dnr-missed 0、dnr-extra 0**。

### 3.4 第一輪發現並修正的問題

- **Shadow Engine 沒有把請求方法（GET／POST）交給引擎**，使 `method=get` 的規則在診斷中一律判為「不符」。第一輪在 Linux 上因此出現 108 個假的「多擋」（規則是 `/\.googlevideo\.com\/videoplayback\?expire=…/$xhr,3p,method=get,domain=www.youtube.com`）。已修正，第二輪為 0。受影響的只有診斷的判讀，不影響實際過濾。先前真實網站巡覽的「0 多擋」不受影響（該錯誤只會製造假的「多擋」或假的「漏擋」，而當時兩者皆為 0）。
- 第一輪 Firefox 兩組因測試參數錯誤沒有執行，第二輪已補上。

### 3.5 未能解釋的觀察

第一輪在 Windows 的 Google Chrome 上，**官方 uBO Lite** 那一組的可播放影片兩輪都停在 0 秒，首頁的影片項目為 0；同一輪的 Hybrid 正常。第二輪沒有重現（官方 uBO Lite 正常播放）。第一輪沒有留下足夠的資料判斷原因，只記錄為「出現過一次」。

## 4. 這份結果沒有涵蓋的

- **登入狀態**。YouTube 對擋廣告的偵測與警告主要針對登入的使用者，測試全程未登入，也沒有觀察到任何偵測訊息。
- **住宅網路**。runner 是資料中心 IP，94% 的影片直接被拒絕，樣本只有 1 部影片。
- **片中廣告、長影片、直播、Shorts、YouTube Music、行動版**。每次只看前 40 秒。
- **內嵌播放器**。headless 下內嵌頁在任何一組都沒有開始播放，沒有資料。
- **時間**。YouTube 的做法與清單每天都在變；這是 2026-12-24 的一個時間點。
- 每個情境的樣本數是個位數，不能做統計上的比較。

## 5. 對成品的影響

1. **更新機制是必要功能，不是附加功能。** uBlock Origin 每隔幾小時自行更新 quick fixes 清單；官方 uBO Lite 與 Hybrid 的清單都包在擴充功能裡，只能靠發布新版。Hybrid 的常駐程式提供一鍵更新，但新版仍需有人觸發 CI 建置並發布。
2. **建議定期建置**（例如每天一次，測試全過才發布）。這需要讓 CI 自動發布 Release，屬於需要使用者同意的事項，目前**沒有啟用**，只能手動觸發。
3. **對照功能直接服務於這個問題**：YouTube 出狀況時，用彈出視窗的按鈕把同一頁開到「Chrome + 官方 uBO Lite」或「Firefox + 官方 uBlock Origin」，可以立刻分辨是 Hybrid 的問題、清單過期，還是連官方版本也還沒跟上。
4. 上游的版本基準（uBO 程式碼）也需要跟著推進，否則新規則用到的新 scriptlet 會被丟掉。`tools/refresh-pins.mjs` 可推進基準；這次由 12-20 的 commit 推進到 12-23 的 commit，全部測試通過。

## 6. 即時清單（2026-12-24 補充，Hybrid 0.5.3）

run [51651185208](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51651185208)，增加一組「Hybrid ＋即時清單」：在測試設定檔開啟「允許使用者指令碼」，並讓擴充功能從**真實位址** `https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt` 下載官方 quick fixes（做法見 `docs/LIVE-LISTS.md`）。

| 項目 | Google Chrome 159（Windows） | Chrome for Testing 159（Linux） |
|---|---|---|
| 清單下載時間（UTC） | 2026-12-24 19:43 | 2026-12-24 19:42 |
| 清單自報的更新週期 | 0.5 天 | 0.5 天 |
| 網路規則：總數／接受／拒絕 | 94／70／24 | 94／70／24 |
| 產生的瀏覽器規則 | 61（其中 regex 6） | 61 |
| 註冊的使用者指令碼 | isolated scriptlets、specific CSS、main scriptlets | 同左 |
| 可播放影片：出現廣告／內容播放超過 20 秒（2 次造訪） | 0／2 | 0／2 |
| 搜尋與首頁的廣告版位（6 次造訪） | 0 | 0 |

- 被拒絕的 24 條網路規則是 Chrome 無法實作的類型（例如 `replace=`）；清單裡另有對應的 scriptlet 版本。
- 開啟即時清單後，同一批 scriptlet 會同時由內建 ruleset 與即時清單各注入一次。在這個樣本裡播放正常，時間軸與未開啟即時清單的 Hybrid 組沒有差別。
- 樣本與第 4 節的限制相同（1 部可播放影片、未登入、資料中心 IP）。這只能說明「開啟即時清單沒有把 YouTube 弄壞，且清單確實被下載、編譯、註冊」，不能說明「它讓 YouTube 的擋廣告效果更好」——在測試當下，內建清單與即時清單的內容只差不到一天。它的價值在於幾天之後內建清單過期時，這一點只能靠長期使用觀察。
- 本輪其餘各組的結果與第 3 節一致：未裝擴充功能有廣告，四個擋廣告的組合（官方 uBO Lite、Hybrid、Hybrid＋即時清單、Firefox uBO）皆無。
