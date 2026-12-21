# Phase 0 報告：唯讀盤點、架構查證與實作計畫

- 日期：2026-12-21（UTC）
- 執行位置：Claude Code 雲端容器（Linux，暫時性）。**不是**使用者的 Windows 主機。
- 性質：唯讀研究。未建置、未執行任何測試、未建立遠端 repo、未推送。
- 證據等級標記：`[原始碼]` = 直接讀取已鎖定 commit 的檔案；`[文件]` = 官方文件或公告的搜尋結果；`[推論]` = 尚未實測的判斷；`[Unknown]` = 無法在本階段確認。

---

## 1. 本機環境盤點

**狀態：未完成（受阻）。**

本工作階段沒有連接使用者的 Windows 電腦，且帳號未開放遠端連線功能，因此無法讀取 Windows、Chrome、Firefox、Node、.NET、Git、Docker 的實際版本。這一項不得視為已盤點。

替代方案：已提供 `tools/phase0-inventory.ps1`。它只讀取資訊，唯一的寫入是在專案目錄 `reports/` 下產生一份文字報告。此腳本**尚未在任何 Windows 上執行過**，請先閱讀內容再決定是否執行。

雲端容器內的工具（僅供本次研究使用，與使用者主機無關）：Node 22.23.5、npm 10.9.9、Python 3.13.18、uv 0.11.32、Docker 29.9.3、git 2.43.0、Playwright Chromium（build 1243）；無 .NET SDK。

---

## 2. 上游現況（已鎖定 commit）

| 來源 | commit | 時間 | 授權 | 備註 |
|---|---|---|---|---|
| `gorhill/uBlock` master | `5f4b98cf0e1ee7c27a10df7f8c6052c9d26c59e2` | 2026-12-20 | GPL-3.0 | `dist/version` = 1.78.0 |
| `uBlockOrigin/uBOL-home` main | `32e3929da4f665833fec829317a60cfc5e92086c` | 2026-12-18 | GPL-3.0 | 內含預建 `chromium/`，版本 2026.1218.1630；submodule `uBlock` 指向 `5144e9af…` |
| `uBlockOrigin/uAssets` master | `fb4dcb7bca4f227bc0f46d47a95f299d2d842104` | 僅 ls-remote | 未讀取 LICENSE | 未 clone |
| `easylist/easylist` HEAD | `b3a0d41a8e14724afbc90107ddf22ad13a77ace8` | 僅 ls-remote | 未讀取 | 未 clone |

機器可讀版本見 `upstream.lock.json`。

### 2.1 關鍵發現：uBOL 已遠超交接文件的假設 `[原始碼]`

交接文件把 Picker、Zapper、Strict blocking、My Filters、自訂清單都當成「需要移植」。實際讀取 `platform/mv3/extension/` 後，官方 uBOL 2026.1218 已內建：

- Element Picker、Zapper、Unpicker（`picker-ui.html`、`zapper-ui.html`、`unpicker-ui.html`）
- Strict blocking（`strictblock.html`，每個 ruleset 有獨立 strictblock 規則）
- 自訂過濾規則編輯器與自訂 DNR 規則編輯器（`filter-editor.js`、`rw-dnr-editor.js`）
- **執行期匯入外部清單**（`imported-lists.js`）：在 offscreen document 內用 uBO 的 parser 編譯，寫入 dynamic DNR 規則，scriptlet 透過 `chrome.userScripts` 註冊，並以 alarm 排程更新
- Popup 阻擋（`prevent-popup.js`）、urlskip、備份還原、managed storage
- Matched rules 檢視（依賴 `onRuleMatchedDebug`，只有 unpacked 安裝可用）

manifest 權限：`activeTab, alarms, declarativeNetRequest, offscreen, scripting, storage, unlimitedStorage, userScripts` + `<all_urls>`；`minimum_chrome_version` 128。**沒有** `webRequest`、`nativeMessaging`、`proxy`。

預建套件的規則量：57 個 ruleset，靜態 DNR 規則共 71,665 條；預設啟用 6 個 ruleset 共 19,455 條。

**影響**：Phase 1 的工作量應從「移植 UI」改為「以 patch 疊加在官方 uBOL 上」。真正的缺口縮小為第 4 節所列項目。

