# 架構
- Chrome MV3：以實際上游 MV3 建置流程為基礎，DNR、cosmetic/procedural filtering、封裝 scriptlets、原版 UI 移植、非阻塞 webRequest 觀察。原版功能逐項查證。
- Windows：優先 C#/.NET 管理服務及 Native Messaging host，Node.js LTS 執行原版 JS/WASM 引擎（先驗證可移植性）；Named Pipe 使用 ACL；SQLite 儲存版本、規則與診斷。服務斷線仍有 DNR 基礎防護。
- Proxy：先做隔離測試原型（可評估 mitmproxy），正式選型依安全、效能、授權與相容性實測決定。只處理明確選擇加入的 Chrome 流量；HTTPS 解密預設關閉。DNS/WFP 延後。
- Rule Router：解析官方規則，依相依群組分配 DNR、proxy、content 或 unsupported。例外、important、badfilter、noop、redirect、removeparam、CSP、header 等需保持整體語意；DNR 已阻擋不能由 proxy 放行。無法證明等效則降級或標為未知。注意 PAC/CONNECT 通常無法按 HTTPS 路徑或分頁選擇解密。Proxy 缺少可靠 tab/frame/type 上下文，不以 Referer 猜測當作真值。
- Shadow Engine：以原版引擎模擬可觀察請求，不重送請求，不參與即時攔截；缺少上下文或實際決策則 Unknown。觀測能力依 unpacked / 正式部署分開測試。
- 規則快照：版本號、來源、hash、引擎版本、編譯器版本與映射；兩端協調啟用、確認、失敗回滾（不可假設跨程序原子性）。靜態 DNR 需隨擴充版本封裝，動態規則受配額。禁止遠端可執行碼。
- 模式：Lite+（無 TLS 解密，預設）；Hybrid（指定範圍明確同意）；Maximum（實驗性，仍保留敏感站點排除）。
- 建議目錄：upstream/, extension/, native/, engine/, updater/, tests/, reports/, patches/, installer/, docs/。此為候選架構，技術選型以 Phase 0 實證修正，重大變更記錄 ADR。

## 隔離與部署修正
ENVIRONMENT.md 為所有技術選型的必要限制。Windows 常駐預設使用一般使用者程序而非 Windows Service；優先 CI self-contained/portable 打包，Node runtime 如必要則隨產物交付。Native Messaging 註冊及正式 Chrome 安裝需另行核准；loopback IPC 只是待測替代方案，不承諾等效。Linux Docker 不代表 Windows 原生驗證。預設無 TLS 解密。
