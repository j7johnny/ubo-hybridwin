# 隱私說明

擴充功能內附的版本為 `extension/hybrid/privacy.html`（英文為主，附繁體中文摘要），以該頁為準。重點：

- 不傳送任何瀏覽資料；沒有伺服器、帳號、遙測或分析。
- 「診斷（Shadow Engine）」預設關閉。開啟後觀察請求的網址、類型、來源頁面 origin 與結果；不讀取標頭、內容、Cookie、表單資料。
- 記錄只保存在記憶體與 `storage.session`，關閉瀏覽器即清除；預設移除網址中的查詢字串。
- 只有使用者按下「匯出」才會產生檔案。關閉診斷會清除記錄與引擎快照。
- 相較官方 uBO Lite 新增的權限：`webRequest`（僅觀察）、`declarativeNetRequestFeedback`。

測試佐證見 `docs/PHASE2-REPORT.md` 第 3、6 節。