### 2.2 uBO 引擎 `[原始碼]`

- `tools/make-nodejs.sh` 產出可在 Node 執行的引擎組合，包含 `static-net-filtering.js`（SNFE，6,132 行）、`static-dnr-filtering.js`（官方 SNFE→DNR 轉換器，`dnrRulesetFromRawLists`）、`dynamic-net-filtering.js`、`url-net-filtering.js`、`static-filtering-parser.js`。
- npm 套件 `@gorhill/ubo-core` 0.1.30（GPL-3.0-or-later，Node ≥18，無外部依賴）只公開 SNFE。
- `cosmetic-filtering.js`、`scriptlet-filtering.js`、`html-filtering.js`、`httpheader-filtering.js` **不在** Node 組合內，與擴充功能全域狀態耦合，需要另寫 adapter。
- CHANGELOG 最新段落有「Drop WASM support」與「Add ability to create multiple instances of static network filtering engine」。但 `src/js/wasm/*.wasm` 檔案仍在樹中，`make-nodejs.sh` 仍會複製。WASM 是否仍被載入 `[Unknown]`，需在 Phase 0b 建置時確認。ARCHITECTURE.md 的「JS/WASM 引擎」敘述待修正。
- 上游要求 Node ≥22、npm ≥11（`package.json` engines）。建置腳本假設 Linux + bash。

### 2.3 官方資產索引 `[原始碼]`

`assets/assets.json` 共 74 項。預設啟用的過濾清單：uBlock filters（Ads / Badware / Privacy / Unbreak / Quick fixes）、EasyList、EasyPrivacy、Online Malicious URL Blocklist、Peter Lowe。中文適用清單為 `CHN-0`（AdGuard Chinese，標記 cn/tw，預設關閉）；索引中沒有獨立的繁體中文清單。

---

## 3. Chrome 現況與 API 限制

| 項目 | 現況 | 等級 |
|---|---|---|
| Chrome 穩定版 | 159.0.8154.x（2026-12-17 更新）；160 early stable 推出中，預定 2027-01-05 全面釋出 | `[文件]` 新聞來源，非官方部落格原文 |
| MV2 | Chrome Web Store 已於 2026-08-31 清除所有 MV2 擴充；`ExtensionManifestV2Availability` 政策據報於 Chrome 150–151 移除 | `[文件]` 確切版本未確認 |
| `--load-extension` | Chrome 137 起品牌版 Chrome 不再支援；Chromium 與 Chrome for Testing 仍支援 | `[文件]` |
| Unpacked 擴充 | Chrome 133/134 起需開啟 Developer mode 才會啟用 | `[文件]` |
| `chrome.userScripts` | Chrome 138 起改為每個擴充功能各自的「Allow User Scripts」開關，新安裝預設關閉 | `[文件]` |
| Native Messaging（Windows） | 必須有 `HKCU` 或 `HKLM` 下 `Software\Google\Chrome\NativeMessagingHosts\<name>` 登錄機碼；`allowed_origins` 不可用萬用字元 | `[文件]` |
| DNR 配額 | 靜態保證 30,000 條；safe dynamic 30,000（block/allow/allowAllRequests/upgradeScheme）；其他 dynamic 5,000；session 5,000；regex 每類 1,000 | `[文件]` |
| DNR 可啟用 ruleset 數、全域靜態上限 | 搜尋結果互相矛盾（10 / 50；全域上限未查到） | `[Unknown]`，Phase 0b 直接從瀏覽器讀取常數 |
| MV3 `webRequest` | 非阻塞觀察可用；阻塞僅限政策安裝 | `[推論]` 依既有知識，本次未重新查證 |
| 回應內容改寫 | Chrome 無 `filterResponseData`；HTML filtering / `replace=` 只能靠 proxy | `[推論]` |
| CNAME uncloaking | Chrome 無穩定版 `dns` API | `[推論]` |

---

## 4. 交接架構尚未考慮的限制

### 4.1 部署方式是最大的未決問題

不使用企業政策時，正式版 Chrome 只有兩條路：

