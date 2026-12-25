# 上游管理
初始候選來源（實作前確認目前 repo、分支、授權與路徑）：
- https://github.com/gorhill/uBlock
- https://github.com/uBlockOrigin/uBOL-home
- https://github.com/uBlockOrigin/uAssets
- https://github.com/gorhill/uBlock/blob/master/assets/assets.json
- https://github.com/easylist/easylist
- https://pgl.yoyo.org/adservers/
- https://developer.chrome.com/docs/extensions/reference/api

官方資產索引及實際選定清單為主要來源，保留 regional lists（含繁中適用清單，如上游提供）、預設開關及相依項；不得擅自全部啟用。上游 repo 固定 commit/tag，記錄 SHA-256、來源 URL、時間、授權、編譯版本。遵守清單更新週期、HTTP cache、退避與速率限制；候選檢查每 2–6 小時但不強制下載。核心及索引每日檢查，可配置。程式碼更新須建置、審查、測試及版本發布；scriptlet 程式碼隨擴充封裝。清單資料先解析/驗證/差異測試，通過才啟用；保留前一穩定快照與回滾。維護新增/移除規則與不相容語法報告。GPL-3.0 與其他元件/清單授權分開查核，公開散布前確認義務、來源與非官方標示。

上游建置與差異測試優先在隔離 CI 執行，固定工具鏈與 action commit；清單更新仍須驗證及回滾。未經核准不得建立遠端、推送、排程 CI 或發布。執行期本機清單更新不應依賴全域開發工具。

## 每日上游監看（2026-12-25 起，D42）

`.github/workflows/upstream-watch.yml` 每天以上游三個 repository 當下的版本與當下的清單建置一次、執行全部測試（含 Firefox 參照組），目的是在更新釘選版本之前就知道上游的變動是否會讓本專案壞掉。它不修改 `upstream.lock.json`、`lists.lock.json`，不提交、不發布；失敗時在本 repository 開一則 issue，恢復後自動關閉。排程的 CI 需要核准：使用者於 2026-12-25 同意這一項（只測試）；「每日自動發布」未同意。GitHub 會在 repository 連續 60 天沒有活動後停用排程，屆時需要手動重新啟用。
