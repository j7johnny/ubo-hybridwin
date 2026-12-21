# Phase 0b 報告：最小建置與可行性驗證

- 日期：2026-12-21（UTC）
- 執行位置：Claude Code 雲端 Linux 容器（暫時性）。使用者 Windows 主機未連線、未寫入。
- 瀏覽器：Playwright Chromium 158.0.8127.88（headless）。**不是**品牌版 Chrome，也不是 Windows。
- 上游：見 `upstream.lock.json`（uBO `5f4b98cf`、uBOL-home `32e3929d`、uAssets `fb4dcb7b`）。
- 重現：`npm run upstream && npm run engine && npm run test:engine && npm run test:probe && npm run test:diff`
- 證據：`reports/engine-smoke.json`、`reports/probe.json`、`reports/diff/`

## 1. 結果總表

| 測試 ID | 內容 | 結果 |
|---|---|---|
| ENG-SMOKE-01 | 上游 SNFE 在 Node 22 載入 7 份真實清單並判定請求 | **通過**（3/3 案例；130,715 條規則） |
| PROBE-01 static | 讀取 DNR 常數與 API 存在性 | **通過**（見第 2 節） |
| PROBE-01 observation | MV3 非阻塞 `webRequest` 可觀察被 DNR 阻擋的請求及 tab/frame 上下文 | **通過** |
| PROBE-01 proxy | `chrome.proxy` PAC 僅作用於該 profile；DNR 標記 header 可傳到 proxy | **通過**（HTTP；HTTPS 未測） |
| PROBE-01 engine | 上游 SNFE 在擴充功能 service worker 內執行 | **通過**（需 patch P-001） |
| PROBE-01 reload（假設 H1） | 改寫磁碟上的靜態 ruleset 後 `runtime.reload()` 重新索引 | **未知**：reload 後擴充功能在此測試環境中沒有恢復 |
| DIFF-01 | 四組黑箱差異測試骨架 | D、B 已執行；**A（Firefox + uBO）、C（Hybrid）未執行** |
| CI-01 | GitHub Actions workflow | **未執行**（尚無 repo） |
| BUILD-01 | 從原始碼建置官方 uBOL | **未執行**（此容器無法連到清單伺服器；已寫入 CI） |
| INV-01 | 使用者 Windows 主機盤點 | **未執行**（無法連線） |

## 2. Chrome API 實測（Chromium 158）

DNR 常數（解決 Phase 0 的 Unknown）：

| 常數 | 值 |
|---|---|
| `GUARANTEED_MINIMUM_STATIC_RULES` | 30,000 |
| `MAX_NUMBER_OF_STATIC_RULESETS` | 100 |
| `MAX_NUMBER_OF_ENABLED_STATIC_RULESETS` | 50 |
| `MAX_NUMBER_OF_DYNAMIC_RULES` | 30,000 |
| `MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES` | 5,000 |
| `MAX_NUMBER_OF_SESSION_RULES` | 5,000 |
| `MAX_NUMBER_OF_UNSAFE_SESSION_RULES` | 5,000 |
| `MAX_NUMBER_OF_REGEX_RULES` | 1,000 |
| `getAvailableStaticRuleCount()`（只啟用 1 條規則時） | 329,999 |

最後一項表示在沒有其他擴充功能佔用時，單一擴充可用的靜態規則約 33 萬條（30,000 保證 + 全域共用池）。官方 uBOL 全部 57 個 ruleset 合計 71,665 條，低於此值。全域池會被其他擴充功能分用，實際值需在使用者環境讀取。

API 存在性：

| API | 結果 | 意義 |
|---|---|---|
| `declarativeNetRequest.onRuleMatchedDebug` | 存在，且實際收到命中事件（ruleId、rulesetId、tabId） | unpacked 安裝可做 DNR 命中記錄 |
| `webRequest` 非阻塞事件 | 可用；被 DNR 阻擋的請求仍觸發 `onBeforeRequest`，並以 `onErrorOccurred` 回報 `net::ERR_BLOCKED_BY_CLIENT`；含 `tabId`、`frameId`、`parentFrameId`、`documentId`、`frameType`、`initiator` | Shadow Engine 與 Logger 的上下文來源成立 |
| `webRequest` 阻塞 listener | `addListener` 不拋錯，但**沒有效果**（請求照常到達伺服器） | 確認無同步攔截（F12） |
| `webRequest.filterResponseData` | 不存在 | HTML filtering、`replace=` 只能靠 proxy |
| `chrome.dns` | 不存在 | 擴充內無法做 CNAME uncloaking |
| `browser.publicSuffix` | 不存在 | 引擎須使用內附的 public suffix list |
| `chrome.proxy.settings` | 可用；`levelOfControl` = `controlled_by_this_extension` | Proxy 路由不需動系統代理 |
| `runtime.connectNative` | 函式存在（未實際連線） | Native Messaging 待 Windows 測試 |
| `chrome.userScripts` | `undefined` | 新安裝預設關閉，需使用者手動開啟「Allow User Scripts」 |

