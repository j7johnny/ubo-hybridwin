# 目前進度
狀態：交接規劃，未開發、未建置、未執行 Windows 測試。所有數值為候選目標。下一步 Phase 0。尚待確認 Windows/Chrome/Firefox/Node/.NET/Git/工具版本、上游 repo/commit、MV3 部署模式與更新方式、引擎 adapter 可行性、API 觀測限制、授權。
每次工作記錄日期、階段、變更檔案、實際命令及結果、證據路徑、未通過項目、架構決策、下一步。不得把本文件初始內容視為測試結果。

新增限制：使用者已有 AGENTS.md，不交付也不修改。尚未盤點主機隔離工具、CI 權限、Native Messaging 最小註冊及可攜交付方案。環境變更清冊目前無實際開發紀錄；不得解讀為已驗證零污染。

## 2026-12-21 — Phase 0（唯讀研究）：部分完成，等待確認

- 執行位置：Claude Code 雲端 Linux 容器。未連接使用者 Windows 主機。
- 已完成：閱讀全部交接文件；shallow clone `gorhill/uBlock`@`5f4b98cf` 與 `uBlockOrigin/uBOL-home`@`32e3929d` 並讀取原始碼；`git ls-remote` 記錄 uAssets、EasyList HEAD；網路查證 Chrome 現況與 API 限制；撰寫報告與計畫。
- 新增檔案：`docs/PHASE0-REPORT.md`、`upstream.lock.json`、`tools/phase0-inventory.ps1`。
- 實際命令：`git clone --depth 1`（兩個 repo）、`git ls-remote`、`git submodule status`、以 Python 讀取 `manifest.json` / `assets.json` / `ruleset-details.json`。未執行任何建置或測試。
- **未完成 / 未通過**：
  - 本機 Windows 環境盤點：未執行（無法連線）。盤點腳本未在 Windows 上執行過。
  - DNR 可啟用 ruleset 數與全域靜態上限：來源矛盾，Unknown。
  - uBO 引擎是否仍使用 WASM：Unknown。
  - uAssets、EasyList 及其餘清單授權；mitmproxy / Node / .NET 授權：未查證。
  - 自架 CRX 在 Windows 正式版 Chrome 可否安裝：Unknown。
  - MV3 `webRequest` 觀察能力、`chrome.proxy`、CNAME 相關敘述為既有知識推論，本次未重新查證。
- 主要發現：官方 uBOL 2026.1218 已內建 Picker、Zapper、Strict blocking、自訂規則、自訂 DNR 規則、執行期匯入清單（offscreen 編譯 + userScripts）。Phase 1 應改為 patch 疊加而非移植。
- 架構決策候選（均待使用者確認，尚未成為 ADR）：部署路線（unpacked 或商店）；Shadow Engine 置於擴充內並提前；常駐程式先採單一 Node 程序；TLS 解密必然需要核准的憑證信任變更。
- 下一步：使用者確認 `docs/PHASE0-REPORT.md` 第 10 節的五項決定後，進行 Phase 0b 最小建置驗證。確認前不建置、不測試。

## 2026-12-21 — Phase 0b（可行性驗證）：雲端容器部分完成，CI 尚未執行

- 使用者決定：同意 Phase 0 報告第 10 節五項建議；建置全在 CI；階段順序授權重排。
- 執行位置：雲端 Linux 容器，Playwright Chromium 158.0.8127.88 headless。未使用品牌版 Chrome、未使用 Windows。
- 實際命令：`npm run upstream`、`npm run engine`、`npm run test:engine`、`npm run test:probe`、`npm run test:diff`（從乾淨狀態完整重跑一次）。
- 通過：ENG-SMOKE-01；PROBE-01 的 static / observation / proxy / engine；DIFF-01 的 D、B 兩組。
- 未通過 / 未知 / 未執行：
  - PROBE-01 reload（假設 H1）：未知。`runtime.reload()` 後擴充功能在測試環境未恢復。
  - DIFF-01：A 組（Firefox + uBO）與 C 組未執行；NET-002、NET-007 為 unknown（基準組未收到請求）。
  - CI-01：workflow 已撰寫，從未執行。Windows job 與上游 uBOL 建置 job 完全未驗證。
  - BUILD-01：未執行（容器無法連到清單伺服器）。
  - INV-01：使用者 Windows 主機盤點未執行。本工作階段無法連線到使用者電腦（帳號未開放遠端連線）。
  - `tools/phase0-inventory.ps1` 仍未在 Windows 執行過。
- 新增檔案：`engine/snfe-adapter.mjs`、`tools/assemble-engine.sh`、`tools/fetch-upstream.sh`、`tools/clean.mjs`、`tests/engine/`、`tests/probe/`、`tests/diff/`、`.github/workflows/ci.yml`、`package.json`、`package-lock.json`、`.gitignore`、`LICENSE`、`README.md`、`docs/PHASE0B-REPORT.md`、`docs/DECISIONS.md`、`docs/ROADMAP-original.md`。修改：`ROADMAP.md`、`upstream.lock.json`。
- 證據：`reports/engine-smoke.json`、`reports/probe.json`、`reports/diff/{oracle,group-B,group-D,diff}.json`、`reports/diff/diff.csv`。
- 架構決策：見 `docs/DECISIONS.md`（D1–D6）。`ARCHITECTURE.md` 尚未改寫，與 D2、D3、D5 有出入，以 `docs/DECISIONS.md` 為準。
- 上游問題：uBO `5f4b98cf` 的 `platform/nodejs/index.js` 無法載入；`publicsuffix.js` 無法在 service worker 載入（patch P-001）。
- 阻擋項：需要使用者建立一個空的 GitHub repo 並加入本工作階段，才能推送並執行 CI。本工作階段沒有建立 repo 的工具。
- 下一步（Phase 0c）：推送、首次 CI、修正 Windows job、撰寫 A 組執行器、HTTPS fixture、清單授權清冊。

## 2026-12-21 — CI 上線（Phase 0b 收尾）

- 使用者建立 `j7johnny/ubo-hybridwin` 並要求推送與執行 CI。已推送到 `main`。
- CI run 50792967285、50793327363：`verify (ubuntu-24.04)`、`verify (windows-2025)`、`build official uBOL` 皆成功。細節見 `docs/PHASE0B-REPORT.md` 第 7 節。
- 現況更新：CI-01 通過；BUILD-01 通過（不可重現，清單為即時下載）；Windows runner 上的引擎與探測測試通過。
- 仍未完成：A 組（Firefox + uBO）；HTTPS fixture；假設 H1（兩個平台 headless 皆未知）；INV-01 本機盤點；清單授權清冊；`rulesets/` 差異分析；CI 的 Chromium（153）落後穩定版（159），已把 Playwright 升到 1.66.1（run 50793765661，Chromium 161，比穩定版新）；尚未對準穩定版。
- 限制：雲端工作階段無法下載 CI artifact（網路設定不允許該主機），目前靠 job log 的 `SUMMARY` 行讀取結果。
- 決策更新：系統匣圖示列為有常駐程式時的必要驗收項目（`docs/DECISIONS.md` D3）。
- 新增 `docs/LOCAL-SESSION.md`：本機工作階段以 repo 為交接管道。
- 下一步：Phase 0c（見 `ROADMAP.md`）。等待使用者確認後開始。