**A. Unpacked + Developer mode**
- 不需商店審核，`onRuleMatchedDebug` 可用，可做出真正的 DNR 命中記錄。
- 需要在 manifest 加入固定 `key` 才能有穩定的 extension ID（Native Messaging 的 `allowed_origins` 需要）。
- 使用者必須在自己的 Chrome profile 手動開啟 Developer mode 並載入，這是對真實 profile 的寫入，需個別同意。
- Chrome 是否在每次啟動時顯示警告 `[Unknown]`。
- 靜態 ruleset 無法自動更新。假設 H1：常駐程式改寫磁碟上的 ruleset JSON 後由擴充呼叫 `runtime.reload()` 重新索引。**未驗證。**

**B. Chrome Web Store 上架**
- 自動更新、不需 Developer mode。
- 需開發者帳號（一次性註冊費，屬付費資源）、審核時程、政策風險；`onRuleMatchedDebug` 不可用。
- 靜態 ruleset 只能隨擴充版本更新。

自架 CRX 在 Windows 正式版 Chrome 是否可安裝，搜尋結果與我既有的理解不一致，列為 `[Unknown]`。

### 4.2 Shadow Engine 可以不需要常駐程式

uBO 的 SNFE 是純 JS，MV2 時代就在 Chrome 擴充內執行。Shadow Engine 可放在擴充功能自己的 offscreen document 或 service worker 內，搭配非阻塞 `webRequest` 取得 tabId / frameId / type / initiator。這樣 Logger 與差異報告完全不需要登錄檔變更。

風險：service worker 約 30 秒閒置即終止，引擎需從序列化快照快速還原；記憶體與啟動時間未測。

建議把 ROADMAP 的 Phase 3（Shadow Engine）移到 Phase 2（Windows 常駐）之前。

### 4.3 Proxy 不需要改系統代理，但 TLS 解密一定要動憑證信任

- `chrome.proxy` 在 MV3 可用，可只對該 Chrome profile 設定 PAC，不碰系統代理。限制：同時只有一個擴充能控制 proxy 設定，會與 VPN 類擴充衝突。
- HTTPS 解密需要 Chrome 信任本機根 CA。正式版 Chrome 在不用政策的前提下，只能把 CA 加入 Windows 使用者憑證存放區（會寫入 HKCU 並跳出系統確認視窗）。沒有無污染的等效替代方案；`--ignore-certificate-errors-spki-list` 只適用隔離測試 profile。
- DNR 已阻擋的請求不會到達 proxy；proxy 無法放行。
- WebRTC / UDP 流量不經 HTTP proxy。

### 4.4 Proxy 缺少分頁上下文的可能解法（假設 H2，未驗證）

用 DNR `modifyHeaders` 在請求上加標記 header：靜態規則依 `resourceTypes` 標記類型，session 規則依 `tabIds` 標記分頁，proxy 讀取後移除。前提是已解密 TLS。限制：session 規則上限 5,000；service worker 發出的請求 tabId 為 -1；WebSocket 是否套用未知。

### 4.5 常駐程式技術選型

交接文件建議 C#/.NET 管理服務 + Node 引擎。若引擎必須用 Node 執行，雙 runtime 增加打包體積與維護成本。建議先以單一 Node 程序（官方 win-x64 portable zip，固定版本與 SHA-256）完成 Native Messaging host，確認需要系統匣 UI 時再加 .NET 外殼。此項列為 ADR 候選，待確認。

### 4.6 其他

- 未簽章的 Windows 執行檔可能觸發 SmartScreen；程式碼簽章憑證是付費資源。
- 商標：不得使用「uBlock Origin」名稱與圖示暗示官方；需改名、換圖示、使用不同 extension ID。
- 上游建置腳本為 bash；Windows 原生建置不可行，需 Linux runner 或 Docker。
- GitHub Actions 的 Windows runner 在私有 repo 以 2 倍分鐘數計費；公開 repo 免費。專案為 GPL-3.0，建議公開 repo。

---

## 5. 授權盤點

| 元件 | 授權 | 來源 |
|---|---|---|
| uBO / uBOL 程式碼 | GPL-3.0（npm 套件標示 GPL-3.0-or-later） | `[原始碼]` `LICENSE.txt` |
| CodeMirror、css-tree、js-beautify | MIT | `[原始碼]` `src/lib/*/LICENSE` |
| hsluv | 有 LICENSE 檔，類型未細讀 | `[原始碼]` |
| punycode、regexanalyzer、lz4、diff、publicsuffixlist | 目錄內無獨立 LICENSE 檔 | `[Unknown]` 需逐檔查表頭 |
| uAssets、EasyList、EasyPrivacy、Peter Lowe、URLhaus、AdGuard Chinese 等清單 | 本次未讀取 | `[Unknown]` |
| mitmproxy、Node.js、.NET | 本次未查證 | `[Unknown]` |

