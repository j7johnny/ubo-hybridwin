# uBO Hybrid（非官方）

以官方 uBlock Origin / uBO Lite 原始碼為基礎的實驗性專案，目標是在 Windows 正式版 Chrome（MV3）上盡可能接近完整版 uBlock Origin 的過濾語意。

**本專案與 uBlock Origin、Raymond Hill 無任何關聯，也未獲其背書。** 目前 Phase 2 已完成：CI 會產出 Hybrid 擴充的 unpacked ZIP。過濾行為等同官方 uBO Lite，另加一個預設關閉的「診斷（Shadow Engine）」，用完整版 uBO 的引擎比對每個請求的判定與實際結果。尚未在品牌版 Chrome 驗證，也尚未發布為 Release。

- 目標與限制：`GOALS.md`、`ENVIRONMENT.md`、`SECURITY.md`
- 現況與證據：`PROGRESS.md`、`PARITY.md`、`docs/PHASE0B-REPORT.md`、`docs/PHASE0C-REPORT.md`、`docs/PHASE1-REPORT.md`、`docs/PHASE2-REPORT.md`
- 路線：`ROADMAP.md`、`docs/DECISIONS.md`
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
npm run test:diff
npm run clean                     # 移除 .work、.profiles、node_modules 等產物
```