## 2026-12-21 — Phase 0c：完成，等待審核

- 使用者同意開始 Phase 0c。工作在分支 `claude/phase-0c` 進行，CI 通過後合併到 `main`。
- CI run：50821862491（首次，三個 job 成功）、50822390377（加入 cosmetic 案例與遮蔽比對，三個 job 成功）。
- 通過：ENG-SMOKE-01、PROBE-01（Chrome for Testing 159.0.8154.112）、DIFF-02 network（A、B 各 12/12 與 oracle 一致，A~B 12 相同）、離線重建（無網路 namespace 下成功兩次）。
- 量測到的差異：DIFF-02 cosmetic，A 與 B 有 3 個案例不同（uBO 隱藏通用 cosmetic 元素，uBOL 預設設定不隱藏）。
- 未通過 / 未知 / 未執行：
  - BUILD-02 逐位元可重現：**否**。上游每次建置產生隨機函式名稱；遮蔽後相同。
  - PROBE-01 reload（H1）：仍未知。
  - C 組：未執行。
  - LIC-01：僅完成標頭宣告擷取；13 個未宣告；未逐一確認條款。
  - INV-01：未執行。
  - CI artifact 未逐檔核對（雲端工作階段無法下載）。
- 新增：`tests/diff/make-certs.mjs`、`tests/diff/run-firefox-group.mjs`、`tools/list-licenses.mjs`、`tools/tree-hash.sh`、`docs/PHASE0C-REPORT.md`。修改：fixture、比對、CI workflow、`upstream.lock.json`（加入參考用 uBO XPI 的雜湊）、`package.json`（加入 `@puppeteer/browsers` 3.3.3 以安裝 Chrome for Testing）。
- `reports/` 內提交的是雲端容器（Playwright Chromium 158）的執行結果，不含 Firefox 組；CI 的結果以 `docs/PHASE0C-REPORT.md` 與 job log 為準。
- 待決定：清單快照的長期保存位置；Hybrid 發行建置是否固定上游的隨機名稱。
- 下一步：Phase 1（Hybrid 擴充基礎）。依路線圖規定，等待使用者審核後才開始。

## 2026-12-21 — Phase 1（Hybrid 擴充基礎）：完成，等待審核

- 使用者決定：清單快照以 GitHub Release 保存；固定上游的隨機名稱；開始 Phase 1。
- 分支 `claude/phase-1`；CI run 50829189772（Windows 解壓失敗）、50829771256（Windows 冒煙測試失敗）、50830342812、50831213915、50831892941（最後三次全數成功）。快照 workflow run 50828251778。
- 通過：BUILD-03（離線、可重現，且雲端容器與 runner 的 ZIP 雜湊相同）、BUILD-04（過濾資料與未修改建置相同）、HYB-SMOKE-01（兩平台 14/14）、DIFF-02 C 組（與 B 組 16/16 相同）。
- 途中修正的問題：Windows runner 沒有 `unzip`；npm script 在 Windows 由 `cmd.exe` 執行，不展開 bash 變數語法；先前提交進 repo 的 `reports/` 在步驟失敗時被摘要步驟誤讀為當次結果（已停止追蹤 `reports/`，僅保留 `reports/local/`）；About 聲明的排版；ZIP 內的檔案權限使跨環境雜湊不同（已正規化）。
- 未通過 / 未知 / 未執行：品牌版 Chrome 載入；`chrome.userScripts` 路徑；C 與 A 的 3 個 cosmetic 差異（繼承自 uBOL，未處理）；H1；INV-01；清單散布條款。
- 已發布：GitHub prerelease `lists-20261221-1459`（清單快照，建置輸入資料，非可安裝產物）。Hybrid 擴充本身**尚未**發布為 Release。
- 新增：`patches/P-002-*.patch`、`hybrid/branding.json`、`hybrid/img/`、`tools/build-hybrid.sh`、`tools/transform-hybrid.mjs`、`tools/fetch-lists.sh`、`tools/make-icons.py`、`tests/hybrid/smoke.mjs`、`lists.lock.json`、`.github/workflows/list-snapshot.yml`、`docs/PHASE1-REPORT.md`。
- 注意：較早的階段報告提到的 `reports/*.json` 已不在 repo 內，可在 git 歷史（commit `918b953` 及之前）找到。
- 下一步：Phase 2（擴充內 Shadow Engine + Logger）。開始前須先處理隱私說明。等待使用者審核。

## 2026-12-22 — Phase 2（擴充內 Shadow Engine + 診斷記錄）：完成，等待審核

- 使用者同意開始 Phase 2。分支 `claude/phase-2`；CI run 50947507586（三個 job 成功）。
- 產物：Hybrid 0.2.0，ZIP SHA-256 `d7d9488c…31107d`（雲端容器與 CI 相同）。
- 通過：HYB-SHADOW-01（兩平台 20/20）、HYB-SMOKE-01（14/14）、BUILD-03／04、DIFF-02 的 C 組（與 B 組 18/18 相同）。
- 量測到的差異：NET-013（實體網域條件）——Firefox uBO 阻擋，uBOL 與 Hybrid 未阻擋，Hybrid 內的 Shadow Engine 標為 `dnr-missed`。Cosmetic 3 個差異維持不變。
- 未通過 / 未知 / 未執行：真實網站上的差異統計；記憶體占用；診斷關閉時引擎模組的載入成本；巢狀框架；品牌版 Chrome；H1；INV-01；清單散布條款。
- 途中修正：重導到替代腳本的請求被誤記為放行；oracle 未展開 `!#include`。
- 新增：`extension/hybrid/`（`diag-sw.js`、`diag.html`、`diag.js`、`diag.css`、`privacy.html`）、`tools/build-shadow-data.mjs`、`tools/coverage-static.mjs`、`tests/hybrid/shadow.mjs`、`docs/PHASE2-REPORT.md`、`docs/PRIVACY.md`。修改：差異測試支援多頁面、新增 NET-013／014；`tools/build-hybrid.sh`、`tools/transform-hybrid.mjs`、CI workflow。
- 下一步：Phase 3（依量測到的缺口補功能）。已知的兩個具體缺口：通用 cosmetic 規則（預設模式不套用）、實體網域條件。等待使用者審核。

## 2026-12-22 — Phase 3（補缺口，第一部分）：完成，等待審核

- 使用者同意開始 Phase 3。分支 `claude/phase-3`；CI run 50953404798（三個 job 成功）。
- 產物：Hybrid 0.3.0，ZIP SHA-256 `d76d87eb…beccd71`（雲端容器與 CI 相同）。
- 完成：預設模式改為 Complete（補上通用 cosmetic）；實體網域規則（建置期由上游轉換器產生範本，執行期依造訪網站安裝動態規則）。
- 通過：DIFF-02——C 與 A 在 network 15/15、cosmetic 4/4 相同；HYB-ENTITY-01（14/14）、HYB-SHADOW-01（21/21）、HYB-SMOKE-01（16/16）、BUILD-03／04。
- 部分 / 未通過：首次造訪覆蓋率不保證（0 ms 延遲時 0/3；100 ms 且背景程序執行中 3/3；背景程序停止時 Linux 3/3、Windows 0/3；合併後在 `main` 上的 run 50954372735 重測，兩平台皆 0/3）。
- 未處理：否定實體條件 196 條；redirect／regex 類實體規則 20 條；`to=name.*`；與信任網站的交互作用；Complete 模式的效能影響。
- 路線圖 Phase 3 尚未進行：動態防火牆／My Rules、Dashboard 補齊、清單更新流程；scriptlet／redirect／removeparam／CSP 測試案例。
- 途中修正：`webNavigation` 的 `hostContains` 行為與文件不符；session 規則更新過慢（改用動態規則）；上游 `make-nodejs.sh` 另外漏了 `trusted-tokens.js` 與 `resources/`（僅建置期需要）。
- 新增：`extension/hybrid/entity-sw.js`、`tools/build-entity-rules.mjs`、`tests/hybrid/entity.mjs`、`docs/PHASE3-REPORT.md`；案例 NET-015。
- 仍未執行：品牌版 Chrome、真實網站、H1、INV-01、清單散布條款。
- 下一步：由使用者決定——繼續 Phase 3 剩餘項目，或先進行 Phase 4（實機試用以取得真實網站資料）。