結論：衍生擴充功能與內嵌引擎的常駐程式必須以 GPL-3.0 釋出並提供對應原始碼。57 個 ruleset 的清單授權需在 Phase 1 產生逐項清冊，公開散布前完成。

---

## 6. 隔離建置方案比較

| 方案 | 適用 | 主機寫入 | 評估 |
|---|---|---|---|
| GitHub Actions Linux runner | 上游建置（bash）、ruleset 產生、引擎單元測試、Chromium / Firefox headless 差異測試 | 無 | **首選**。需使用者提供或同意建立 repo |
| GitHub Actions Windows runner | Node portable 打包、（若採用）.NET self-contained、Chrome for Testing 上的 Native Messaging 測試（runner 內寫 HKCU 不影響使用者） | 無 | **首選**，Windows 原生驗證的唯一無污染途徑 |
| 既有 Docker | 本機重現 Linux 建置 | image / cache 佔用磁碟 | 次選；使用者主機是否有 Docker `[Unknown]` |
| 專案內 portable Node | 本機手動驗證 | 僅專案目錄 `.tools/`、`.cache/` | 僅在需要本機除錯時使用 |
| uv / venv | 若採用 mitmproxy 原型 | 僅專案目錄 | Phase 4 才需要 |
| 專案內 .NET SDK | 若採用 .NET 外殼 | .NET 可能寫入 `%USERPROFILE%\.dotnet`、NuGet 快取 | 不建議本機；改用 CI |

本機原則上只需要 Git 與瀏覽器。所有建置在 CI 完成，本機只下載 artifact。

---

## 7. 可重現流程設計

```
upstream.lock.json ──► CI: checkout 指定 commit（含 submodule）
                        ├─ apply patches/*.patch
                        ├─ make mv3-chromium（清單取自鎖定快照，不即時抓取）
                        ├─ 產出 extension ZIP + SHA-256 + SBOM + 授權清冊
                        ├─ 引擎單元測試（Node）
                        ├─ 差異測試（四組瀏覽器 × fixture）
                        └─ 上傳 artifact + 報告 JSON/CSV
```

- 上游同步：排程工作（需核准才啟用）以 `git ls-remote` 比對，開出更新 lock 檔的 PR；CI 通過後人工合併。前一版 lock 即回滾點。
- 清單快照：CI 下載後以內容 hash 存為 artifact，建置只讀快照，避免同一 commit 產出不同規則。上游建置預設會即時抓清單，需以 patch 或環境變數改為離線來源，可行性待 Phase 0b 確認。
- 第三方 action 固定 commit SHA；`permissions: contents: read`。

### 寫入位置與清理

| 位置 | 內容 | 清理 |
|---|---|---|
| `.tools/` | portable Node 等 | 刪除目錄 |
| `.cache/` | npm / uv 快取 | 刪除目錄 |
| `.work/`、`.tmp/` | 建置中間產物 | 刪除目錄 |
| `.profiles/` | 測試用瀏覽器 profile | 刪除目錄 |
| `artifacts/`、`dist/`、`reports/` | 產物與報告 | 視需要保留 |

清理腳本只刪除上列路徑。Phase 0 階段使用者主機寫入為零（除非執行盤點腳本，會寫一個報告檔）。

---

## 8. 差異測試設計

四組：A = Firefox + 官方 uBO 1.78.0；B = Chrome for Testing + 官方 uBOL；C = Chrome for Testing + Hybrid；D = 無過濾器。

