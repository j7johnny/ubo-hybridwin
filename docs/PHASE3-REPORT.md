# Phase 3 報告：補上兩個已量測的缺口

- 日期：2026-12-22（UTC）
- 執行位置：GitHub Actions（`ubuntu-24.04`、`windows-2025`）＋雲端 Linux 容器。使用者 Windows 主機未連線、未寫入。
- 主要證據：run [50953404798](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50953404798)（分支 `claude/phase-3`）。數據讀自 job log 的 `SUMMARY` 行。
- 瀏覽器：Chrome for Testing 159.0.8154.112（不是品牌版 Chrome）；Firefox 161／162 + uBO 1.78.0。

## 1. 範圍

本階段只處理 Phase 2 量測到的兩個缺口。路線圖中 Phase 3 列出的其他項目（動態防火牆／My Rules、Dashboard 補齊、清單更新流程）**沒有做**，見第 7 節。

## 2. 產物

| 項目 | 值 |
|---|---|
| 版本 | Hybrid Blocker (unofficial) 0.3.0 |
| `hybrid-chromium-0.3.0.zip` SHA-256 | `d76d87ebb757acbb0d9246eeab31e4d8d68269fd27b51e55ee95fa6e3beccd71`（雲端容器與 CI 相同） |
| 新增權限 | `webNavigation` |

**仍未在品牌版 Chrome 或真實網站執行過。**

## 3. 結果總表

| 測試 ID | 內容 | 結果 |
|---|---|---|
| DIFF-02 network（15 案例） | C 與 A（Firefox uBO） | **15 相同、0 不同**（Phase 2：13 相同、1 不同） |
| DIFF-02 cosmetic（4 案例） | C 與 A | **4 相同、0 不同**（Phase 2：1 相同、3 不同） |
| DIFF-02 | B（官方 uBOL）與 A | network 13 相同、2 不同；cosmetic 1 相同、3 不同 |
| HYB-ENTITY-01 | 實體網域規則 14 項檢查 | 通過：兩平台 14/14 |
| HYB-SHADOW-01 | 21 項（新增：開啟實體網域規則後 Shadow Engine 改判為一致） | 通過：兩平台 21/21 |
| HYB-SMOKE-01 | 16 項（新增：`webNavigation` 權限、預設模式為 Complete） | 通過：兩平台 16/16 |
| BUILD-03／04 | 離線可重現；靜態 ruleset 與未修改建置相同 | 通過 |
| 首次造訪覆蓋率 | 見第 5 節 | **部分**：取決於網路延遲與背景程序狀態 |

樣本為 19 個人工設計的案例，其中 5 個是專為這兩個缺口設計的。**「19 個案例全部一致」不代表任何整體相容度比例**；未測的類別仍然很多。

## 4. 做法

### 4.1 通用 cosmetic 規則

- 確認原因：官方 uBOL 切換到 Complete 模式後，COS-001–003 都會隱藏（本地實測）。
- 修改：Hybrid 的預設過濾模式由 Optimal 改為 Complete（`js/mode-manager.js` 的預設值，一處錨定修改）。使用者仍可在設定頁改回。
- 代價：上游在設定頁註明 Complete 模式「可能使用較多網頁資源」。實際影響未量測。

### 4.2 實體網域條件（`domain=name.*`）

- **建置期**（`tools/build-entity-rules.mjs`）：從清單快照挑出含正向實體網域條件的網路規則，把實體改寫為佔位主機名後交給上游自己的 filter→DNR 轉換器，得到規則範本。
- **執行期**（`extension/hybrid/entity-sw.js`）：以 `webNavigation.onBeforeNavigate` 搭配 URL 篩選器，只在主機名含有已知名稱時被喚醒；確認符合 uBO 的實體語意後，為該網站加入 DNR 動態規則。之後由瀏覽器執行規則。
- 可在診斷頁關閉；關閉、更換清單或資料更新時會移除所有已加入的規則。

建置期統計（全部 57 個 ruleset）：