## 2026-12-22 — Phase 4 準備：試用步驟與可分享摘要

- 使用者決定先做 Phase 4 實機試用。
- 新增「匯出可分享的摘要」（Hybrid 0.3.1）：只含統計、造成差異的規則／DNR 規則與請求主機名稱，不含造訪的頁面。測試 HYB-SHADOW-01 增為 23 項（含「摘要不含頁面位址」）。
- 新增 `docs/PHASE4-TRIAL.md`（Windows 手動步驟）；更新 `docs/LOCAL-SESSION.md`。
- 文件中的 `Get-FileHash` 與 `Expand-Archive` 指令已在 CI 的 Windows runner（Windows PowerShell）執行通過（run 50956987296）。啟動品牌版 Chrome、手動載入擴充功能的步驟**未執行過**；Chrome 以獨立 `--user-data-dir` 啟動時對主機的其他寫入未驗證。
- 狀態：TRIAL-01 等待使用者執行並回報。品牌版 Chrome 上的一切仍屬未測試。

## 2026-12-23 — Phase 3 後續、Phase 4 自動化驗證、Phase 5 原型：完成，等待審核

- 使用者指示：在其可用額度重置前盡量推進，以減少日後測試與開發時間；專案內容可公開。
- 分支 `claude/overnight-1`。CI run：51295047651（品牌版 Chrome 首次通過）、51296124766（真實網站巡覽，修正前）、51299712141（原始清單快照）、51301072733（修正後巡覽）、51305997002（失敗：CI 的資料一致性檢查未涵蓋 `$~doc` 修正，已更新檢查）、51362760061（全部通過，含三組比較）。
- 產物：Hybrid 0.4.0（`full` 與 `release` 兩個設定檔）。
- 完成：
  - 測試可在 runner 上安裝的品牌版 Google Chrome 執行（DevTools 協定載入）。Windows Google Chrome 159.0.8154.59 上全部套件通過。
  - 真實網站巡覽（56 個首頁）與三組比較。修正 Shadow Engine 後漏擋 0、多擋 0、未知 0。
  - 修正 Shadow Engine 的資料來源錯誤；清單快照改存原始清單，建置以 fetch shim 離線重播（快照 `lists-20261223-0938`）。
  - 動態過濾（My rules）：編譯器、設定頁、測試（5,088 樣本 0 差異）。
  - `$~doc` 誤擋修正。
  - 差異測試增為 34 個案例、5 個類別。C 與 A：32 相同、2 不同、0 未知。
  - H1 成立。
  - Native Messaging 往返與系統匣圖示原型（僅 CI）。
  - 清單授權查證；`release` 設定檔；`release.yml`（未執行）。
  - `ARCHITECTURE.md` 改寫；`parity/status.json`／`.csv`；`docs/PROPOSAL-NATIVE-MESSAGING.md`。
- 更正先前的說法：
  - Phase 2／3 報告把假設 H1 列為「未知」，實為測試設定檔未開啟開發人員模式所致；現已驗證成立。
  - Phase 2 的 Shadow Engine 在真實網站上會產生假的 `dnr-missed`；fixture 上的結果不受影響。
  - Phase 0c 的清單快照（處理後的文字）已由原始清單快照取代。
- 未通過 / 未知 / 未執行：
  - 使用者實機試用仍未進行。
  - EVAL-003：Firefox 上的 uBO 未套用一條 CSP 規則，Hybrid 與 uBOL 有套用；原因未查明。
  - EVAL-004：HTML filtering，平台限制。
  - 信任網站上的動態規則偶爾（約 1/40）仍擋下一個早期請求；Chrome 的行為。
  - 約 11 個網站對 CI 回應 401／403，未取得有效資料。
  - 系統匣圖示未在真實桌面上目視確認；原型未與擴充功能整合。
  - `pgl`、`bgr-0`、`pol-3` 的授權未能在作者網站確認。
  - 記憶體占用與 Complete 模式成本未量測。
  - 途中一項測試曾不穩定（信任網站與實體規則），已改為撤除信任網站上的實體規則並重測 6 次穩定。
- 下一步由使用者決定，見對話中的建議。

## 2026-12-24 — YouTube 研究與成品 0.5.0：完成，等待使用者實測

- 使用者指示：以 release 設定檔發布 prerelease；核准 Native Messaging 提案；做成成品供平常的 Chrome 設定檔長期使用；提供與官方 uBO Lite／Firefox uBO 的人工對照方式；製作成品前先研究 YouTube；移除要盡可能乾淨。
- 執行位置：GitHub Actions 與雲端容器。使用者主機未連線、未寫入。
- CI run：51494251003（清單快照）、51495298386 與 51501205805（YouTube 第一、二輪）、51499560601／51500404962／51501504223（Windows 套件，依序修正 CI 步驟的結束碼、測試程式的複製函式）、51502800545（全部通過）。發布 run 見 `docs/PRODUCT-REPORT.md` 第 6 節。
- 完成：
  - 上游版本基準推進至 gorhill/uBlock `1b6e0e07`、uBOL-home `1fa52935`（2026.1223.54）、uAssets `c447bfcc`，參考組 uBO 1.78.2；清單快照 `lists-20261224-0246`。全部測試通過。
  - YouTube 研究（`docs/YOUTUBE-REPORT.md`）：五組（Chrome 無擴充、官方 uBO Lite、Hybrid、Firefox 無擴充、Firefox uBO）× 兩個 runner。
  - 成品套件（`docs/PRODUCT.md`、`docs/PRODUCT-REPORT.md`）：C# 常駐程式、安裝／解除安裝／殘留檢查腳本、擴充功能端整合（常駐程式、更新、回復、對照、問題記錄）、使用說明。
  - Windows 端到端測試 PRODUCT-01：25/25。移除殘留測試 PRODUCT-02：5/5。
  - Shadow Engine 修正：請求方法。
- 更正先前的說法：
  - D4「常駐程式先用 Node」改為 C#（D23）。
  - `docs/PROPOSAL-NATIVE-MESSAGING.md` 寫「系統匣圖示另有提案」：系統匣圖示不涉及我們自己的系統變更，已併入成品；但 Windows 11 會自行為圖示寫入一筆 HKCU 記錄，已在套件說明與解除安裝流程中揭露並處理。
  - 第一輪 YouTube 測試中 Hybrid 在 Linux 出現 108 個「多擋」，是 Shadow Engine 未取得請求方法所致，並非實際多擋。
