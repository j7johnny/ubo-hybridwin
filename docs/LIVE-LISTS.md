# 即時清單：在擴充功能內追蹤官方清單（0.5.3）

## 為什麼

過濾清單包在擴充功能裡，只有發新版才會變。uBlock Origin 則每隔幾小時自行更新；對 YouTube 這類經常變動的網站，差別主要來自「quick fixes」這份短清單（2026-12-24 的版本：535 行、98 KB、`! Expires: 12 hours`）。

使用者問過能否讓本機每天自動跟著 uBlock Origin 官方更新。當時我提出 A（CI 每天建置）與 B（本機內附 Node 自行建置），並說「純擴充功能自行抓清單、自行轉換」工作量最大、不建議。**這個判斷是錯的**：實作 Dashboard 時發現，本專案釘選的上游 uBO Lite 已經內建這套機制——

- `js/imported-lists.js`：匯入清單的管理，依清單自己的 `Expires` 排程更新（`alarms`）。
- `js/offscreen/compile-filters.js`：在 offscreen 文件裡用上游的解析器把清單編譯成 DNR 規則、外觀規則與 scriptlet。
- `js/compiled-filters.js`：DNR 規則以動態規則安裝；外觀規則與 scriptlet 以 `chrome.userScripts` 註冊。

所以有第三條路（C）：**不需要 CI、不需要 Node、不需要常駐程式**，由擴充功能自己追蹤官方清單。

## 這個版本做了什麼

1. **信任官方來源**（`tools/transform-hybrid.mjs` 第 8 步，一處錨定修改）。uBO Lite 把匯入的清單視為不可信，會丟掉需要信任的規則；YouTube 的 quick fixes 大量使用這類 scriptlet（`trusted-replace-xhr-response`、`trusted-rpfr` 等）。位址以 `https://ublockorigin.github.io/uAssets/`、`https://ublockorigin.github.io/uAssetsCDN/`、`https://ublockorigin.pages.dev/` 開頭的清單改以可信來源編譯。這與 uBlock Origin 對自家清單的做法相同，也與內建 ruleset（由同一批清單建置、同樣包含這些 scriptlet）的信任程度相同。其他來源維持不可信。
2. **Hybrid 分頁的開關**：「讓擴充功能自行追蹤官方的 quick fixes 清單」，以及「立即更新」。開關只是呼叫 uBO Lite 自己的 `importFilterList`／`applyRulesets`；預設關閉。
3. **立即更新**（`hybrid/live-sw.js`）：刪除該清單的已編譯快取，再讓 uBO Lite 重新下載與編譯。

## 條件與限制

- **必須開啟「允許使用者指令碼」**（`chrome://extensions` → 本擴充功能 → 詳細資料）。這是 Chrome 的每個擴充功能各自的開關，只有使用者本人能開。未開啟時，清單裡只有網路規則會生效；quick fixes 的主體是 scriptlet，等於沒有作用。Hybrid 分頁會顯示目前狀態。
- 開啟後擴充功能會自行連線到 `ublockorigin.github.io`（約每 12 小時一次）。這是擴充功能本身對外連線的情況之一，已寫入隱私說明。
- 內建的那一份 quick fixes 仍然同時套用。同一條 scriptlet 可能被注入兩次（一次來自內建 ruleset，一次來自即時清單）；官方已刪除的規則要等到下個版本才會從內建那份消失。是否造成問題，見下方 YouTube 的實測。
- 只處理 quick fixes。其餘官方清單（`filters`、`privacy`、`unbreak`…）更新週期是 5–7 天，仍由新版本帶入；技術上同樣可以匯入（「過濾規則清單」分頁的「匯入」），但 `filters.min.txt` 有約 24,000 行，會占用動態規則額度，未測試。
- 程式碼（scriptlet 的實作本身）仍是釘選的上游版本。清單若用到更新版 uBO 才有的 scriptlet，該規則會被丟棄，直到本專案推進上游基準並發新版。

## 驗證

`tests/hybrid/live.mjs`（HYB-LIVE-01，14 項）。測試用的本機 proxy 代答 `ublockorigin.github.io`，所以用的是真實位址但不離開機器：

- 清單由擴充功能下載並編譯；更新週期取自清單（0.5 天）。
- 網路規則、外觀規則、一般 scriptlet、**需要信任的 scriptlet** 都生效（已開啟「允許使用者指令碼」）。
- `!#if env_firefox` 區塊內的規則沒有被套用。
- 另一個來源的清單：一般 scriptlet 生效，需要信任的 scriptlet **沒有**生效。
- 發布端清單改變後，「立即更新」取得新內容。
- 關閉後清單與其效果全部消失。
- 未開啟「允許使用者指令碼」的設定檔：只有網路規則生效，分頁顯示該狀態。

真實位址（CI，2026-12-24）：在 Windows 的 Google Chrome 159 與 Linux 的 Chrome for Testing 159 上，擴充功能從 `ublockorigin.github.io` 下載 quick fixes，94 條網路規則中接受 70 條、產生 61 條瀏覽器規則，並註冊了三組使用者指令碼；YouTube 可播放影片正常播放、無廣告。細節與限制見 `docs/YOUTUBE-REPORT.md` 第 6 節。

## 對更新策略的影響

| 做法 | 追蹤速度 | 使用者端需要 | 風險／代價 |
|---|---|---|---|
| A：CI 定期建置＋常駐程式套用 | 取決於建置頻率 | 常駐程式；CI 排程（未啟用） | 依賴 repo 的 Actions |
| B：本機內附 Node 自行建置 | 可自訂 | 數十 MB 的 runtime | 沒有測試關卡；尚未實作 |
| C：即時清單（本版） | 清單自己的週期（quick fixes 12 小時） | 開一個 Chrome 開關 | 只涵蓋匯入的清單；scriptlet 實作仍是釘選版 |

C 與 A 互補：C 處理變動最快的 quick fixes，A（或手動發版）處理其餘清單與程式碼。B 的必要性因此大幅降低。