## 3. 引擎可行性

| 指標 | Node 22 | Chromium 158 service worker |
|---|---|---|
| 規則數 | 130,715 | 130,715 |
| 從原始清單編譯 | 549 ms（含讀檔） | 536 ms |
| 產生快照 | 約 150 ms | 158 ms |
| 快照大小 | 約 5.3 M 字元 | 約 5.3 M 字元 |
| 從快照還原 | 28 ms | 34 ms |
| `storage.local` 寫入 / 讀取快照 | 不適用 | 113 ms / 44 ms |
| 單次判定 | 未測 | 約 2.7 µs（20,000 次平均） |
| 行程記憶體（RSS） | 約 190 MB | 未測 |

數據為單次執行、單一機器，僅供判斷可行性，不是效能基準。結論：service worker 被終止後，從 `storage.local` 讀回並還原引擎約需 80 ms，Shadow Engine 放在擴充功能內可行。

WASM：引擎預設走純 JS 路徑，`enableWASM()` 為選用。本次全部以純 JS 執行，未啟用 WASM。

### 上游問題與本專案 patch

| ID | 問題（於 uBO `5f4b98cf` 觀察到） | 處理 |
|---|---|---|
| — | `platform/nodejs/index.js` 以 default import 取得引擎單例，但引擎已改為匯出 class，載入即失敗 | 不使用該檔；改用 `engine/snfe-adapter.mjs`（參照 `src/js/storage.js` 的呼叫方式） |
| — | `tools/make-nodejs.sh` 未複製 `publicsuffix.js`，但 `uri-utils.js` 會 import | `tools/assemble-engine.sh` 補上 |
| P-001 | `src/js/publicsuffix.js` 使用 top-level `await import()`，MV3 service worker 不允許，導致 worker 無法啟動 | 以靜態 re-export 的 shim 取代該檔（3 行）；offscreen document 則不需要此 patch |

## 4. Proxy 與標記 header（假設 H2）

- PAC 設定後，只有 `proxied.test` 的請求到達本機 proxy，其餘直連。
- 以 session 規則（`tabIds` 條件）加上的 `x-ubh-tab`，以及依 `resourceTypes` 加上的 `x-ubh-type`，proxy 端都收到了正確的值，包含子框架內的請求。
- 主框架請求沒有標記，原因是測試規則未指定 `resourceTypes`，DNR 預設排除 `main_frame`。這是測試寫法造成的，不是 API 限制；尚未以修正後的規則重測。
- 僅測 HTTP。HTTPS 下 proxy 必須解密才看得到 header，未測。

## 5. 差異測試骨架

- 所有請求經由本機 fixture proxy 回應，沒有流量離開機器。
- Oracle：上游 SNFE 載入 uBO 預設清單（uBlock filters 各部分、EasyList、EasyPrivacy、Peter Lowe）後對每個案例的判定。
- 只有無過濾器組（D）確實收到的請求，才會判定其他組為「blocked」；否則為「unknown」。

| 案例 | Oracle | B（官方 uBOL 2026.1218.1630） | D |
|---|---|---|---|
| NET-001 doubleclick script | block | blocked | allowed |
| NET-002 google-analytics script | block | unknown | unknown |
| NET-003 doubleclick image | block | blocked | allowed |
| NET-004 第一方 script | noop | allowed | allowed |
| NET-005 第一方 image | noop | allowed | allowed |
| NET-006 `/ads/banner_ad.js` | noop | allowed | allowed |
| NET-007 facebook pixel | block | unknown | unknown |
| NET-008 doubleclick iframe | block | blocked | allowed |