- 未通過 / 未知 / 未執行：
  - 使用者主機上的安裝與長期使用：未執行。
  - YouTube：16 部影片中 15 部對所有組別（含無擴充功能）都被 YouTube 以「請登入確認不是機器人」拒絕；有效樣本只有 1 部影片、未登入、前 40 秒。
  - 第一輪 Windows 上官方 uBO Lite 一度無法播放，第二輪未重現，原因不明。
  - Firefox 對照未實際啟動（只驗證參數與路徑偵測）；系統匣圖示未目視確認。
  - 內嵌播放器在 headless 下未開始播放，無資料。
  - 定期自動建置與發布未啟用。
  - 記憶體占用未量測。
  - 已發布 prerelease `hybrid-0.5.0`（run 51508520300，所有 job 通過後由 `release` job 發布）；發布後以真正的 Release 驗證更新流程（PRODUCT-03，7/7）。

## 2026-12-24（續）— 0.5.1：彈出視窗改用 uBlock Origin 原版面板

- 使用者回報：0.5.0 已在其主機安裝，系統匣圖示有出現（這是第一筆來自使用者主機的結果）。使用者要求介面多借鏡原版，並詢問過濾模式拉條的意義是否改變（未改變，只有預設值由「最佳」改為「完整」）。
- 完成：彈出視窗改為上游 `popup-fenix` 原檔＋本專案的背景端（D28）；動態過濾分為暫時與永久兩組；設定頁可切換面板；隱私說明更新。
- 測試：HYB-POPUP-01（24 項：面板載入、統計、網域清單、在矩陣上點擊建立規則且確實被瀏覽器執行、鎖頭儲存、橡皮擦還原、電源按鈕、模式選單、面板切換）。CI 結果見對話與 run 記錄。
- 未完成：每個網站的開關（5 個）未實作並已隱藏；Dashboard 仍是 uBO Lite 的版面；面板在真實的彈出視窗（非分頁）中的版面未以自動化驗證，需使用者目視。
- 已發布 prerelease `hybrid-0.5.1`（run 51628747593，所有 job 通過）。HYB-POPUP-01 在四個瀏覽器設定皆 24/24；PRODUCT-01 25/25；發布後 PRODUCT-03 7/7（由真正的 Release 下載並套用，2.7 秒，雜湊 `3a598f40…cd6572`）。使用者授權測試期間的後續版本可直接發布（D29）。

## 2026-12-24／25 — 0.5.2：每個網站的開關與 Dashboard 改用原版頁面

- 使用者指示：先做每個網站的開關與 Dashboard，之後再測試。
- 完成（設計與狀態表見 `docs/UI-PORT.md`，決定 D30–D32）：
  - 五個開關（彈出視窗、大型媒體、外觀過濾、遠端字型、JavaScript）＋ CSP 報告；由上游 `HnSwitches` 保存，與防火牆規則同為「我的規則」。
  - 原版 Dashboard：設定、過濾規則清單（含匯入外部清單）、自訂靜態過濾規則、自訂動態過濾規則、白名單、關於，另加 Hybrid 分頁。
  - 備份／還原／重設；可還原原版 uBlock Origin 的備份。
  - 本專案的規則一律在規則內排除信任的網站（修正一個實測約 1/8 的競速）。
- 測試（CI run 51648226141，四個瀏覽器設定皆同）：HYB-SWITCH-01 29/29、HYB-DASH-01 35/35、HYB-POPUP-01 23/23；其餘套件與 Windows 套件測試通過。
- 開發中發現：
  - 上游 uBO Lite（本專案釘選的版本）已內建「在擴充功能內編譯使用者規則與匯入清單」：網路規則轉成 DNR，外觀規則與 scriptlet 透過 `userScripts` API。先前我對使用者說「純擴充功能自行更新清單要把整套建置程式搬進瀏覽器，工作量最大」，這個判斷**有誤**：上游已經做好了，本版的「匯入清單」與「自訂靜態過濾規則」就是接上它。限制：需要使用者在 Chrome 開啟「允許使用者指令碼」；匯入的清單不被視為可信來源（trusted scriptlet 會被丟棄）。
  - 測試伺服器關閉時可能卡住（CONNECT 通道的 socket 未被追蹤），曾造成一次 CI 失敗；已修正。
- 未完成：大型媒體的「點擊後載入」；popunder；已隱藏元素數；記錄器；設定頁中沒有對應功能的項目（已隱藏）；真實彈出視窗與 Dashboard 的版面需使用者目視。

## 2026-12-25 — 0.5.3：即時清單；獨立審查後的修正

- 即時清單（D33，`docs/LIVE-LISTS.md`）：以上游內建的匯入清單機制追蹤官方 quick fixes；官方來源視為可信。HYB-LIVE-01 14/14。
- 對今天新增的程式碼做了一次獨立審查（另一個代理，只讀），回報 11 組問題，全部查證後處理：
  - 「自訂動態過濾規則」分頁按儲存／提交後頁面會出錯（`modifyRuleset` 沒有回傳規則）。**已修正**。這是使用者一按就會遇到的錯誤，自動化測試先前是直接呼叫背景端，沒有經過頁面，所以沒抓到。
  - 含非 ASCII 字元的網域（IDN）的動態規則不會生效，且可能讓之後的規則更新全部失敗。**已修正**。
  - 「過濾規則清單」每次按「套用變更」都可能把預設過濾模式改成「最佳」。**已修正**。
  - 擴充功能重新載入或更新後，暫時規則仍留在瀏覽器裡，但面板顯示的是永久規則；信任清單變更在背景程式重啟後可能沒有反映到規則。**已修正**（工作階段標記不存在時重新套用永久規則）。
  - 自訂過濾規則有兩份副本，還原／重設／備份只動到其中一份。**已修正**（統一經過同一組函式；備份納入元素選擇器建立的規則；重設涵蓋清單選擇、匯入清單、各網站模式）。
  - 「不允許彈出視窗」開啟後不重新整理就點連結，連結會被當成彈出視窗關掉；擴充功能自己的頁面開新分頁也可能被關。**已修正**。
  - 信任網站後，自訂規則與匯入清單的 scriptlet 仍繼續執行；單一標籤的主機名稱（內部網站）會被白名單分頁丟掉。**已修正**。
  - 開關的階層覆寫在 content script 上展開不完整（例如停用→啟用→再停用三層）。**已修正**（每個區域各自註冊）。`<noscript>` 輔助改為只在頂層頁面執行。
  - 其餘：IPv6 主機名稱不產生無效的比對樣式、掛鉤加上錯誤保護、大小寫不符的開關名稱不強制執行、設定鍵檢查、電源按鈕改為在背景一次完成、備份檔內的模式資料先驗證、建置時的模組參照可跨行。
  - 審查提出但查證後不需處理：舊版 Chrome 不認得 `topDomains` 時規則會不會套用到所有網站——實測 Chrome 會拒絕含未知條件鍵的規則，不會靜默忽略。
  - 列為已知限制：「停用外觀過濾」開關不影響由使用者指令碼送出的外觀規則（自訂規則、匯入清單）。
