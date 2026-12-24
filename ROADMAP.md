# 開發階段（2026-12-21 修訂）

修訂原因：Phase 0 發現官方 uBOL 已內建大部分 UI 功能；Phase 0b 證實過濾引擎可直接在擴充功能內執行。原路線圖保留於 `docs/ROADMAP-original.md`。

每階段結束時更新 `PROGRESS.md`、`PARITY.md`、`ENVIRONMENT-CHANGES.md`，並停下供審核。全程遵守 `ENVIRONMENT.md`。

| 階段 | 內容 | 是否需要主機變更 |
|---|---|---|
| 0 | 唯讀研究與計畫 | 否（已完成，本機盤點除外） |
| 0b | 引擎、API、差異測試骨架的可行性驗證 | 否（雲端容器完成；CI 首次執行待 repo） |
| 0c | CI 上線：Linux + Windows runner、從原始碼建置官方 uBOL、A 組（Firefox + uBO）、HTTPS fixture、清單授權清冊 | 否 |
| 1 | Hybrid 擴充基礎：以 patch 疊加官方 uBOL（改名、圖示、固定 `key`、`webRequest` 權限），行為須與 B 組一致 | 否 |
| 2 | 擴充內 Shadow Engine + Logger：比對 SNFE 判定與 DNR 實際結果，產出規則覆蓋與差異報告 | 否 |
| 3 | 依 Phase 2 數據補缺口（僅限擴充內可做的）：動態防火牆 / My Rules 轉為 DNR 規則、Dashboard 補齊、清單更新流程 | 否 |
| 4 | 首個可用版本：unpacked ZIP、SHA-256、SBOM、授權清冊、安裝與移除說明。使用者在自己的 Chrome 載入 | 是：Developer mode 與載入擴充（需同意） |
| 5 | Proxy 原型 + 常駐程式（Node）：僅在 CI 與隔離 profile；驗證 HTML filtering、`replace=`、header 標記、TLS | 否（隔離環境） |
| 6 | Proxy 正式整合：Native Messaging 註冊、根 CA 信任 | 是：HKCU 登錄檔、使用者憑證存放區（逐項提案並取得同意） |
| 7 | 長期維護：上游同步自動化、回歸測試、回滾 | 否 |
| 選配 | CNAME / DNS、WFP / WinDivert | 另議 |

Phase 1–4 完成後即可得到不需任何常駐程式、不動登錄檔與憑證的 Lite+ 版本。Phase 5 之後才涉及主機變更。

## 進度（2026-12-23）

| 階段 | 狀態 |
|---|---|
| 0、0b、0c、1、2 | 完成 |
| 3 | 完成：通用 cosmetic、實體網域規則、動態過濾（My rules，文字編輯）、`$~doc` 誤擋修正。未做：動態過濾的 Popup 矩陣介面、uBO 版 Dashboard 分頁、否定實體條件、清單自動更新流程 |
| 4 | 可載入版本與說明已備妥；CI 已在品牌版 Chrome 與真實網站上驗證。使用者實機試用尚未進行 |
| 5 | 僅原型：Native Messaging 往返、系統匣圖示（皆只在 CI 驗證，未整合進擴充功能）。Proxy 未開始 |
| 6、7 | 未開始。註冊提案見 `docs/PROPOSAL-NATIVE-MESSAGING.md`（待核准） |

## 進度（2026-12-24）

| 階段 | 狀態 |
|---|---|
| 4 | 改為直接交付成品供日常使用（使用者決定）。CI 驗證完成；使用者實測進行中／待開始 |
| 5 | 常駐程式完成第一版（C#）：Native Messaging、系統匣、更新與回復、對照瀏覽器。Proxy 未開始 |
| 6 | 完成第一版：可攜式套件、安裝／解除安裝／殘留檢查、從 GitHub Releases 更新。未做：定期自動建置、常駐程式自我更新、簽章 |
| 7 | 部分：版本基準推進工具、發布前的完整測試關卡、發布後的真實更新測試 |
