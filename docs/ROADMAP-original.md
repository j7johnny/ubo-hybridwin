# 開發階段
0. 本機環境盤點；確認官方 API、上游 repo/commit/授權、實際建置流程；建立版本鎖定、測試 fixture、Firefox uBO/Chrome uBOL/Chrome 無過濾器基準與差異報告格式；驗證最小建置。
1. MV3：先可建置與載入，再移植 UI、Picker/Zapper、清單、基本 logger。
2. Windows 常駐：Native Messaging、健康檢查、設定、版本快照、更新及回滾。
3. 原版引擎 adapter + Shadow Engine；建立規則覆蓋及行為差異報告，找出真正需補足的缺口。
4. 隔離 Proxy 原型；測試規則路由、TLS、協定相容性、效能與故障恢復。先不修改系統設定。
5. 動態防火牆、strict blocking、scriptlets、HTML filtering、CNAME/IP 等，按證據排序。
6. 發布候選版、簽章、安裝/移除、長期上游同步及回歸測試。
7. 選配 DNS/WFP/WinDivert；非 Chrome 核心需求。
每階段須有可重現命令、實際測試結果、差異、限制及下一步。完成一階段後停下供審核，不自行進入下一階段。

每階段均遵守 ENVIRONMENT.md。Phase 0 先唯讀盤點，核准後才建置；Phase 1–3 優先 CI/專案內工具及隔離 profile；Phase 4 先在隔離 VM 或受控測試環境測 TLS；Phase 6 交付 portable ZIP、擴充 ZIP、hash、授權、清理腳本及證據，不預設安裝服務。每階段記錄主機寫入與復原驗證；未核准變更不得進行。