- 新增測試：HYB-UNIT-01（12 項，規則編譯器的單元測試）；HYB-SWITCH-01 增為 30 項、HYB-DASH-01 增為 40 項。
- 另：實際彈出視窗（非分頁）的版面，已能透過 DevTools 協定在 headless Chrome 取得截圖與尺寸。量到內容高度 551、視窗 510，無法確定是 headless 不會自動調整大小還是真的會被截掉；已把新增的控制項改為一開始就在版面內，並允許捲動。**仍需使用者在真實 Chrome 目視確認。**

### 常駐程式與安裝腳本的獨立審查（2026-12-25）

第二次獨立審查（另一個代理，只讀），範圍：`Companion.cs`、`product/scripts/*.ps1`、`companion-sw.js`、`build-product.mjs`。結論：沒有找到讓網頁、其他擴充功能或網路上的攻擊者寫入套件資料夾以外、啟動任意程式或執行程式碼的途徑。找到的問題在更新的強健性與安裝／解除安裝的記帳，已處理如下（**C# 與 PowerShell 的修改只能在 Windows 上驗證，以 CI 結果為準**）：

- 更新中途失敗會留下新舊混合的擴充功能，重試還會用混合狀態覆寫唯一的備份。→ 失敗時自動還原；同版本備份不覆寫；留下 `update-in-progress` 標記，下次重新套用；刪除舊檔改為盡力而為。新增 Windows 測試：用另一個程序鎖住一個檔案，更新必須失敗並留下標記，下一次必須完成，回復後必須是原版本。
- 磁碟上已更新但回覆沒送達時，擴充功能不會重新載入。→ 磁碟版本與執行中版本不同就重新載入；清理暫存資料夾失敗不再讓整個更新被回報為失敗；下載加上 4 分鐘總時限。
- `uninstall.cmd` 會刪掉屬於另一份（另一個資料夾）的註冊。→ 只刪除指向本資料夾、或指向已不存在檔案的註冊；指向另一份時保留。
- 安裝兩次後，解除安裝會留下空的上層機碼，且殘留檢查仍回報乾淨。→ 安裝記錄保留「哪幾層機碼是本程式建立的」（含更上層的 `Google`、`Google\Chrome`），解除安裝由內而外刪除仍為空的那幾層；殘留檢查改看機碼是否存在。
- 常駐程式自我測試失敗時登錄檔已經寫入。→ 先自我測試再寫入。
- 擴充功能更新過之後重新執行 `install.cmd` 會因 SHA256SUMS 不符而失敗。→ 版本不同時略過 `extension\` 並說明。
- 更新來源只讀最新 20 筆 release，且清單快照也是 release；快照變多後會找不到更新。→ 讀 100 筆、取版本最高者。
- 對照用瀏覽器會繼承常駐程式與 Chrome 之間的管道。→ 改由 shell 啟動。
- 其他：位址檢查改以 URI 解析（不再是字串開頭比對）；自我測試的路徑穿越檢查原本是空的，已改為真的檢查；系統匣圖示控制代碼外洩；`data\` 內若有連結，刪除時不再進入連結指向的位置；解除安裝先刪機碼再結束程序；安裝記錄損壞時不再中斷；README 的對外連線說明補上即時清單。
- 審查者不確定、需在 Windows 上確認的一項（資料夾名稱含 `[`、`]` 時腳本能否執行）：在 CI 加了一個只回報不判定的探測。

## 2026-12-25 — 0.5.4：記錄器（Logger）改用原版頁面

- 原版 uBlock Origin 的記錄器頁面（`logger-ui.html`，原封不動）接到本專案的背景端（D34，`docs/UI-PORT.md`「記錄器」）。列出分頁的每個網路請求，以及擋下它的過濾規則、動態規則或開關；可查詢規則出自哪份清單、建立靜態過濾規則、在記錄器內開啟該分頁的彈出面板。
- 規則文字的來源：瀏覽器不回報是哪條過濾規則，因此由 Shadow Engine 對同一個請求重新判定，只在與實際結果一致時顯示，否則顯示瀏覽器的規則編號。這是推定，不是瀏覽器的回報。
- 只有記錄器開著時才觀察請求；關閉後約 30 秒內停止並釋放引擎的記憶體。與「診斷」的預設關閉互不影響。
- 沒有的部分：外觀過濾與 scriptlet 的記錄、DOM 檢視器、暫時停用某條規則。
- 入口：彈出面板的記錄器按鈕、Hybrid 分頁的「開啟記錄器」。
- 測試：HYB-LOG-01 16 項。CI run 51669141111 全部通過（Windows Google Chrome 159.0.8154.59、Linux Google Chrome 158、Chrome for Testing 159）。
- 0.5.3 的發布：第一次發布執行（51663402850）因 HYB-SWITCH-01 的一個點擊等待逾時而失敗（測試本身的問題：`page.click()` 會等待點擊引發的新分頁，而該分頁正是被擴充功能關掉的那個）；改為在元素位置直接按下後，第二次（51665657782）通過並發布，發布後以真實更新來源測試通過。
- HYB-POPUP-01 的「關閉過濾後不擋任何請求」在雲端容器出現過一次失敗（之後連續三次通過）：這是 D31 記錄過的、uBO Lite 自己的信任規則對頁面最早請求的競態。測試改為造訪三次、至少兩次通過，並回報實際次數（目前各環境皆 3/3）。
- CI 未涵蓋：安裝腳本「建立並在解除安裝時移除空的上層機碼」這條路徑。GitHub 的 Windows runner 上該機碼已存在且內含 `com.microsoft.browsercore`，系統拒絕刪除（Access is denied），無法在 runner 上製造「原本不存在」的狀態。這條路徑只經過程式碼審查。

## 2026-12-25 — 0.5.5：網址規則、快速鍵與右鍵選單、瀏覽器隱私設定；第三次獨立審查

- 0.5.4 已發布（run 51673264206 全部通過；發布後以真實更新來源測試：`product.updateReal` 7/7，解除安裝後乾淨）。
- 新增（細節與差異見 `docs/UI-PORT.md`「0.5.5 補上的部分」，決策 D35–D37）：
  - **網址規則**（dynamic URL filtering）：block 與 allow 生效，判定順序與原版一致；noop 無法以瀏覽器規則表達，保留文字並回報。記錄器的「網址規則」對話框開放。
  - **鍵盤快速鍵**：開啟記錄器、開啟 Dashboard、放寬封鎖模式、切換外觀過濾、切換 JavaScript（皆無預設按鍵）。
  - **右鍵選單**：「封鎖元素…」「暫時允許大型媒體元素」。後者取代先前放棄的「點擊後載入」。
  - **瀏覽器隱私設定**：「停用預先擷取」「停用超連結稽核」，預設關閉。
  - 「停用外觀過濾」開關現在也涵蓋自訂過濾規則與匯入／即時清單的外觀規則（0.5.3 列的已知限制，解除）。
- 新增權限 `privacy`、`contextMenus`。實測（Chromium 158）未封裝的擴充功能重新載入後直接取得，不會被停用。**使用者的 Google Chrome 上未驗證**：若更新後擴充功能被停用，到 `chrome://extensions` 重新啟用即可，並請回報。
- 第三次獨立審查（另一個代理，只讀）：回報 11 項，逐一查證後全部修正並加上測試；清單見 `docs/UI-PORT.md`。其中使用者最可能遇到的三項：選用 uBO Lite 面板時選單項目不出現、第二個記錄器分頁空白、還原原版備份會默默開啟兩項瀏覽器設定。
- 測試（Chromium 158，本機）：HYB-UNIT-01 20、HYB-SWITCH-01 33、HYB-CMD-01 24、HYB-URL-01 26、HYB-LOG-01 18、HYB-DASH-01 46、HYB-POPUP-01 23、HYB-LIVE-01 14、HYB-DYN-01 12、HYB-DYN-02 14、Shadow 23、Entity 14、Smoke 16，全數通過。CI 結果見下方（執行後補上）。
- 未做／未驗證：noop 網址規則；右鍵選單的「訂閱過濾清單」「檢視原始碼」；「封鎖元素…」不以點擊的元素為起點；記錄器沒有外觀過濾與 scriptlet；預先算繪頁面接手分頁時結束暫時允許的路徑只經程式碼審查（沒有自動化測試）；使用者主機上的一切。

