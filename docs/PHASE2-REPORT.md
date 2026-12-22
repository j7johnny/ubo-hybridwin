# Phase 2 報告：擴充內 Shadow Engine 與診斷記錄

- 日期：2026-12-22（UTC）
- 執行位置：GitHub Actions（`ubuntu-24.04`、`windows-2025`）＋雲端 Linux 容器。使用者 Windows 主機未連線、未寫入。
- 主要證據：run [50947507586](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50947507586)（分支 `claude/phase-2`）。數據讀自 job log 的 `SUMMARY` 行。
- 瀏覽器：Chrome for Testing 159.0.8154.112（不是品牌版 Chrome）；Firefox 161／162 + uBO 1.78.0。

## 1. 產物

| 項目 | 值 |
|---|---|
| 版本 | Hybrid Blocker (unofficial) 0.2.0 |
| `hybrid-chromium-0.2.0.zip` SHA-256 | `d7d9488c86dd791915b2ee2e9aec068628b387e4e248fb2967cac6f45431107d`（雲端容器與 CI 相同） |
| 內容樹雜湊 | `d915f5e8c5f5c53cf2e3a175abebdeb2e8b74af7ba433adf15c801789dd73f8a` |
| 新增內容 | `hybrid/` 目錄約 13.4 MB（上游引擎模組約 1 MB、57 個 ruleset 的預編譯網路規則約 12 MB、public suffix list、診斷頁與隱私說明） |

**仍未在品牌版 Chrome 或真實瀏覽環境執行過。**

## 2. Shadow Engine 做什麼

- 啟用診斷後，上游 uBO 的靜態網路過濾引擎（SNFE）在擴充功能的 service worker 內執行，載入「目前啟用的 ruleset」對應的原始清單規則。
- 以非阻塞 `webRequest` 觀察每個請求，記錄完整引擎的判定與實際結果（由 `onErrorOccurred` 的 `ERR_BLOCKED_BY_CLIENT`、重導到擴充資源、或正常完成來判斷），並附上命中的 DNR 規則（`onRuleMatchedDebug`）。
- 只觀察：不攔截、不修改、不重送請求。

每個請求分類為：

| 分類 | 意義 |
|---|---|
| `agree-block` | 完整引擎會擋，實際也被擋或被重導到替代資源 |
| `agree-allow` | 完整引擎不擋，實際也沒擋 |
| `dnr-missed` | 完整引擎會擋，實際沒擋 —— **需要補的缺口** |
| `dnr-extra` | 完整引擎不擋，實際被擋 |
| `exempt` | 該網站在 uBOL 的「不過濾」模式 |
| `unknown` | 引擎未就緒或載入失敗 |

## 3. 結果總表

| 測試 ID | 內容 | 結果 |
|---|---|---|
| HYB-SHADOW-01 | 20 項檢查（見下） | 通過：兩平台 20/20 |
| HYB-SMOKE-01 | Phase 1 的 14 項 | 通過：兩平台 14/14 |
| BUILD-03／04 | 離線可重現；過濾資料與未修改建置相同 | 通過 |
| DIFF-02 network（14 案例） | A~B：13 相同、1 不同；A~C：13 相同、1 不同；B~C：14 相同 | 已執行 |
| DIFF-02 cosmetic（4 案例） | A~C：1 相同、3 不同；B~C：4 相同 | 已執行（與 Phase 1 相同） |
| 真實網站上的差異統計 | — | 未執行（需在真實瀏覽器使用，Phase 4） |
| 記憶體占用 | — | 未量測 |

HYB-SHADOW-01 涵蓋：預設關閉且關閉時不記錄；啟用後引擎由預編譯清單建立；每個案例都有記錄；記錄的結果與 fixture 伺服器實際收到的請求一致；`agree-block`、`agree-allow`、`dnr-missed` 各有案例被正確分類；DNR 規則歸屬；預設不記錄查詢字串；診斷頁與隱私頁可開啟且無錯誤；service worker 被停止後引擎由快照還原並繼續記錄；關閉後清除記錄與儲存資料且不再觀察。

## 4. 首個網路層缺口：實體網域（entity）條件

案例 NET-013：規則 `||gamezop.com^$domain=gplinks.*`（uBlock filters）。

| 組別 | 結果 |
|---|---|
| A：Firefox + uBO 1.78.0 | 阻擋 |
| B：Chrome + 官方 uBOL | 未阻擋 |
| C：Chrome + Hybrid | 未阻擋 |
| Hybrid 內的 Shadow Engine | 完整引擎判定阻擋 → 分類為 `dnr-missed` |
| 對照 NET-014（同一資源、無關頁面） | 各組皆未阻擋；Shadow Engine 分類為 `agree-allow` |

