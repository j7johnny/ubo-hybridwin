# 安全與隱私
HTTPS 解密預設關閉；根 CA 安裝、系統代理設定須使用者明確同意，初期使用隔離 profile/測試環境。限制 loopback、IPC ACL、extension ID allowlist、嚴格訊息 schema 及大小限制、最小權限；不得成為開放代理。CA 私鑰用 OS 保護，不外傳；驗證上游 TLS、不得忽略憑證錯誤；提供可驗證移除與設定復原。敏感站點（銀行、支付、醫療、身份驗證、client cert）預設不解密，排除清單並非完整安全保證。避免記錄 Cookie、Authorization、密碼、請求/回應正文及敏感 URL query；診斷預設最少資料、可關閉/清除。HTTP/2、HTTP/3、QUIC、WebSocket、cache/SW、憑證相容性均須測試。失效時優先維持 Chrome 基礎 DNR、明確通知降級；不可靜默繞過防護。更新需完整性檢查，正式程式發布使用可信簽章/驗證機制；hash 本身不證明來源可信。遠端清單不得作任意可執行碼。禁止未經同意上傳資料或更改系統設定。

遵守 ENVIRONMENT.md；HKCU 寫入亦需核准。CI 最小 token 權限、固定第三方 action commit、不得輸出 secrets/瀏覽資料；不執行來源不明的上游程式碼於主機。不得擅自遠端推送或發布。清理只處理明確屬於專案的路徑。
