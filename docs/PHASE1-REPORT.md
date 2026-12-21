# Phase 1 報告：Hybrid 擴充基礎

- 日期：2026-12-21（UTC）
- 執行位置：GitHub Actions（`ubuntu-24.04`、`windows-2025`）＋雲端 Linux 容器。使用者 Windows 主機未連線、未寫入。
- 主要證據：run [50831892941](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50831892941)（分支 `claude/phase-1`）。數據讀自 job log 的 `SUMMARY` 行；雲端工作階段無法下載 CI artifact。
- 瀏覽器：Chrome for Testing 159.0.8154.112（不是品牌版 Chrome）；Firefox 161／162 + uBO 1.78.0。

## 1. 產物

| 項目 | 值 |
|---|---|
| 名稱 | Hybrid Blocker (unofficial) |
| 版本 | 0.1.0 |
| Extension ID | `eljbgaibcchnjgnimeloonbehkieclmp`（由 manifest `key` 固定） |
| 上游 | gorhill/uBlock `5f4b98cf0e1ee7c27a10df7f8c6052c9d26c59e2` |
| 清單快照 | Release `lists-20261221-1459`，SHA-256 `38d765e3…a4c06eac` |
| `hybrid-chromium-0.1.0.zip` SHA-256 | `9c0b3a33857f3edd4c5304ba0e7535af6a4883f8ed5c9dae69edb42703e596cb` |
| 內容樹雜湊 | `32e70293f0740fd99bd737b37d547ab29cb59c25a93c33b9d8f68df893638590` |
| 檔案數 | 938 |

這個版本在過濾行為上等同官方 uBO Lite，尚未加入任何 Hybrid 獨有功能。**尚未在品牌版 Chrome 或任何真實使用環境載入過。**

## 2. 結果總表

| 測試 ID | 內容 | 結果 |
|---|---|---|
| BUILD-03 | 以鎖定的上游 + 清單快照，在無網路 namespace 建置兩次 | 通過：兩次 ZIP 雜湊相同 |
| BUILD-03 跨環境 | 雲端容器與 GitHub runner 各自建置 | ZIP 雜湊相同（`9c0b3a33…`） |
| BUILD-04 | Hybrid 與未修改建置的 `rulesets/` 比對 | 遮蔽 P-002 影響的名稱後完全相同 |
| HYB-SMOKE-01 | 14 項檢查（固定 ID、名稱、版本、權限、預設 ruleset、Popup／Dashboard 無錯誤、非官方聲明、回報功能已移除） | 通過：兩平台 14/14 |
| DIFF-02 C 組 network | 12 案例 | C 與 oracle 12 一致；C 與 B 12 相同；C 與 A 12 相同 |
| DIFF-02 C 組 cosmetic | 4 案例 | C 與 B 4 相同；C 與 A 1 相同、3 不同 |
| 品牌版 Chrome 載入 | — | 未執行（Phase 4） |
| `chrome.userScripts` 路徑 | — | 未測（需手動開啟 Allow User Scripts） |

Phase 1 的目標是「行為與官方 uBOL 一致」，在目前 16 個案例上成立。與 Firefox uBO 的 3 個 cosmetic 差異原樣繼承自 uBOL，尚未處理。樣本 16 個案例，不構成相容度比例。

## 3. Hybrid 相對於未修改建置改了什麼

共 90 個檔案項目不同，其中 71 個是各語系的 `messages.json`（產品名稱）。其餘 19 項：

| 類別 | 檔案 | 內容 |
|---|---|---|
| 身分 | `manifest.json` | `key`、版本、`short_name`、`author`、`homepage_url`；新增 `webRequest`、`declarativeNetRequestFeedback` 權限 |
| 圖示 | `img/` 下 10 個檔案 | 換成自製圖示（`tools/make-icons.py`） |
| 介面 | `dashboard.html` | About 頁加入非官方聲明與來源資訊；logo 替代文字 |
| 介面 | `css/popup.css` | 隱藏回報按鈕 |
| 移除 | `report.html`、`js/report.js` | 移除向上游 issue tracker 回報的功能 |
| 移除 | `log.txt` | 建置記錄不放進產物 |
| 新增 | `hybrid-build.json` | 建置來源資訊 |
| Patch P-002 | `js/offscreen/make-scriptlets.js`、`rulesets/scripting/scriptlet/main/scriptlet-begin.js` | 見第 4 節 |

`webRequest` 權限目前沒有任何程式碼使用，是為 Phase 2 預留。

移除回報功能的理由：非官方修改版的問題不應送到 uBlock Origin 的 issue tracker。

## 4. Patch 與轉換方式

- **P-001**（Phase 0b）：引擎的 `publicsuffix.js` shim，只用於測試用的引擎組合，尚未進入擴充功能產物。
- **P-002**：`src/js/make-scriptlets.js` 的包裝函式名稱由隨機 UUID 改為內容雜湊。查證結果：該名稱只用來讓每個匯入的 scriptlet 有唯一的函式名，上游以它排序。改為內容雜湊後仍然唯一，且相同輸入產生相同輸出。此檔同時在建置期與擴充功能內（編譯使用者自訂規則時）執行，所以雜湊用純 JS 實作，不依賴 Node。
- **品牌轉換**（`tools/transform-hybrid.mjs`）：在上游建置完成後套用。每個修改都錨定在上游的確切文字上，錨點消失就直接失敗，不會靜默套錯。
- 上游的建置腳本 `tools/make-mv3.sh` 原樣使用，未修改。

## 5. 清單快照改為 Release

- `.github/workflows/list-snapshot.yml`（手動觸發）：執行一次未修改的上游線上建置，把清單快取打包發布為 prerelease，附逐檔雜湊與授權宣告清冊。
- `lists.lock.json` 記錄採用的快照標籤與 SHA-256；`tools/fetch-lists.sh` 下載後驗證雜湊。
- 建置本身完全不連網。更新清單 = 重新執行快照 workflow 並更新 lock 檔。
- 快照內含上游建置產生的 `secret.txt`。這個值在官方預建版的 `log.txt` 中同樣是公開的；它的確切安全意義未進一步分析。

## 6. 已知問題與未完成

1. About 頁的 Privacy policy、Documentation、Changelog 連結仍指向上游 uBOL 的頁面。Phase 2 開始使用 `webRequest` 之前，必須換成本專案自己的隱私說明。
2. 產品名稱「Hybrid Blocker (unofficial)」與圖示是暫定值，集中在 `hybrid/branding.json` 與 `hybrid/img/`，可隨時更換。
3. Extension ID 的私鑰在產生後已銷毀。Unpacked 安裝不需要私鑰；代價是日後無法以同一個 ID 打包 CRX。
4. 語系字串以字串取代方式改名（623 處），未逐一人工檢視各語言的語句是否通順。
5. `rulesets/` 以外，P-002 是否影響執行期行為只由冒煙測試與差異測試間接涵蓋，沒有針對匯入 scriptlet 的專門測試。
6. 清單授權的散布條款確認仍未完成（見 Phase 0c 報告第 6 節）。這個 ZIP 內含全部 57 個 ruleset 的編譯結果。
7. 假設 H1、使用者主機盤點：未執行。
