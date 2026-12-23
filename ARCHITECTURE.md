# 架構（2026-12-23 改寫）

交接時的原始構想保留在 `docs/ARCHITECTURE-original.md`。本文件描述**目前實際存在**的架構，以及尚未實作的部分。決策的來龍去脈見 `docs/DECISIONS.md`，各項說法的證據見各階段報告。

## 1. 總覽

```
┌──────────────────────── Chrome（MV3）────────────────────────┐
│  Hybrid 擴充功能 = 官方 uBO Lite（未修改的上游建置）          │
│                    + patch + 品牌轉換 + hybrid/ 模組          │
│                                                               │
│  瀏覽器執行（不需背景程序）：                                 │
│    靜態 DNR ruleset ── 上游 filter→DNR 轉換器的產物           │
│    cosmetic／scriptlet 注入 ── uBO Lite 原有機制              │
│                                                               │
│  service worker（事件驅動）：                                 │
│    js/background.js（上游）                                   │
│    hybrid/entity-sw.js   實體網域規則：依造訪網站安裝動態規則 │
│    hybrid/diag-sw.js     診斷／Shadow Engine（預設關閉）      │
│         └─ hybrid/engine/  上游 uBO 靜態網路過濾引擎（SNFE）  │
└───────────────────────────────────────────────────────────────┘
        ▲ 尚未實作：Native Messaging
        ▼
┌──────────── Windows 常駐程式（Phase 5 起，原型階段）──────────┐
│  Node 主程序（native/host）  ←→  系統匣圖示（native/tray）    │
│  選配：本機 Proxy（HTML filtering、replace=、首次造訪競速）   │
└───────────────────────────────────────────────────────────────┘
```

Phase 1–4 的產物只有上半部：一個 unpacked 擴充功能，不需要常駐程式、登錄檔或憑證變更。

## 2. 建置管線

全部在 CI 執行，輸入皆已鎖定，建置過程不連網：

| 輸入 | 鎖定方式 |
|---|---|
| 上游原始碼（uBlock、uBOL-home、uAssets） | `upstream.lock.json`（commit） |
| 過濾清單 | `lists.lock.json` → GitHub Release 上的快照（SHA-256） |
| Patch | `patches/*.patch` |
| 品牌 | `hybrid/branding.json`、`hybrid/img/` |

步驟（`tools/build-hybrid.sh`）：套用 patch → 上游自己的 `tools/make-mv3.sh`（未修改）→ 組合引擎（`assemble-engine.sh`）→ 預編譯 Shadow Engine 資料（`build-shadow-data.mjs`）→ 產生實體網域規則範本（`build-entity-rules.mjs`）→ 品牌轉換（`transform-hybrid.mjs`，每個修改都錨定在上游確切文字上）→ 決定性 ZIP。

兩個設定檔：`full`（全部 57 個 ruleset，自用）與 `release`（排除 `licenses/release-excluded.json` 所列、授權未釐清的清單）。

同樣輸入在不同機器產生相同的 ZIP 雜湊（已在雲端容器與 GitHub runner 之間驗證）。

## 3. 對上游的修改原則

1. 能不改就不改：上游建置腳本、轉換器、引擎原樣使用。
2. 必須改原始碼時用 patch 檔（目前僅 P-002：決定性的 scriptlet 包裝名稱）。
3. 產物層的修改集中在一支轉換腳本，錨點消失即建置失敗，不會靜默套錯。
4. 語意判斷一律交給上游程式碼（轉換器、引擎）；本專案的程式碼只負責接線、安裝與觀察。

## 4. 執行期元件

### 4.1 實體網域規則（預設開啟）
`domain=name.*` 無法用 DNR 表示。建置時以上游轉換器產生範本；執行時以 `webNavigation` 篩選器只在主機名含已知名稱時被喚醒，確認符合 uBO 的實體語意後，為該網站加入 DNR 動態規則（ID 7,000,000–7,999,999，上限 500 個網站）。限制：首次造訪與頁面載入競速。

### 4.2 診斷／Shadow Engine（預設關閉）
上游 SNFE 在 service worker 內執行，載入目前啟用的 ruleset 對應的預編譯規則；以非阻塞 `webRequest` 觀察每個請求，記錄「完整引擎的判定」與「實際結果」並分類。只觀察。記錄僅存在記憶體與 `storage.session`。可匯出不含頁面位址的摘要。

### 4.3 預設過濾模式
Complete（上游預設為 Optimal），使通用 cosmetic 規則生效。

## 5. 平台限制（皆有實測，見 Phase 0b／3 報告）

| 限制 | 後果 | 可能的出路 |
|---|---|---|
| 沒有同步攔截（阻塞式 `webRequest` 無效） | 任何「看到請求才決定」的功能都只能事前安裝規則；實體網域規則首次造訪競速 | Proxy |
| 沒有回應內容改寫 | HTML filtering、`replace=` 不可行 | Proxy |
| 沒有 `dns` API | CNAME uncloaking 不可行 | Proxy 或 DNS |
| 靜態 ruleset 只在擴充功能載入時索引 | 清單更新需重新載入擴充功能 | 已驗證：改寫磁碟檔案後 `runtime.reload()` 會重新索引（需開發人員模式，unpacked 本來就需要） |
| `chrome.userScripts` 預設關閉 | 部分自訂規則功能需使用者手動開啟 | 無 |
| 新增 session 規則慢（約 170 ms） | 即時安裝的規則改用動態規則（約 25 ms） | — |

## 6. 測試架構

| 層 | 內容 |
|---|---|
| 引擎 | 上游 SNFE 於 Node 的冒煙測試 |
| 平台探測 | DNR 常數、API 存在性、reload 重新索引 |
| 擴充功能 | 冒煙、Shadow Engine、實體網域規則 |
| 差異測試 | 本機 HTTPS fixture；A = Firefox + 官方 uBO、B = Chrome + 官方 uBOL、C = Chrome + Hybrid、D／A0 = 無擴充基準；oracle = SNFE |
| 真實網站 | 固定清單的公開首頁，開啟診斷巡覽（手動觸發） |

瀏覽器：Chrome for Testing（穩定頻道）、runner 上安裝的品牌版 Google Chrome（經 DevTools 協定載入擴充功能）、Firefox。未知一律不計為通過。

## 7. 尚未實作

- 常駐程式（Native Messaging host、系統匣）：僅有原型與 CI 往返測試，未與擴充功能整合，未在使用者主機註冊。
- Proxy：未開始。
- 清單自動更新：機制已驗證可行，流程未實作。
- 動態防火牆／My Rules、uBO 版 Dashboard 分頁：未開始。
- 否定實體條件、redirect／regex 類實體規則：未處理。