### 記憶體量測（HYB-MEM-01，2026-12-25）；更正 0.5.4 的一項說法

第一次有實測數字。方法（`tests/hybrid/memory.mjs`）：同一組本機測試頁（3 個網站各造訪 4 次），之後立刻量測擴充功能行程；service worker 的 JavaScript heap 與緩衝區以 DevTools 協定的 `Runtime.getHeapUsage`（先強制回收）取得，行程的私有記憶體取自 Linux 的 `/proc/<pid>/smaps_rollup`。環境：雲端容器、Chromium 158、headless。同一建置量了 3 次，各數值差距在 3 MB 內。

| 情況 | JS heap | 緩衝區 | 行程私有記憶體 |
|---|---|---|---|
| 官方 uBO Lite | 1.0 MB | 0.2 MB | 約 37 MB |
| Hybrid（預設，原版面板） | 3.3 MB | 1.4 MB | 約 50 MB |
| Hybrid，記錄器開啟（含記錄器頁面與過濾引擎） | 4.6 MB | 7.1 MB | 約 120 MB |
| Hybrid，記錄器關閉約 50 秒後 | 3.8 MB | 3.6 MB | 約 60 MB |

- **更正**：0.5.4 的說明寫「記錄器關閉後釋放引擎的記憶體」。量測顯示當時並沒有：關閉後緩衝區仍是 7.1 MB、私有記憶體約 67 MB。原因是上游的引擎模組以模組層級的變數留住最後使用的引擎，本專案只清掉了自己的參照。0.5.5 改為同時放一個空引擎進去，量得上表最後一列（緩衝區 3.6 MB、約 60 MB）；比開啟記錄器之前仍多約 10 MB，沒有完全回到原點。
- CI（run 51682572544）：Linux runner 上的 Google Chrome 158，行程私有記憶體依序為約 35／60／116／55 MB（heap 與緩衝區與上表相同）；Windows runner 上的 Google Chrome 159 只有 heap 與緩衝區：1.0／3.4／4.6／3.9 MB 與 0.2／1.4／7.1／3.6 MB，與 Linux 一致。Hybrid 平時的行程私有記憶體在兩個環境分別是約 50 與 60 MB，即比官方 uBO Lite 多約 13–25 MB。
- 限制：這是 Linux 上的 Chromium、測試頁、短時間；不代表 Windows 上的 Chrome 與實際瀏覽。官方 uBO Lite 的背景程式平常會被瀏覽器收掉，本專案在常駐程式連線期間則一直存活，長時間下的差距會比這張表大。CI 會在兩個 Google Chrome 工作各跑一次（Windows 上只有 heap 與緩衝區，沒有行程數字），結果不作為通過條件。
- 另補：外觀過濾開關上的「已隱藏元素數」（做法與限制見 `docs/UI-PORT.md`；HYB-POPUP-01 增為 24 項，有畫面時 25 項）；「過濾規則清單」分頁每份清單的檢視連結原本指向不存在的頁面，現在開啟清單說明頁（匯入的清單則顯示其位址）。
- 記錄器補上外觀規則：列出頁面上實際符合的外觀規則並可查出自哪份清單（限制見 `docs/UI-PORT.md`）。HYB-LOG-01 增為 21 項。
- 第四次獨立審查（針對第三次審查後的修正與之後新增的程式）：8 項功能性缺陷，沒有安全問題；全部修正，清單見 `docs/UI-PORT.md`。其中一項是我寫的修正本身不夠（「暫時允許」改為在瀏覽開始時結束後，下載連結也會結束它）；現在的做法是瀏覽開始時先拿掉規則，瀏覽沒有換頁就放回去。
- 0.5.5 本機最終結果（Chromium 158）：HYB-UNIT-01 20、HYB-SWITCH-01 33、HYB-CMD-01 25、HYB-URL-01 26、HYB-LOG-01 21、HYB-DASH-01 46、HYB-POPUP-01 26、HYB-LIVE-01 14、HYB-DYN-01 12、HYB-DYN-02 14、Shadow 23、Entity 14、Smoke 16。
- 0.5.5 的 CI（run 51685955870，最終提交，全部工作通過）：Windows runner 的 Google Chrome 159.0.8154.59 與 Linux runner 的 Google Chrome 158 結果相同——HYB-CMD-01 25/25、HYB-DASH-01 46/46、HYB-LOG-01 21/21、HYB-POPUP-01 26/26（Linux 有畫面 27/27）、HYB-SWITCH-01 33/33、HYB-URL-01 26/26、HYB-LIVE-01 14/14、HYB-DYN-01 12/12、HYB-DYN-02 14/14、Entity 14/14、Shadow 23/23、Smoke 16/16。Windows 套件工作：安裝、使用、更新、解除安裝後乾淨（`clean=True`）。

## 2026-12-25 — 0.5.6：右鍵選單「訂閱過濾清單…」

- 0.5.5 已發布（run 51688957872 全部通過；發布後以真實更新來源測試 `product.updateReal` 7/7，解除安裝後乾淨）。
- 新增：在提供過濾清單的連結上按右鍵 →「訂閱過濾清單…」（與原版相同的連結格式）。開啟擴充功能自己的一頁顯示名稱與位址並詢問，按下「訂閱」才連線；之後走 uBO Lite 的匯入機制（D39）。HYB-CMD-01 增為 28 項（含：按下之前沒有任何請求送到清單位址；訂閱後清單內的規則生效；`javascript:` 之類的位址不被接受）。
- 評估後沒有做的：
  - 右鍵「封鎖元素…」以點擊的元素為起點——需要在所有頁面常駐一段記錄滑鼠位置的腳本，並改動 uBO Lite 的元素選擇器頁面；收益小，不做。
  - 雲端儲存——依賴 `chrome.storage.sync`；未封裝安裝的擴充功能是否會同步，在這個環境無法驗證，不做無法驗證的功能。
  - 記錄器的 scriptlet 記錄——uBO Lite 的 scriptlet 在頁面的主世界執行，不回報；要另外推算，暫不做。
- 0.5.6 的 CI（run 51692413089，程式與 0.5.6 最終版相同，之後只有文件提交；全部工作通過）：Windows runner 的 Google Chrome 159 與 Linux runner 的 Google Chrome 158 上 HYB-CMD-01 皆 28/28，其餘各項數字與 0.5.5 相同；Windows 套件工作通過。
- 0.5.6 已發布為 prerelease `hybrid-0.5.6`（run 51695739102，全部工作通過）；發布後以真實更新來源測試通過，解除安裝後乾淨。