| 項目 | 數量 |
|---|---|
| 含正向實體網域條件的規則 | 424 |
| 產出的規則範本 | 362 |
| 不同的名稱 | 388 |
| 略過：動作不是 block／allow（如 redirect） | 12 |
| 略過：正規表示式規則 | 8 |
| 略過：轉換器回報不支援 | 27 |
| **未處理**：含否定實體條件（`domain=~name.*`）的規則 | 196（其中 193 個在挪威語清單） |

語意檢查（皆通過）：`gplinks.co.uk`（多段公共後綴）會安裝；`www.gplinks.net` 對應到 `gplinks.net`；`gplinks.evil-example.com` 與 `notgplinks.org` 不會安裝。

### 4.3 開發中量到的兩個平台事實

1. `webNavigation` 的 `hostContains: '.name.'` 在 Chrome 158／159 不會比對到以該名稱開頭的主機，與文件描述不符；改為同時註冊 `hostPrefix` 與 `hostContains`。
2. 在 uBOL 既有約 760 條 session 規則的情況下，新增一條 session 規則約需 170 ms，新增一條動態規則約 25 ms（Chromium 158，單次量測）。因此改用動態規則。

## 5. 已知限制：首次造訪的競速

規則是在導覽開始時才安裝，與頁面載入賽跑。第二次造訪起一律生效（已列為必過的檢查）；**首次造訪則不保證**。量測方式：每種情況 3 次，文件由本機伺服器立即回應（0 ms，真實網路不會這麼快）或延遲 100 ms。

| 背景程序 | 文件延遲 | ubuntu-24.04 | windows-2025 | 雲端容器 |
|---|---|---|---|---|
| 執行中 | 0 ms | 0/3 | 0/3 | 0/3 |
| 已停止 | 0 ms | 0/3 | 0/3 | 0/3 |
| 執行中 | 100 ms | 3/3 | 3/3 | 3/3 |
| 已停止 | 100 ms | 3/3 | 0/3 | 2/3 |

合併到 `main` 後的 run [50954372735](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50954372735) 再量一次：「已停止、100 ms」在兩個平台都是 0/3（上表的 ubuntu 3/3 沒有重現）；其餘三列與上表相同。背景程序停止時的結果在不同次執行之間不穩定。

安裝耗時：背景程序執行中約 23–37 ms（Windows 的 0 ms 情境為 61–74 ms）；已停止時約 30–66 ms（不含背景程序本身的啟動時間）。

結論：背景程序執行中且文件回應不低於約 100 ms 時，首次造訪可覆蓋；背景程序休眠時不可靠。這是 MV3 沒有同步攔截能力（PARITY F12）的直接後果，在擴充功能內無法完全消除。uBO 沒有這個限制。

## 6. 其他已知限制

1. 否定實體條件（`~name.*`）未處理：上游轉換器直接丟棄排除條件，靜態規則因此在那些網站上多擋。未量測實際影響。
2. redirect、正規表示式類的實體規則被略過（共 20 條範本）。
3. 動態規則數量與 uBOL 共用配額（安全規則 30,000 條）。本功能上限為 500 個網站；達到上限後不再安裝，沒有淘汰舊網站的機制。
4. 已安裝的規則會保存在本機的擴充功能規則儲存區（含造訪過的符合網站名稱），直到關閉功能、更換清單或更新擴充功能。這一點已寫入隱私說明。
5. 與 uBOL「不過濾」模式（信任網站）的交互作用未測試。
6. 只處理 `domain=`／`from=`（發起端）；`to=name.*`（請求端）未處理，數量未統計。
7. Complete 模式的效能影響未量測。

## 7. 路線圖 Phase 3 中尚未進行的項目

- 動態防火牆／My Rules 轉為 DNR 規則（PARITY F06）
- Dashboard 補齊（uBO 的 My Rules、Support 等分頁）
- 清單更新流程（目前清單只隨擴充版本更新）
- Scriptlet、`redirect=`、`removeparam`、CSP 類別的差異測試案例
