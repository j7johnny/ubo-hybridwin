# 驗收與測試
四組：A Firefox 官方 uBO；B Chrome 官方 uBOL；C Chrome Hybrid；D Chrome 無過濾器。使用鎖定版本、相同規則快照與設定，記錄瀏覽器差異。先本機可重現 fixture，再以真實網站 smoke tests 補充（動態廣告不宜作唯一證據）。Playwright 等工具須驗證是否真正載入擴充功能；使用獨立測試 profile。
測試：規則語意（block/allow/noop/redirect/header 等）、例外與衝突、DNR 配額/更新、DOM/截圖、scriptlet 時機、網站登入/影音/購物等功能（不用真實帳密）、崩潰、回滾、代理故障、CPU/RAM/延遲/啟動。原版引擎單元測試不等於瀏覽器端效果。記錄測試 ID、環境、版本、可重現指令、原始證據與限制；資料本機匿名化。測試報告包括漏擋/誤擋/不同決策/未知、可判定率、依 action 分層指標，避免正常請求稀釋差異。
候選驗收目標（非既有成果）：受控網路規則一致及可判定率各 >=99%；規則語意支援 >=99%；cosmetic >=98%；scriptlet >=95%；網站功能 >=99%；白名單/例外/回滾/故障恢復受控測試 100%。須先定義樣本及分母，公開各類別數據；無樣本或不可觀測為 unknown。重大誤擋、隱私或安全問題阻擋發布。

依 ENVIRONMENT.md 驗證環境隔離、可重現打包、portable 啟動、清理及無未核准全域變更；Linux CI 不替代 Windows 原生、正式 Chrome、Native Messaging 實測。記錄 runner/browser 版本及 artifact hash。真實 profile 不用於測試。未能執行的 GUI/原生測試列 Unknown。
