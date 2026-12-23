# uBO Hybrid（非官方）

以官方 uBlock Origin / uBO Lite 原始碼為基礎的實驗性專案，目標是在 Windows 正式版 Chrome（MV3）上盡可能接近完整版 uBlock Origin 的過濾語意。

**本專案與 uBlock Origin、Raymond Hill 無任何關聯，也未獲其背書。** 目前版本 0.4.0：以官方 uBO Lite 為基礎，預設 Complete 過濾模式，另加實體網域規則（`domain=name.*`）、uBO 語法的動態過濾規則（My rules）、`$~doc` 誤擋修正，以及預設關閉的「診斷（Shadow Engine）」。CI 在 Chrome for Testing 與 runner 上安裝的 Google Chrome（Windows／Linux）執行全部測試，並以 Firefox 上的官方 uBlock Origin 為參考做差異比對。尚未經使用者實機試用，也尚未發布為 Release。現況以 `PROGRESS.md` 與 `parity/status.json` 為準。

- 目標與限制：`GOALS.md`、`ENVIRONMENT.md`、`SECURITY.md`
- 現況與證據：`PROGRESS.md`、`PARITY.md`、`docs/PHASE0B-REPORT.md`、`docs/PHASE0C-REPORT.md`、`docs/PHASE1-REPORT.md`、`docs/PHASE2-REPORT.md`、`docs/PHASE3-REPORT.md`、`docs/PHASE3B-REPORT.md`
- 路線：`ROADMAP.md`、`docs/DECISIONS.md`
- 實機試用步驟：`docs/PHASE4-TRIAL.md`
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
npm run test:reload
npm run test:native
npm run test:diff
npm run clean                     # 移除 .work、.profiles、node_modules 等產物
```