- **黑箱**：本機 fixture 伺服器記錄實際收到的請求。A/B/C 各自與 D 比較，得出每個請求是否被阻擋、重導或改寫；再比較 DOM 狀態（元素是否隱藏、scriptlet 是否生效）。不依賴各擴充功能的內部記錄。
- **白箱**：以相同 commit 的 SNFE 在 Node 內對同一批請求計算預期決策，作為 A 組的交叉驗證。
- **輸出**：每個測試案例一列，含 action 類別、四組結果、分類（一致 / 漏擋 / 誤擋 / 其他差異 / 未知）、證據檔路徑。依 action 分層統計，未知不計入通過。
- **限制**：自動化只能用 Chrome for Testing 或 Chromium，不是品牌版 Chrome。正式版 Chrome 的驗證需在使用者同意後以獨立 `--user-data-dir` 手動進行。Firefox 自動載入擴充的方式（geckodriver 暫時安裝）待驗證。

---

## 9. 實作計畫（待確認）

### Phase 0b：最小建置驗證（確認後才執行）
1. 使用者執行 `tools/phase0-inventory.ps1` 並回傳報告（或同意跳過）。
2. 決定 repo 與 CI（見第 10 節決策 1）。
3. 在 Linux CI 上以鎖定 commit 原樣建置官方 uBOL，與官方預建版比對檔案差異。
4. 在 Chromium 載入建置產物，讀取 DNR 常數實際值，解決第 3 節的 Unknown。
5. 建立 fixture 伺服器與四組瀏覽器啟動骨架，各跑一個冒煙案例。
6. 驗證 Node 引擎組合可載入清單並回傳決策；確認 WASM 狀態。

產出：CI run ID、artifact SHA-256、更新後的三份追蹤文件。

### Phase 1：Hybrid 擴充基礎
以 patch 疊加官方 uBOL：改名與圖示、固定 `key`、加入 `webRequest` 權限。不改動過濾行為，先確保與 B 組結果一致。

### Phase 2（原 Phase 3）：擴充內 Shadow Engine + Logger
在 offscreen document 載入 SNFE，接收 `webRequest` 事件，輸出與 DNR 實際結果的差異。產出規則覆蓋報告，以數據決定後續缺口的優先順序。

### Phase 3（原 Phase 2）：Windows 常駐程式
先提交 Native Messaging 的 HKCU 註冊提案（必要性、替代方案、最小範圍、影響、復原）供核准。CI 的 Windows runner 上先行驗證。

### Phase 4 之後
依 ROADMAP 原順序。Proxy 原型僅在隔離 profile 與 CI 進行。

---

## 10. 需要使用者決定的事項

1. **Repo 與 CI**：是否同意由您建立（或授權我建立）一個 GitHub repo 來跑 Actions？建議公開 repo（GPL 專案，Actions 免費）。
2. **部署路線**：先以 Unpacked + Developer mode 為目標（4.1 的 A），還是以上架 Chrome Web Store 為目標（B）？建議先 A，因為不需付費且除錯能力較強。
3. **常駐程式選型**：是否同意先用單一 Node 程序，暫緩 .NET（4.5）？
4. **階段順序**：是否同意把 Shadow Engine 提前到常駐程式之前（4.2）？
5. **本機盤點**：是否願意執行盤點腳本？若所有建置都在 CI 進行，本機盤點可延後到需要本機驗證時。

---

## 來源

- [Chrome 穩定版 159 安全更新（eSecurityPlanet）](https://www.esecurityplanet.com/threats/news-chrome-security-update-december-17-2026/)
- [Chrome 160 early stable（ghacks）](https://www.ghacks.net/de/2026/12/10/google-chrome-160-rollout-neuerungen/)
- [Manifest V2 support timeline](https://developer.chrome.com/docs/extensions/develop/migrate/mv2-deprecation-timeline?hl=en)
- [Chrome Web Store 清除 MV2（ghacks）](https://www.ghacks.net/2026/09/01/manifest-v2-is-dead-as-chrome-web-store-permanently-purges-legacy-extensions/)
- [PSA: Removing `--load-extension` flag in Chrome branded builds](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY)
- [PSA: Restricting unpacked extensions to developer mode](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/cTdMVtxxooY)
- [Enabling chrome.userScripts in Chrome Extensions is changing](https://developer.chrome.com/blog/chrome-userscript)
- [Native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging?hl=en)
- [Improvements to content filtering in Manifest V3](https://developer.chrome.com/blog/improvements-to-content-filtering-in-manifest-v3.md.txt)
- [GUARANTEED_MINIMUM_STATIC_RULES（MDN）](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest/GUARANTEED_MINIMUM_STATIC_RULES)