B 組：6 一致、0 漏擋、0 誤擋、2 未知。樣本只有 8 個案例，**不代表任何相容度比例**。

NET-002 與 NET-007 連 D 組都沒收到，推測是 HSTS 預載把請求升級為 HTTPS，而 fixture 只支援 HTTP；未進一步確認。這顯示 fixture 需要支援 HTTPS（測試用 CA 僅限隔離 profile）才能涵蓋主流網域。

## 6. 尚未完成

1. 建立 GitHub repo 並首次執行 CI（需要使用者建立空的 repo，見 `PROGRESS.md`）。
2. A 組（Firefox + 官方 uBO）執行器尚未撰寫。
3. 在 CI 從原始碼建置官方 uBOL 並與預建版比對。
4. Windows runner 上重跑引擎與探測測試。
5. HTTPS fixture；cosmetic、scriptlet 案例。
6. 假設 H1 需在有視窗的品牌版 Chrome 重測。
7. 使用者 Windows 主機盤點。
8. 清單授權逐項清冊。

## 7. CI 首次執行（2026-12-21 補充）

Repo：`j7johnny/ubo-hybridwin`（公開）。以下數據讀自 job log 的 `SUMMARY` 行；artifact 已上傳但雲端工作階段的網路設定無法下載 artifact 檔案，因此未逐檔核對。

| Run | commit | 結果 |
|---|---|---|
| [50792967285](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50792967285) | 首次推送 | 三個 job 成功。發現 Windows 編譯出 130,714 條規則，Linux 為 130,715 條 |
| [50793327363](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50793327363) | `e9101a6d` | 三個 job 成功。修正行尾後兩平台皆為 130,715 條 |

修正的問題：Windows runner 的 git 預設把上游檔案轉成 CRLF，使引擎少編譯一條規則。`tools/fetch-upstream.sh` 現在強制 LF。

第二次執行的結果（CI 當時的 Playwright Chromium 為 153.0.8010.12，比雲端容器的 158 舊，也比穩定版 159 舊）：

| 項目 | ubuntu-24.04 | windows-2025 |
|---|---|---|
| ENG-SMOKE-01 | 通過，130,715 條，還原 26 ms | 通過，130,715 條，還原 38 ms |
| DNR 常數、API 存在性 | 與第 2 節相同 | 與第 2 節相同 |
| `webRequest` 觀察、`onRuleMatchedDebug` | 通過 | 通過 |
| `chrome.proxy` + 標記 header | 通過 | 通過 |
| 引擎於 service worker | 通過；還原 24 ms、判定 2.5 µs | 通過；還原 45 ms、判定 10.5 µs |
| 假設 H1（reload 重新索引） | 未知（擴充功能未恢復） | 未知（擴充功能未恢復） |
| DIFF-01 B 組 | 8 一致、0 未知 | 8 一致、0 未知 |

NET-002、NET-007 的結果隨 Chromium 版本而異：153 的基準組有收到這兩個請求（B 組 8 個案例全部可判定），158（雲端容器）與 161（第三次執行）的基準組都沒收到，B 組為 6 一致、2 未知。這與「較新版本把這些網域的 HTTP 請求升級為 HTTPS」的推測相符，但升級機制本身未查證。結論不變：fixture 必須支援 HTTPS。

第三次執行 [50793765661](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50793765661)：Playwright 升至 1.66.1，內附 Chromium 161.0.8219.4（比穩定版 159 新）。三個 job 成功；兩平台引擎皆 130,715 條；探測測試無錯誤。CI 目前沒有對準穩定版的瀏覽器，改用 Chrome for Testing 穩定版是 Phase 0c 的工作。

BUILD-01（從鎖定的原始碼建置官方 uBOL，未修改）：成功，版本 2026.1221.1145，ZIP SHA-256 `99c0bff183eac90a40809d83129344629f1b598e143aa8172f24ed4f47500998`。與官方預建版相比共 196 個檔案不同；在 `rulesets/` 與 `_locales/` 以外只有 `log.txt`、`manifest.json`，以及多出的 `rulesets/debug`。`rulesets/` 與 `_locales/` 內的差異尚未逐檔分析（預期來自建置時抓取的清單較新，未驗證）。此建置會即時下載清單，因此不可重現；離線清單快照是 Phase 0c 的工作。