## 2026-12-25 — 0.5.7：自我檢查、每日上游監看、popunder、先前未測試的項目

使用者表示暫時沒有時間做實機測試，同意先做三件事：(1) 自我檢查，(2) 把功能追蹤表裡「未測試」的項目測完，(3a) 每日上游監看（只測試、不發布）。「每日自動發布」(3b) 沒有同意，未做。

### 自我檢查（D41）

- Hybrid 分頁新增「自我檢查」：18 項，約一兩秒。內容：安裝方式、權限、網站存取、使用者指令碼、無痕、過濾模式、內建清單、各類動態規則的數量、content script、我的規則（只算行數）、右鍵選單、快速鍵、瀏覽器設定、儲存區、常駐程式；以及三項實際判定——以瀏覽器的 `testMatchOutcome` 詢問 32 個虛構請求並與引擎比較、防火牆規則的來回測試、開關的來回測試（只用工作階段規則與 `.invalid` 名稱，結束時還原）。
- 失敗的列附上處理方式；報告可匯出，不含規則文字、網站或資料夾路徑。
- HYB-SELF-01（14 項）：健康的安裝全部通過；過程中沒有任何網路請求；規則前後相同；使用者自己的規則不被動到、若已會擋下探測請求則該項標為略過；預設模式為「不過濾」、右鍵選單不見這兩種情況會被指出來；借用的引擎與其快照用完即丟；同時只執行一次。
- 限制：`testMatchOutcome` 只對未封裝安裝可用（本專案的安裝方式）；看不到真實網站上的結果。

### 每日上游監看（D42）

- `upstream-watch.yml`：每天 19:23 UTC，以當下的上游與清單建置並執行全部測試（含 Firefox 參照組）。不提交、不發布。失敗時開一則 issue，恢復後自動關閉。合併到 main 之後排程才會生效。
- 第一次試跑（run 51742817718）失敗：原因是把 `tests/probe` 也列了進去，它需要能用 `--load-extension` 的瀏覽器，runner 上的 Google Chrome 不行——是監看流程本身的錯，不是上游造成的。移除後第二次（run 51747160517）通過：uBlock `c368c595`、uAssets `935141ae`（都比 repository 釘選的新），57 份清單，全部測試通過。
- 順帶的收穫：這個流程每次都會跑 Firefox 參照組，因此下面 popunder 的參照結果就是從它得到的。

### 彈出視窗與 popunder（D43、D44）

- 差異測試新增 6 個案例（POP-001–003、PU-001–003），在真實的瀏覽器裡按按鈕開視窗。Firefox 的執行程式是在沒有 Firefox 的環境下寫的，第一次在 CI 執行即可用。
- 結果（Firefox 161 + uBO 1.78.2／Chromium 158 + uBO Lite／Hybrid）：
  - 清單指名的彈出視窗（POP-001、002）：三者都關閉。對照組（POP-003）三者都不關。
  - `$popunder` 規則（PU-002）：uBO 關閉舊分頁，**uBO Lite 不處理**，Hybrid 0.5.7 關閉。
  - 只有 popup 規則碰到主機名稱（PU-001）：uBO **不關閉**。
- **更正一項自己的實作**：一開始依上游程式碼實作了兩個條件，PU-001 量到 Hybrid 會關閉而參照不會。回頭讀上游，`mapPopunderResult()` 以 `fctxt.filter !== 'static'` 比較物件與字串，該條件永遠不成立。已移除多出來的條件，重跑後六個案例都與參照一致。
- 規則表（建置時從清單取出，28 條；1 條無法表示）與上游引擎逐案比對：HYB-UNIT-01 新增 14,100 個組合，0 個不一致。
- 被關閉的彈出視窗現在計入面板上的數字並寫入記錄器（規則文字來自引擎）；「不允許彈出視窗」開關關閉的分頁也寫入記錄器；兩者同時適用時只計一次。
- HYB-POP-01（16 項）：含不該關的情況——沒有規則、只有 popup 規則、第一方網址、沒有開新分頁、超過 10 秒、網站設為不過濾、uBO Lite 的彈出視窗設定關閉。
- 讀上游時另外注意到 uBO Lite 的 `prevent-popup.js` 中 `if ( entry.xto && hostnameSearch(entry.xto) ) { continue; }`：`hostnameSearch` 找不到時回傳 -1（為真），所以帶有排除對象（`xto`）的 popup 正規表示式規則幾乎都被跳過。內建清單中有這類規則的是 easylist 與 ublock-badware 兩份。未修改上游檔案，也未向上游回報（對外行為，需使用者同意）。

### 先前標為「未測試」的項目

- Service worker 與 worker（HYB-MISC-01）：頁面的 service worker 與 dedicated worker 發出的請求會被內建清單擋下，使用者的防火牆規則也適用。
- 快取（HYB-MISC-01，D45）：規則新增後重新載入，瀏覽器快取中的資源會被擋下，規則移除後恢復。同一份文件不重新載入時，已載入過的圖片再次使用不會產生請求，規則無從介入；新的網址則會被擋。參照在這個情況的行為沒有量測。
- WebRTC：上游只在 Firefox Android 顯示該設定，桌面版沒有對應功能，不適用。
- 元素選擇器（HYB-PICK-01，9 項）：從右鍵選單啟動、在頁面上點元素、按「建立」；規則立即生效、重新載入後仍在、不影響其他網站、「停用外觀過濾」開關對它也有效、移除後恢復。
- 過濾模式的成本（HYB-COST-01，量測，不作為通過條件）：見下表。
- 功能追蹤表裡 F05「使用者指令碼路徑未測試」是過時的記載：HYB-LIVE-01 與 HYB-SWITCH-01 早已在測試中開啟「允許使用者指令碼」並驗證。已更正。

### 信任的網站仍被過濾（D46）——由監看流程的一次失敗找到

- 第三次監看（run 51751340810）失敗在 HYB-POPUP-01 的「電源按鈕關閉後沒有東西被擋」：三次造訪只有一次完全未被過濾。這是先前記錄過的競速（uBO Lite 的信任規則對頁面最早的請求來不及生效），當時只修了本專案自己的規則，並把測試的門檻放寬成「三次中兩次」。
- 這次改為量清楚並修掉。HYB-TRUST-01（新）：頁面在 `<head>` 就要求三個會被清單擋下的資源；網站設為「不過濾」後造訪 30 次。官方 uBO Lite 兩輪分別是 27/30、24/30 次完全未被過濾；本版修正前 24/30。
- 修正：另加一條以最上層網站為條件的 `allow` 規則（不取代 uBO Lite 的規則）。修正後 30/30，子網域 6/6，其他網站仍照常過濾，取消信任後規則消失。HYB-POPUP-01 的門檻收回為三次都必須通過。
- 更正：`hybrid/known-limits.zh-TW.txt` 先前寫「自動化測試中見過一次」，低估了；實際量到的是約一到兩成的造訪。

### 其他

