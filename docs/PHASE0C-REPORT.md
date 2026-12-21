# Phase 0c 報告：CI 上線、四組差異測試、清單快照

- 日期：2026-12-21（UTC）
- 執行位置：GitHub Actions（`ubuntu-24.04`、`windows-2025`）。使用者 Windows 主機未連線、未寫入。
- 主要證據：run [50822390377](https://github.com/j7johnny/ubo-hybridwin/actions/runs/50822390377)（分支 `claude/phase-0c`）。數據讀自 job log 的 `SUMMARY` 行；雲端工作階段無法下載 artifact，未逐檔核對。
- 重現：見 `README.md`；CI 定義在 `.github/workflows/ci.yml`。

## 1. 測試環境（兩個 runner 相同，除非另註）

| 項目 | 版本 |
|---|---|
| Chrome | Chrome for Testing 159.0.8154.112（穩定頻道，安裝於工作目錄內） |
| Firefox | 161.0（Linux）／162.0（Windows），runner 映像內建，未鎖定版本 |
| geckodriver | 0.37.1（Linux）；runner 映像內建 |
| 參考組擴充 | uBlock Origin 1.78.0 官方簽章 XPI，SHA-256 `47351e2b…d06c2d`（下載後驗證） |
| 對照組擴充 | uBO Lite 2026.1218.1630（uBOL-home 預建版） |
| Node | 22.23.5（Linux）／22.24.0（Windows） |

Chrome for Testing 與品牌版 Chrome 同一版本號，但不是同一個執行檔。品牌版 Chrome 的驗證仍待 Phase 4。

## 2. 結果總表

| 測試 ID | 內容 | 結果 |
|---|---|---|
| ENG-SMOKE-01 | 引擎於 Node | 通過（兩平台，130,715 條） |
| PROBE-01 | API 探測，改用 Chrome 159 | 通過，結論與 Phase 0b 相同 |
| PROBE-01 reload（H1） | 改寫靜態規則後 reload | 仍為未知（headless 下擴充功能未恢復） |
| DIFF-02 network | 12 個 HTTPS 網路案例，A / B 兩組 | A：12 與 oracle 一致；B：12 一致；A 與 B 互相比對 12 相同 |
| DIFF-02 cosmetic | 4 個 cosmetic 案例 | A 與 B：1 相同、3 不同（見第 3 節） |
| DIFF-02 C 組 | Hybrid 擴充 | 未執行（尚不存在） |
| BUILD-02 | 以清單快照離線重建官方 uBOL 兩次 | 逐位元不相同（1 個檔案）；遮蔽上游刻意加入的隨機名稱後相同 |
| LIC-01 | 57 個 ruleset 的授權宣告清冊 | 44 個有宣告、13 個標頭未宣告 |
| INV-01 | 使用者 Windows 主機盤點 | 未執行 |

樣本為 16 個案例，只能說明測試框架可用與個別差異存在，**不構成相容度比例**。

## 3. 首個量測到的差異：通用 cosmetic 規則

| 案例 | 選擇器（EasyList 通用規則） | A：Firefox + uBO | B：Chrome + uBOL | 無擴充 |
|---|---|---|---|---|
| COS-001 | `.sponsored-ad` | 隱藏 | 可見 | 可見 |
| COS-002 | `#ad_banner` | 隱藏 | 可見 | 可見 |
| COS-003 | `.ad-slot` | 隱藏 | 可見 | 可見 |
| COS-004 | `.article-body`（對照） | 可見 | 可見 | 可見 |

兩個 runner 結果相同。官方 uBOL 以新安裝的預設設定執行；推測原因是其預設過濾模式不套用通用 cosmetic 規則，但本次沒有切換模式重測來確認。這是 Hybrid 需要處理的第一個具體缺口（PARITY F03）。

## 4. 測試設計的變更

- Fixture 改為全 HTTPS：本機 proxy 以自簽測試憑證終止 TLS。Chromium 以 `--ignore-certificate-errors-spki-list` 只接受該公鑰；Firefox 以 WebDriver 的 `acceptInsecureCerts`。憑證只存在於 `.work/certs/`，不加入任何信任存放區。
- 不屬於 fixture 的連線（瀏覽器背景流量）一律被 proxy 拒絕，沒有流量離開機器。
- 每個瀏覽器使用自己的無擴充基準組：Firefox 為 A0，Chromium 為 D。基準組沒收到的請求一律判為 unknown。
- Firefox 組直接呼叫 geckodriver 的 WebDriver HTTP API，沒有新增 npm 依賴。
- 新增 A 與 B、C 之間的直接兩兩比對；oracle 只作交叉驗證，且對 cosmetic 案例沒有意見。

已知限制：三方使用的清單版本不同（uBO 1.78.0 內附清單、uBOL 預建版內附清單、oracle 用 uAssets 鎖定 commit）。目前的案例都是長期穩定的規則，尚未受影響；要擴大樣本前必須先統一清單快照。

## 5. 清單快照與可重現建置

- 線上建置一次後，把上游的建置快取（`dist/build/mv3-data`，58 個檔案、約 19.5 MB）打包為 `list-snapshot.tar.gz`，並輸出逐檔 SHA-256。
- 之後在**沒有網路的 network namespace** 中以固定版本號重建兩次：兩次都成功，證明建置可完全離線。
- 兩次產物各 940 個檔案，只有 `rulesets/scripting/scriptlet/main/scriptlet-begin.js` 不同。原因是上游在 `src/js/make-scriptlets.js` 每次建置都產生一個隨機函式名稱（`zeta_<uuid>`）。遮蔽該名稱後兩次產物完全相同。
- 這是上游的刻意設計，本階段不修改。Hybrid 的發行建置要不要固定這個名稱，留到 Phase 1 決定。
- 與官方預建版相比：195 個項目不同，其中 `rulesets/` 以外只有 `log.txt` 與 `manifest.json`。`rulesets/` 內的差異未逐檔分析。
- 快照目前只是 CI artifact（保留 30 天），每次執行都會重新產生，內容隨上游清單變動。**長期保存位置尚未決定**。

本次執行的產物（run 50822390377）：

| 檔案 | SHA-256 |
|---|---|
| `list-snapshot.tar.gz` | `587e2156bbd5b1b6e7d5463b0834d35ebb8114aad4a478144e86c0fd9ef490be` |
| `uBOLite-unmodified.chromium.zip` | `d9b4d26f402a2a4e92070af14b39791955ebfb6ee7438395576370333c5dc577` |

## 6. 清單授權清冊（第一版）

`tools/list-licenses.mjs` 從每個 ruleset 的清單標頭擷取 `License:` / `Licence:` 行。

- 57 個 ruleset 中 44 個有宣告。
- 13 個標頭沒有宣告：`pgl`、`stevoisiak-ai`、`ubol-tests`、`bgr-0`、`hrv-0`、`isl-0`、`ita-0`、`ltu-0`、`mkd-0`、`nor-0`、`pol-3`、`rou-1`、`rus-1`。
- 預設啟用的 6 個 ruleset 中，`pgl`（Peter Lowe）標頭未宣告，其餘 5 個有宣告（uAssets LICENSE、EasyList licence 頁、urlhaus-filter）。

「未宣告」只表示標頭沒有授權行，不表示沒有授權。這份清冊只記錄清單自己的宣告，**沒有**逐一打開宣告的連結確認條款，也沒有做散布相容性判斷；這兩件事必須在公開散布含這些清單的產物之前完成。

## 7. 尚未完成

1. 假設 H1 需在有視窗的品牌版 Chrome 測試（Phase 4，本機）。
2. 清單快照的長期保存位置與三方清單統一。
3. 13 個未宣告授權的清單逐一查證；所有清單的散布條款確認。
4. `rulesets/` 與官方預建版差異的逐檔分析。
5. Firefox 版本未鎖定。
6. Scriptlet、redirect、removeparam、CSP 等類別尚無案例。
7. uBOL 切換到完整模式後的 cosmetic 行為尚未量測。
8. 使用者 Windows 主機盤點。
