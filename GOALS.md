# 專案目標
非官方 uBO Hybrid：Windows + 正式版 Chrome MV3，盡可能還原 Firefox 官方完整版 uBlock Origin 的操作與過濾語意。方案 A+C 為核心，DNS/WFP/WinDivert 選配；方案 D 確定不可用。以 Chrome 內建 DNR、網頁內容過濾、Windows 常駐服務及選配本機 HTTPS Proxy 協同工作。保留 uBO Popup、Dashboard、My Filters、My Rules、Trusted Sites、Picker、Zapper、Logger 等體驗。跟進 uBO、uBOL、uAssets 及官方索引中的清單；建立可持續維護的差異追蹤、測試、回滾。優先避免誤擋與網站故障。不得宣稱完全等效或未測量的還原百分比。Windows 10/11 為候選環境，以實際使用者環境驗證。
最高開發限制：遵守 ENVIRONMENT.md，不污染全域環境；優先 CI 打包、可攜式交付，不要求全域 runtime。使用者既有 AGENTS.md 不得新增或修改。任何主機整合例外均須個別核准。
