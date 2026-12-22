# 本機 Claude Code 工作階段協作方式

雲端工作階段（負責研究、撰寫程式、CI）與本機工作階段（負責只有 Windows 實機才能做的檢查）**無法直接互傳訊息**。兩者以這個 repo 作為唯一的交接管道：

1. 雲端工作階段把要在本機做的事寫在本檔的「待辦」區，並推送。
2. 您在 Windows 上 clone 這個 repo，於該目錄開啟 Claude Code，貼上下方的啟動提示。
3. 本機工作階段把結果寫入 `reports/local/` 並 commit、push（或由您把檔案內容貼回雲端工作階段）。
4. 雲端工作階段 pull 之後更新 `PROGRESS.md`、`PARITY.md`、`ENVIRONMENT-CHANGES.md`。

本機工作階段只做驗證與回報，不修改程式碼、不安裝任何東西。

## 啟動提示（貼給本機工作階段）

```
請先閱讀 ENVIRONMENT.md、SECURITY.md 與 docs/LOCAL-SESSION.md，並嚴格遵守：
不安裝任何工具、不修改 PATH / 登錄檔 / 憑證 / 代理 / 服務 / 排程、
不碰我平常使用的 Chrome 或 Firefox profile、不提升權限。
只執行 docs/LOCAL-SESSION.md「待辦」區列出的項目，每一項執行前先告訴我會讀寫哪些位置。
結果寫入 reports/local/，完成後更新 ENVIRONMENT-CHANGES.md 的對應列，
commit 到新分支 local/<日期> 並推送，不要推送到 main。
無法完成的項目請照實記錄原因，不要標記為通過。使用繁體中文。
```

## 待辦

| ID | 內容 | 結果交給誰 | 狀態 |
|---|---|---|---|
| TRIAL-01 | 依 `docs/PHASE4-TRIAL.md` 在正式版 Chrome 以獨立設定檔試用 Hybrid，匯出診斷摘要 | **貼回雲端工作階段的對話**，不要提交到這個公開 repo | 進行中（等待使用者） |
| INV-01 | 執行 `powershell -NoProfile -ExecutionPolicy Bypass -File tools\phase0-inventory.ps1`。腳本尚未在 Windows 執行過，若出錯請記錄錯誤訊息 | `reports/local/`（僅工具版本，無瀏覽資料） | 可隨時執行，不急 |
| H1 | 驗證改寫磁碟上的靜態 ruleset 後 `runtime.reload()` 是否重新索引 | 待定 | 尚未安排；清單更新流程開始設計時才需要 |

TRIAL-01 不需要本機 Claude Code 工作階段，照文件手動操作即可。含瀏覽資料的檔案一律不進 repo。
