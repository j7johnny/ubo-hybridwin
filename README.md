# uBO Hybrid（非官方）

以官方 uBlock Origin / uBO Lite 原始碼為基礎的實驗性專案，目標是在 Windows 正式版 Chrome（MV3）上盡可能接近完整版 uBlock Origin 的過濾語意。

**本專案與 uBlock Origin、Raymond Hill 無任何關聯，也未獲其背書。** 目前為測試期間的預發布版本（最新版本見 Releases 頁面），以 Windows 套件形式發布（Releases 頁面的 `UboHybrid-<版本>-win.zip`）：以官方 uBO Lite 為基礎的擴充功能，加上選用的常駐程式（系統匣圖示、一鍵更新與回復、一鍵開啟「Chrome + 官方 uBO Lite」或「Firefox + 官方 uBlock Origin」對照）、安裝／解除安裝／殘留檢查腳本。擴充功能相較官方 uBO Lite 多了：預設 Complete 模式、實體網域規則（`domain=name.*`）、uBO 語法的動態過濾規則、`$~doc` 誤擋修正、診斷（Shadow Engine）、問題記錄。CI 在 Windows 與 Linux 的 Google Chrome／Chrome for Testing 執行全部測試，並以 Firefox 上的官方 uBlock Origin 為參考。**尚未經過使用者長期實測。** 使用說明見套件內 `README.txt`（原文 `hybrid/README.package.zh-TW.txt`）；現況以 `PROGRESS.md` 與 `parity/status.json` 為準。

- 目標與限制：`GOALS.md`、`ENVIRONMENT.md`、`SECURITY.md`
- 現況與證據：`PROGRESS.md`、`PARITY.md`、`docs/PHASE0B-REPORT.md`、`docs/PHASE0C-REPORT.md`、`docs/PHASE1-REPORT.md`、`docs/PHASE2-REPORT.md`、`docs/PHASE3-REPORT.md`、`docs/PHASE3B-REPORT.md`、`docs/YOUTUBE-REPORT.md`、`docs/PRODUCT.md`、`docs/PRODUCT-REPORT.md`
- 路線：`ROADMAP.md`、`docs/DECISIONS.md`
- 介面（原版 uBlock Origin 的彈出面板、Dashboard、記錄器接到本專案後端）與原版的差異：`docs/UI-PORT.md`
- 實機測試指引：`docs/TRIAL.md`（較早的步驟：`docs/PHASE4-TRIAL.md`）
- 隱私：`docs/PRIVACY.md`
- 授權：GPL-3.0-or-later（見 `LICENSE`）

## 重現驗證

需要 Node ≥ 22、git、bash、openssl。所有寫入都在專案目錄內。Firefox 組另需 Firefox 與 geckodriver，並設定 `UBO_XPI` 與 `GECKODRIVER`（見 `.github/workflows/ci.yml`）。建議直接看 CI 結果，不必在本機執行。

```bash
npm ci --ignore-scripts
npx @puppeteer/browsers install chrome@stable --path .cache/browsers   # 之後把印出的路徑設為 CHROME_PATH
npm run upstream                  # 依 upstream.lock.json 取得上游原始碼
npm run lists                     # 依 lists.lock.json 取得清單快照（驗證雜湊）
npm run build:hybrid              # 離線建置 Hybrid 擴充 → dist/
npm run engine                    # 組合上游過濾引擎
npm run test:engine
npm run test:probe
npm run test:hybrid
npm run test:shadow
npm run test:entity
npm run test:dynrules
npm run test:dynrules-ext
npm run test:rules-unit
npm run test:popup
npm run test:switches
npm run test:dashboard
npm run test:live
npm run test:logger
npm run test:commands
npm run test:urlrules
npm run test:reload
npm run test:native
npm run test:product
npm run test:removal
npm run test:diff
npm run clean                     # 移除 .work、.profiles、node_modules 等產物
```