- 差異測試的腳本在某一組沒有執行時，會讀到上一次留下的結果檔（本機才會發生，CI 每次都是乾淨的目錄）。這次因此看到一組過期的數字，已改為開始前先刪除。
- 記憶體量測加入 Windows 的行程數字（以 PowerShell 唯讀查詢 `Win32_Process`，在 CI 的 Windows runner 上）。
- 過濾模式的成本（HYB-COST-01，頁面主執行緒總時間，中位數；run 51751339373）：

  | 環境 | 無擴充功能 | uBO Lite 最佳化 | uBO Lite 完全 | Hybrid 最佳化 | Hybrid 完全 |
  |---|---|---|---|---|---|
  | Linux Chromium 159 | 136 ms | 167 | 223 | 164 | 221 |
  | Linux Google Chrome 158 | 142 | 169 | 223 | 171 | 228 |
  | Windows Google Chrome 159 | 87 | 104 | 140 | 106 | 133 |
  | Windows Chromium 159 | 150 | 175 | 229 | 174 | 229 |

### 證據（0.5.7）

- 本機（Chromium 158，0.5.7 的建置）：rules-unit 25、smoke 16、shadow 23、entity 14、dynrules 12、dynrules-ext 14、popup 26、switches 33、dashboard 46、live 14、logger 21、commands 28、urlrules 26、selfcheck 14、popunder 16、misc 7、picker 9、trusted 6、product（替身）21、removal 5——全部通過。差異測試本機只有 Chromium 三組。
- CI run 51751339373（popunder 修正後、信任規則之前的提交）：六個工作全部通過。Firefox 161（Linux）＋ uBO 1.78.2 的參照組：POP／PU 六案 Hybrid 與參照一致。
- CI run 51756738298（0.5.7 最終程式）：建置、Windows 套件、兩個 Google Chrome 工作（Windows Chrome 159.0.8154.59、Linux Chrome 158.0.8127.88）、Windows verify（Chromium 159 ＋ Firefox 162）通過，各項數字與本機相同（popup 在 Linux 有畫面時 27）。**Linux verify 沒有跑完**：該工作的時間上限是 30 分鐘，新增的測試讓它在最後一步（差異測試）超時而被取消；在那之前的步驟都通過。已把兩個工作的上限調為 50 分鐘。同一份程式的 Linux ＋ Firefox 差異測試由監看 run 51756739428 涵蓋（全部通過）。
- 上游監看 run 51756739428（0.5.7 最終程式，uBlock `c368c595`、uAssets `2d17ac4b`）：全部測試通過。
- HYB-TRUST-01 各處的數字（完全未被過濾的造訪數／30）：本機兩輪 官方 27、24，Hybrid 修正前 24、修正後 30；CI Linux Google Chrome 158 官方 25、Hybrid 30；CI Windows（Chrome 159、Chromium 159）官方 30、Hybrid 30。也就是說競速在 Windows runner 上沒有出現，修正的效果只在 Linux 上量到。
- HYB-MEM-01（run 51756738298）：Windows 首次有行程數字——見 `PARITY.md`。

### 仍未驗證／剩餘

- 使用者主機上的一切（0.5.0 安裝後沒有新的回報）。自我檢查是為了讓這一步變得便宜，不是取代它。
- 真實網站上的彈出視窗／popunder；參照在 worker 與快取案例上的行為。
- 每日自動發布（3b）：未同意、未做。監看流程穩定運作幾天後再請使用者決定。
- 記錄器仍缺：scriptlet、程序式與例外的外觀規則、DOM 檢視器。

### 發布（0.5.7）

- 0.5.7 已發布為 prerelease `hybrid-0.5.7`（run 51760955885，main `77e3fc2`，全部工作通過：建置、Windows 套件、Linux／Windows 的 verify（Chromium 159；Firefox 161／162 ＋ uBO 1.78.2）、Linux／Windows 的 Google Chrome（158／159））。發布後以真實更新來源測試通過（`product.updateReal` 7/7，套用 1.8 秒），解除安裝後乾淨。
  - `UboHybrid-0.5.7-win.zip` SHA-256 `d5c88027b0516afc4abb2a52ae24730c2b98d4928b26fcb6e72a82ea80181bb5`
  - `hybrid-chromium-release-0.5.7.zip` SHA-256 `8d2f85e8e5a19e4b9083317a7b0ef87b118057e9c964626b957fced3d2f7ffc2`
- 這次 Linux verify 在 50 分鐘上限內跑完（上一輪在 30 分鐘上限被取消）；差異測試 POP／PU 六案 Hybrid 與參照一致，HYB-TRUST-01：官方 uBO Lite 28/30、Hybrid 30/30。
- 合併到 main 之後，每日上游監看的排程（每天 19:23 UTC）開始生效；main 上的第一次監看 run 51760945317 通過。

## 2026-12-25 — 研究：在本機只用 Node 由清單重建擴充功能（項目 4，只做可行性）

- 使用者核准的順序中，項目 4 排在最後、只做可行性。結論：**可行**。Windows Server 2025 上以 cmd、只有 Node 22.24.0（沒有 bash／git／jq，也沒有取出 repository），由工具包＋清單快照重建出的 1,130 個檔案與 Linux 上的 CI 建置逐檔相同，12–16 秒（kit-study run 51763801634）；含空白與中文的路徑也通過。同一個工具包配前一天的清單也能重建並通過 smoke 16/16、Shadow 23/23（本機）。
- 過程中量到：Node 22.24.0 在 Windows 上，`fs.cpSync` 對含非 ASCII 字元的路徑會讓行程中止（0xC0000409）。研究裡以一般檔案函式取代。目前的產品在使用者電腦上不執行 Node，不受影響。
- 完整內容、沒有回答的七件事與建議（先做方法 A）：`docs/STUDY-LOCAL-REBUILD.md`、D47。
- 合併這些研究程式之後，main 的建置產物與已發布的 0.5.7 完全相同（run 51765259543 的建置工作：release 套件 SHA-256 `8d2f85e8…7ffc2`，與發布的檔案一致）。
- 這些程式只在設定 `UBH_KIT_DIR` 時才有作用，不進入套件；`kit-study` workflow 只在它自己的檔案變更或手動啟動時執行，不發布任何東西。

## 2026-12-25 — 評估：本機 HTTPS proxy（項目 5，只做盤點）

- 沒有寫 proxy，沒有動憑證或 proxy 設定。只盤點清單（`npm run inventory:proxy`，本機，清單快照 `lists-20261224-0246`）：456,359 條規則中，只有 proxy 做得到的是 HTML 過濾 568 條、`replace=` 93 條、`ipaddress=` 117 條，合計 0.17%；HTML 過濾的 338 條與 `replace=` 的 65 條寫在 Firefox 專用的條件區塊裡。`header=`（45）、`##^responseheader()`（10）、`urlskip=`（244）uBO Lite 的轉換已經涵蓋。`uritransform=`（24）沒有轉換，但可能不靠 proxy 以 DNR 做到（沒有試）。
- 這些能力（HTML 過濾、`replace=`、CNAME 還原）在 Chrome 的 MV2 版 uBlock Origin 也不存在。
- 建議：現在不做 proxy。理由、proxy 在使用者電腦上需要的八件事、沒有做的事：`docs/STUDY-HTTPS-PROXY.md`、D48。
- main 的最終狀態（`a4f54dd`，含兩份研究）CI run 51765934856：六個工作全部通過。之後只有這一筆文件提交（標記為不觸發 CI）。
- 使用者核准的項目（1、2、3a，以及排在最後、只做可行性的 4、5）到此都已處理。項目 6（記錄器的 scriptlet／程序式規則條目）與項目 7 的剩餘部分評估後認為價值低，沒有做；3b（每日自動發布）未獲同意，沒有做。
