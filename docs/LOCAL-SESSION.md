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

| ID | 內容 | 寫入位置 | 狀態 |
|---|---|---|---|
| INV-01 | 執行 `powershell -NoProfile -ExecutionPolicy Bypass -File tools\phase0-inventory.ps1`，把產生的報告移到 `reports/local/`。腳本尚未在 Windows 執行過，若出錯請記錄錯誤訊息，不要自行修改後重跑以外的動作 | `reports/` | 可隨時執行，不急 |

Phase 4 之前不需要其他本機工作。屆時會在此新增：以專案內的獨立 `--user-data-dir` 啟動正式版 Chrome、手動載入 unpacked 擴充、驗證 `runtime.reload()` 是否重新索引靜態規則（假設 H1）。