三種獨立方法得到相同結論。原因：`gplinks.*` 這種「任意頂級網域」的寫法無法表示為 DNR 的 initiator 網域，上游轉換器會丟棄該條件。

靜態統計（來自上游建置記錄，由 `tools/coverage-static.mjs` 整理）：

| 範圍 | 輸入規則 | 轉換器接受 | 轉換器拒絕 | 產出 DNR 規則 | 有網域條件被丟棄的規則 | 被丟棄的網域條件數 |
|---|---|---|---|---|---|---|
| 預設啟用的 6 個 ruleset | 142,864 | 142,684 | 130 | 21,145 | 94 | 326 |
| 全部 57 個 ruleset | 264,997 | 263,819 | 1,074 | 75,233 | 146 | 424 |

這些是轉換器自己回報的數字。「接受」只表示轉換器有產出，不保證行為與 uBO 相同；cosmetic、scriptlet 等非網路規則也計入「輸入規則」。它們不是相容度比例。

## 5. 效能（單次執行，僅供判斷可行性）

| 指標 | ubuntu-24.04 | windows-2025 |
|---|---|---|
| 規則數（預設 6 個 ruleset） | 138,163 | 138,163 |
| 首次載入（由預編譯清單） | 485 ms | 539 ms |
| service worker 重啟後載入（由快照） | 151 ms | 108 ms |
| 每個請求的評估時間（18 個請求平均） | 489 µs | 594 µs |

每請求時間的樣本只有 18 個，且包含引擎剛載入的暖機成本；Phase 0b 以 20,000 次重複量到約 2.5–10 µs。真實負載下的數值未量測。

啟用診斷時，service worker 會在瀏覽期間持續被喚醒，這與 uBOL「不需常駐程序」的設計相反。關閉診斷時會移除 `webRequest` 監聽，恢復原本行為；但引擎模組仍會在每次 service worker 啟動時被載入（未量測其成本）。

## 6. 隱私設計

- 診斷**預設關閉**，需使用者在診斷頁手動開啟。
- 讀取：請求網址、資源類型、發起頁面的 origin、分頁與框架編號、結果。不讀取標頭、內容、Cookie、表單資料。
- 保存：最近 2,000 筆在記憶體，最近 500 筆在 `storage.session`（關閉瀏覽器即清除）。記錄的網址預設移除查詢字串與片段。
- 寫入磁碟的只有引擎快照（規則資料，不含瀏覽資料）與兩個設定值。
- 不傳送任何資料；只有使用者按「匯出」才會產生檔案。
- 關閉診斷會停止觀察、清除記錄並刪除引擎快照（已由測試驗證）。
- 擴充功能內附 `hybrid/privacy.html`，About 頁的隱私權政策連結已改指向它。

## 7. 途中發現並修正的問題

1. 被 DNR 重導到替代腳本的請求（Google Analytics、GTM、adsbygoogle、gpt.js）起初被記為「放行」。原因是 web-accessible 資源使用動態 origin，不能用擴充功能 ID 比對；改為檢查 URL scheme。這個錯誤是由「記錄結果必須與伺服器實際收到的請求一致」這項檢查抓到的。
2. 差異測試的 oracle 原本沒有展開清單的 `!#include`，漏掉了 `ubo-link-shorteners.txt` 等子清單；已修正，並把前置處理環境改為 Firefox 上的 uBO。

## 8. 已知限制

1. Shadow Engine 只涵蓋**靜態網路規則的阻擋／放行**。不涵蓋：cosmetic、scriptlet、`redirect=`、`removeparam`、`csp`、header 規則、動態規則，以及使用者自訂規則與匯入清單。
2. 判定用的「來源」是 `webRequest` 提供的 initiator origin，沒有分別模擬 uBO 的分頁來源與框架來源；巢狀框架的情況未測試。
3. Shadow Engine 使用 Chromium 上 uBO 的前置處理環境，因此 uBOL 專用的替代規則可能被記為 `dnr-extra`。目前案例中未出現。
4. `ERR_BLOCKED_BY_CLIENT` 也可能來自其他擴充功能；診斷無法區分。
5. 上游建置記錄中有一則「找不到 `zeta_…` scriptlet」的訊息。官方預建版的記錄在同一位置有相同訊息，判斷為上游既有行為，未深入追查。
6. About 頁的 Documentation、Changelog 連結仍指向上游。
7. 引擎與預編譯清單使產物增加約 13 MB（ZIP 由 9.3 MB 增為約 12.6 MB）。
