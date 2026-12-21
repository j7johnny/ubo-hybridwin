# 零全域污染開發規範
本文件為專案需求，不取代使用者既有 AGENTS.md。不得建立、覆蓋或修改 AGENTS.md。預設只寫入專案根目錄及已明確同意的隔離環境；不得以方便為由修改主機。

## 工具選擇順序
1. 優先 GitHub Actions Windows runner 進行 Windows 原生建置、打包、測試；Linux runner 處理上游清單、JS/WASM 建置及純邏輯測試。使用現有 GitHub 帳號或 repo 必須取得使用者同意；不得擅自建立遠端、推送、發布或消耗付費額度。CI artifact 供下載，正式 Release 另行核准。
2. 已存在的 Docker 可用於 Linux 上游建置、可重現測試；固定 image digest、最小權限、專案 mount、不要 privileged / host network / Docker socket。不得自行安裝 Docker Desktop、WSL 或變更虛擬化。Docker image/cache/volume 仍會占用主機空間，列入清理清單；Windows 原生 API、Native Messaging 及正式 Chrome 整合不能用 Linux 容器測試結果替代。
3. 本機必要時使用專案內 portable Node.js、.NET SDK、uv 或既有 Python 的 venv；固定版本、來源、hash；不全域安裝。Node 使用 npm ci 和 lockfile，本地 node_modules，指定 npm cache；Python 使用 uv sync --locked（若採 uv）或已鎖定的 venv 依賴；.NET 指定本地 SDK、NuGet cache 和 CLI home。不得默認所有工具都必須使用；先證明需要。

## 路徑與限制
建議 .tools/、.cache/、.venv/、.work/、.profiles/、.tmp/、artifacts/、dist/；僅透過目前子程序環境設定 PATH、TEMP/TMP、npm_config_cache、UV_CACHE_DIR、UV_PYTHON_INSTALL_DIR、UV_PROJECT_ENVIRONMENT、DOTNET_CLI_HOME、NUGET_PACKAGES、PLAYWRIGHT_BROWSERS_PATH 等適用變數。查證工具實際寫入路徑；不能保證工具不寫入 AppData 時改用 CI/隔離 VM 或先核准。不得變更永久 PATH、使用者/系統環境變數、PowerShell profile、全域 Git/npm/pip 設定、全域套件、Windows Service、排程、啟動項、系統代理、防火牆、信任憑證、登錄檔、真實瀏覽器 profile。禁止 npm -g、pip 全域、winget/choco/scoop 安裝及未經同意的提權。不得因本機缺工具而自行補裝。

## 交付與原生整合例外
優先 ZIP portable：Windows 原生 host/服務採使用者模式前景或系統匣程序，不預設安裝 Windows Service；候選 .NET self-contained publish（win-x64，依需求增加 arm64），若原版引擎需要 Node/WASM 則打包固定 runtime 及授權，不要求使用者全域安裝。single-file 不保證完全無暫存解包。擴充功能另附 unpacked ZIP、版本、hash、SBOM/授權、操作與清除說明；不得假設可靜默安裝到正式 Chrome。
Windows Native Messaging 通常需要 HKCU 或 HKLM registry 指向 host manifest；Chrome 載入擴充也會寫入 profile，TLS 信任可能涉及 OS 信任庫。這些不是零寫入。預設不得執行；先使用獨立測試 profile / VM、mock IPC，正式整合提出最小 HKCU 註冊方案、確切變更、回復腳本，逐項取得同意。不得把 HKCU 當作無污染。若使用者不允許登錄檔或憑證變動，評估經驗證的 loopback IPC 替代方案（必須驗證 origin、認證、CSRF/DNS rebinding、權限及 Chrome 限制），或保留 Lite+，明確列出功能缺口。代理優先限定測試 profile，非全系統。

## 驗收與清理
提供可重現 bootstrap/build/test/package/clean 命令（不自行執行遠端發布），記錄工具版本、下載來源、lockfile、產物 SHA-256、CI run ID。維護環境變更清冊：預期/實際主機寫入、位置、理由、核准、復原與驗證；測試前後比較永久 PATH、相關 registry、憑證、服務、排程、代理、工具快取等可檢查項。不能證明的項目標 Unknown，不宣稱絕對零痕跡（OS 日誌等可能存在）。清理僅限本專案已知產物，不刪除使用者資料或共享 Docker cache；保留原始碼及使用者設定。所有未核准的全域變更均為發布阻擋項。
