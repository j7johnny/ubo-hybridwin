# 功能差異追蹤
參考 Firefox + 官方穩定 uBO，同時對照 Chrome + 官方 uBOL；區分 Firefox 專屬能力及歷史 Chrome uBO 能力。下列全部未測試，非完成狀態。

| ID | 功能 | 優先級 | 狀態 | 主要風險 |
|---|---|---|---|---|
| F01 | 靜態網路規則及例外 | P0 | 未測試 | DNR 語意/配額 |
| F02 | 清單同步、自訂訂閱、My Filters | P0 | 未測試 | 更新配額/版本一致 |
| F03 | Cosmetic/Picker/Trusted Sites | P0 | 未測試 | 注入/例外 |
| F04 | Popup/Dashboard/Zapper/匯入匯出 | P1 | 未測試 | UI/API 差異 |
| F05 | Procedural/Scriptlet | P1 | 未測試 | 注入時機與執行世界 |
| F06 | My Rules/動態防火牆 | P1 | 未測試 | noop 與優先權 |
| F07 | Logger/分頁/frame 上下文 | P1 | 未測試 | 可觀測性 |
| F08 | Strict blocking/popup/popunder | P1 | 未測試 | Chrome API |
| F09 | HTML/header/CSP/redirect/媒體 | P2 | 未測試 | TLS/快取 |
| F10 | CNAME/IP/DNS | P2 | 未測試 | DNS 上下文 |
| F11 | WebRTC/Service Worker/快取 | P2 | 未測試 | 瀏覽器差異 |
| F12 | 任意同步網路攔截 | P1 | 已知架構限制，待確認 | 一般 MV3 無 blocking API |

每項後續記錄上游版本、測試 ID、預期/實際結果、原因、證據路徑、剩餘限制。狀態：未測試、通過、部分相容、不支援、未知、回歸。另輸出 machine-readable JSON/CSV。未知不可計為通過。對每種決策分別統計一致、漏擋、誤擋、其他差異、未知及可觀測率。

## 2026-12-21 Phase 0 原始碼觀察（非測試結果）

以下僅為閱讀上游原始碼所見，狀態欄維持「未測試」。上游版本：uBO `5f4b98cf`（1.78.0），uBOL 預建版 2026.1218.1630。

| ID | 官方 uBOL 原始碼中已存在的對應 | 推測剩餘缺口（待測） |
|---|---|---|
| F01 | 57 個靜態 ruleset，共 71,665 條 DNR 規則；預設啟用 19,455 條 | 被拒絕或降級的規則；DNR 配額 |
| F02 | 執行期匯入清單（`imported-lists.js`）、自訂規則編輯器 | 內建 ruleset 只隨擴充版本更新；dynamic 配額 |
| F03 | Picker / Unpicker、cosmetic 注入腳本、filtering mode per site | 與 uBO Trusted Sites 語意差異 |
| F04 | Popup、Dashboard（settings / rulesets / filters / develop / about）、Zapper、備份還原 | uBO 版 Dashboard 分頁（My Rules、Support 等）不存在 |
| F05 | procedural cosmetic、scriptlet（含 `userScripts` 路徑） | 需使用者開啟 Allow User Scripts；注入時機 |
| F06 | 未見動態防火牆矩陣 | 整項 |
| F07 | `matched-rules`（依賴 `onRuleMatchedDebug`，僅 unpacked） | 無 `webRequest` 權限，無完整 logger |
| F08 | `strictblock.html`、`prevent-popup.js` | popunder；與 uBO 行為差異 |
| F09 | redirect 資源、`modifyHeaders`（由轉換器產生） | HTML filtering、`replace=` 無對應 API |
| F10 | 未見 | 整項；Chrome 無穩定 `dns` API（推論） |
| F11 | 未檢視 | Unknown |
| F12 | 不適用 | 架構限制維持 |

機器可讀輸出（JSON/CSV）尚未建立，待 Phase 0b 有首批測試資料時一併產生。

## 2026-12-21 Phase 0b 實測（Chromium 158 headless，Linux；非品牌版 Chrome）

狀態欄仍為「未測試」，因為 Hybrid 擴充（C 組）尚不存在。以下是對平台能力與官方 uBOL（B 組）的實測，證據見 `reports/`。

| ID | 實測項目 | 結果 | 證據 |
|---|---|---|---|
| F01 | 官方 uBOL 對 8 個網路案例 vs. SNFE oracle | 6 一致、2 未知、0 漏擋、0 誤擋（樣本極小，不構成比例） | `reports/diff/diff.json` |
| F01 | DNR 配額 | 靜態保證 30,000；可啟用 ruleset 50；空環境可用靜態規則 329,999 | `reports/probe.json` |
| F05 | `chrome.userScripts` | 新安裝時為 `undefined`，需手動開啟 | `reports/probe.json` |
| F07 | 非阻塞 `webRequest` 上下文 | 可取得 tabId / frameId / documentId / frameType；被 DNR 阻擋者亦可觀察 | `reports/probe.json` |
| F07 | `onRuleMatchedDebug` | unpacked 可用，回報 ruleId 與 rulesetId | `reports/probe.json` |
| F09 | `webRequest.filterResponseData` | 不存在 | `reports/probe.json` |
| F10 | `chrome.dns` | 不存在 | `reports/probe.json` |
| F12 | 阻塞式 `webRequest` listener | 可註冊但無效果。確認為架構限制 | `reports/probe.json` |
| — | 上游 SNFE 在 service worker 內執行 | 可行（130,715 條規則，還原 34 ms） | `reports/probe.json` |

機器可讀輸出：`reports/diff/diff.json`、`reports/diff/diff.csv`。

## 2026-12-21 Phase 0c 實測（CI：Chrome for Testing 159.0.8154.112、Firefox 161/162 + uBO 1.78.0）

C 組（Hybrid）尚不存在，狀態欄仍為「未測試」。以下為參考組 A 與對照組 B 的量測，證據：CI run 50822390377，說明見 `docs/PHASE0C-REPORT.md`。

| ID | 測試 | A（Firefox + uBO） | B（Chrome + uBOL） | A 與 B |
|---|---|---|---|---|
| F01 | DIFF-02 network，12 案例 | 12 與 oracle 一致 | 12 與 oracle 一致 | 12 相同、0 不同、0 未知 |
| F03 | DIFF-02 cosmetic，4 案例（3 個通用規則 + 1 個對照） | 3 隱藏、1 可見 | 4 可見 | 1 相同、3 不同、0 未知 |

- F03 的 3 個差異是目前唯一量測到的 uBO / uBOL 行為差異：uBOL 在新安裝的預設設定下未隱藏 EasyList 通用 cosmetic 規則對應的元素。
- 樣本 16 個案例，不構成比例。Scriptlet、redirect、removeparam、CSP、動態規則等類別尚無案例。

## 2026-12-21 Phase 1 實測：C 組（Hybrid 0.1.0）首次量測

環境：Chrome for Testing 159.0.8154.112；CI run 50831892941；兩個 runner 結果相同。狀態以這 16 個案例為限。

| ID | 功能 | 狀態（僅就已測案例） | 測試 | C 與 A（Firefox uBO） | C 與 B（uBOL） |
|---|---|---|---|---|---|
| F01 | 靜態網路規則 | 部分相容：已測案例一致，未測類別多 | DIFF-02 network（12） | 12 相同 | 12 相同 |
| F03 | Cosmetic | 部分相容：通用規則不一致 | DIFF-02 cosmetic（4） | 1 相同、3 不同 | 4 相同 |
| F04 | Popup／Dashboard | 未測試（僅確認頁面可開啟且無錯誤） | HYB-SMOKE-01 | — | — |
| 其餘 | F02、F05–F12 | 未測試 | — | — | — |

- F03 的 3 個差異：Hybrid 與 uBOL 相同，在預設的 Optimal 模式下未隱藏通用 cosmetic 規則對應的元素；uBO 會隱藏。Dashboard 的模式說明寫明 Complete 模式才包含 generic 過濾，但尚未切換模式實測。
- 未知數：0（16 個案例全部可判定）。

## 2026-12-22 Phase 2 實測：C 組為 Hybrid 0.2.0

環境：Chrome for Testing 159.0.8154.112；CI run 50947507586；兩個 runner 結果相同。

| ID | 功能 | 狀態（僅就已測案例） | 測試 | C 與 A（Firefox uBO） | C 與 B（uBOL） | 未知 |
|---|---|---|---|---|---|---|
| F01 | 靜態網路規則 | 部分相容 | DIFF-02 network（14） | 13 相同、1 不同 | 14 相同 | 0 |
| F03 | Cosmetic | 部分相容 | DIFF-02 cosmetic（4） | 1 相同、3 不同 | 4 相同 | 0 |
| F07 | Logger／上下文 | 部分相容：新增診斷記錄（網路請求、分頁與框架編號、DNR 規則歸屬）；非 uBO Logger 的完整功能 | HYB-SHADOW-01（20 項） | 不適用 | uBOL 無對應功能 | — |

已確認的缺口（均有三方或兩方證據）：

| 缺口 | 案例 | 原因 | 影響範圍的靜態估計 |
|---|---|---|---|
| 實體網域條件（`domain=name.*`） | NET-013 | DNR 無法表示任意頂級網域的 initiator | 預設 ruleset 中 94 條規則、326 個條件被丟棄（轉換器回報） |
| 通用 cosmetic 規則 | COS-001–003 | 預設 Optimal 模式不套用（未切換模式實測） | 未估計 |

Shadow Engine 在 fixture 上的分類（18 個請求）：`agree-block` 8、`agree-allow` 9、`dnr-missed` 1、`dnr-extra` 0、`unknown` 0。樣本為人工挑選的案例，不代表真實網站上的比例。

## 2026-12-22 Phase 3 實測：C 組為 Hybrid 0.3.0

環境：Chrome for Testing 159.0.8154.112；CI run 50953404798；兩個 runner 結果相同（首次造訪量測除外）。

| ID | 功能 | 狀態（僅就已測案例） | 測試 | C 與 A（Firefox uBO） | B 與 A（官方 uBOL） | 未知 |
|---|---|---|---|---|---|---|
| F01 | 靜態網路規則 | 部分相容：已測 15 案例一致；實體網域規則首次造訪不保證 | DIFF-02 network（15） | 15 相同、0 不同 | 13 相同、2 不同 | 0 |
| F03 | Cosmetic | 部分相容：已測 4 案例一致（預設 Complete 模式） | DIFF-02 cosmetic（4） | 4 相同、0 不同 | 1 相同、3 不同 | 0 |
| F12 | 同步攔截 | 不支援（架構限制）。具體表現：實體網域規則首次造訪的競速 | HYB-ENTITY-01 量測 | — | — | — |

缺口狀態更新：

| 缺口 | Phase 2 | Phase 3 | 剩餘 |
|---|---|---|---|
| 實體網域條件（正向） | 未處理 | 已處理：424 條規則 → 362 個範本 | 首次造訪競速；20 個 redirect／regex 範本略過 |
| 實體網域條件（否定） | 未發現 | 已發現，未處理 | 196 條規則（193 條在挪威語清單） |
| 通用 cosmetic 規則 | 未處理 | 已處理：預設 Complete 模式 | 效能影響未量測 |

仍無測試案例的類別：F02、F04（僅開啟頁面）、F05、F06、F08、F09、F10、F11。

## 2026-12-23：C 組為 Hybrid 0.4.0

機器可讀版本：`parity/status.json`、`parity/status.csv`（以該檔為準，本節為摘要）。環境：Chrome for Testing 159.0.8154.112、Google Chrome 159.0.8154.59（Windows）、Firefox 161／162 + uBO 1.78.0；CI run 51362760061。

差異測試 34 個案例（兩個 runner 相同）：

| 類別 | 案例 | C 與 A | B 與 A | 未知 |
|---|---|---|---|---|
| network | 18 | 18 相同 | 16 相同、2 不同 | 0 |
| navigation | 2 | 2 相同 | 1 相同、1 不同 | 0 |
| network-url | 1 | 1 相同 | 1 相同 | 0 |
| cosmetic | 6 | 6 相同 | 3 相同、3 不同 | 0 |
| eval | 7 | 5 相同、2 不同 | 4 相同、3 不同 | 0 |

C 與 A 的 2 個差異：EVAL-004（HTML filtering，平台限制）、EVAL-003（CSP 規則在 Firefox uBO 未生效，原因不明）。

真實網站（56 個首頁，有效約 45 個）：DNR 與完整引擎對靜態網路規則的判定一致，漏擋 0、多擋 0、未知 0（約 13,400 個請求）。

| ID | 狀態變化 |
|---|---|
| F06 | 未測試 → 部分相容（動態過濾的文字規則；5,088 樣本與上游引擎 0 差異） |
| F08 | 未測試 → 部分相容（嚴格封鎖 2 案例；修正 `$~doc` 誤擋） |
| F09 | 未測試 → 部分相容（CSP、重導資源、removeparam 各有案例；HTML filtering 不可行） |
| F05 | 未測試 → 部分相容（2 種 scriptlet） |

樣本皆為人工設計或固定清單，不構成整體相容度比例。

## 2026-12-24：Hybrid 0.5.0（成品）

以 `parity/status.json` 為準。環境：Google Chrome 159.0.8154.59（Windows）、Chrome for Testing 159.0.8154.112、Firefox 161／162 + uBO 1.78.2、官方 uBO Lite 2026.1223.54；CI run 51502800545、51501205805。

- 差異測試（上游基準推進後）：C 與 A 仍為 32 相同、2 不同、0 未知（34 個案例）；B 與 A 為 25 相同、9 不同。
- YouTube（YT-01，`docs/YOUTUBE-REPORT.md`）：可播放影片 4 次造訪、搜尋與首頁 6 次造訪，C、B、A 三組結果相同（無廣告、正常播放、廣告版位 0）；Hybrid 的網路層判定與完整引擎一致（漏擋 0、多擋 0）。樣本極小，且未登入、資料中心 IP。
- F02（清單更新）：未測試 → 部分相容。機制為「CI 建置新版 → 常駐程式套用 → 擴充功能重新載入」，在 Windows 上端到端驗證；不是 uBO 的逐清單自動更新。
- 新增 P01（Windows 套件）：部分相容——CI 驗證完成，使用者主機尚未實測。

## 2026-12-25：Hybrid 0.5.1–0.5.3

以 `parity/status.json` 為準。環境：Google Chrome 159.0.8154.59（Windows runner）、Chrome for Testing 159、Chromium 158（雲端容器，含一次有畫面的執行）、Firefox + uBO 1.78.2、官方 uBO Lite 2026.1223.54。

- F04（介面）：彈出面板、Dashboard 各分頁改用原版 uBO 的頁面（`docs/UI-PORT.md`）。HYB-POPUP-01 23 項（有畫面時 24 項）、HYB-SWITCH-01 30 項、HYB-DASH-01 40 項、HYB-UNIT-01 12 項，全數通過。仍為「部分相容」：沒有記錄器；大型媒體沒有點擊後載入；無對應的設定隱藏。
- F06（動態過濾）：每個網站的五個開關加入（字型、大型媒體、JavaScript、彈出視窗、外觀過濾），另有 CSP 報告開關。信任的網站不受 Hybrid 任何規則影響（實測 6/6、5/5）。
- F02（清單更新）：新增「即時清單」——擴充功能自己每 12 小時向官方位址取得 quick fixes 並編譯（HYB-LIVE-01 14 項；真實位址在 Windows Google Chrome 159 上取得 94 條網路規則、接受 70 條）。其餘官方清單仍只隨新版本更新。
- YouTube（第三輪，run 51651185208）：可播放影片 2 次造訪、搜尋與首頁 6 次造訪 × 2 種瀏覽器；未裝擴充功能有廣告，官方 uBO Lite、Hybrid、Hybrid＋即時清單、Firefox uBO 皆無，內容正常播放。樣本限制同前（1 部可播放影片）。
- P01（Windows 套件）：使用者已安裝 0.5.0 並看到系統匣圖示。兩次獨立審查後修正了更新中途失敗的復原、註冊歸屬、上層機碼記帳等問題，並在 Windows runner 上以新增的測試驗證（更新時檔案被鎖住、安裝兩次、另一份的註冊、搬移後的殘留、`data\` 內有連結）。
- 差異測試（34 個案例）：C 與 A 仍為 32 相同、2 不同、0 未知。

未驗證：使用者主機上的實際版面與行為；記憶體用量；長期使用下即時清單的效果。

## 2026-12-25：Hybrid 0.5.4

- F07（記錄／診斷）：新增原版記錄器頁面，只含網路請求（HYB-LOG-01 16 項，Windows Google Chrome 159 與 Linux Google Chrome 158 皆通過）。規則文字為引擎對同一請求的重新判定（與實際結果一致時才顯示）。外觀過濾、scriptlet、DOM 檢視器不在其中。仍為「部分相容」。
- F04（介面）：原版介面中仍缺的只剩「支援」分頁與雲端儲存。
- 其餘項目與 0.5.3 相同。

未驗證：使用者主機上的實際版面與行為；記憶體用量（記錄器開啟時引擎常駐於背景，未量測）。

## 2026-12-25：Hybrid 0.5.5

- F06（動態過濾）：網址規則加入。block／allow 與原版的判定一致（HYB-UNIT-01 以亂數規則集比對 9 萬多個組合；HYB-URL-01 26 項在瀏覽器中以實際請求比對）。noop 不支援。仍為「部分相容」。
- F04（介面）：快速鍵、右鍵選單（兩項）、兩個瀏覽器隱私設定加入；「停用外觀過濾」涵蓋使用者指令碼送出的外觀規則。剩餘差異列於 `parity/status.json`。
- F07（記錄器）：網址規則對話框；無分頁的請求；清單連結改為說明頁；列出符合的外觀規則（一般規則，載入後檢查兩次）。HYB-LOG-01 21 項。
- 其餘與 0.5.4 相同。差異測試案例未變動（未重新執行以外的新比較）。

- 記憶體（HYB-MEM-01，Linux Chromium 158，測試頁）：擴充功能行程的私有記憶體，官方 uBO Lite 約 35–37 MB、Hybrid 約 50–60 MB、記錄器開啟時約 115–120 MB、關閉後約 55–60 MB（兩個 Linux 環境）；Windows Google Chrome 159 只有 heap：1.0 對 3.4 MB。細節與限制見 `PROGRESS.md`。

未驗證：使用者主機上的實際行為（含新增權限後擴充功能是否維持啟用）；Windows 上的 Chrome 與實際瀏覽下的記憶體用量。

## 2026-12-25：Hybrid 0.5.6

- F04（介面）：右鍵選單加入「訂閱過濾清單…」（HYB-CMD-01 28 項）。其餘與 0.5.5 相同。


## 2026-12-25：Hybrid 0.5.7

參照：Firefox 161 + uBlock Origin 1.78.2；對照：Chromium／Google Chrome 158–159 + uBO Lite 2026.1223.54。

- F08（彈出視窗、popunder）：原本「未測試」。差異測試新增 6 案，Hybrid 與參照 6/6 一致；官方 uBO Lite 5/6（不處理 popunder）。
  - 過程中量到 Hybrid 一度比參照多關一種情況（PU-001），原因是照上游程式碼的原意實作了一個在參照版本中實際不生效的條件；已移除（D43）。
  - 規則表與上游引擎逐案比對：14,100 個組合一致。清單中 29 條 `$popunder` 規則有 1 條無法表示。
- F11（Service worker、快取、WebRTC）：原本「未測試」，改為「部分相容」。worker 與 service worker 的請求會被過濾（HYB-MISC-01）；規則對快取中的資源在下次載入時生效；同一份文件內已載入的資源不受新規則影響（已記錄為限制）；WebRTC 在桌面版上游沒有對應功能。這些案例**沒有**與參照比較。
- F03（外觀過濾、元素選擇器、信任的網站）：
  - 元素選擇器首次有測試（HYB-PICK-01，9 項）。
  - 信任的網站：在 Linux（本機 Chromium 158 與 runner 的 Google Chrome 158）量到官方 uBO Lite 的信任規則在 30 次造訪中有 3–6 次仍讓清單規則擋下請求；Hybrid 0.5.7 加一條規則後 30/30 未被過濾（D46）。Windows runner（Chrome／Chromium 159）上官方版本兩次都是 30/30，競速沒有出現，所以在 Windows 上這項修正的效果沒有被量到，只能說沒有變差。
  - 「完全」模式的成本（HYB-COST-01，單一測試頁，頁面主執行緒時間）：

    | 環境 | 無擴充功能 | uBO Lite 最佳化 | uBO Lite 完全 | Hybrid 最佳化 | Hybrid 完全 |
    |---|---|---|---|---|---|
    | Linux Chromium 159 | 136 ms | 167 | 223 | 164 | 221 |
    | Linux Google Chrome 158 | 142 | 169 | 223 | 171 | 228 |
    | Windows Google Chrome 159 | 87 | 104 | 140 | 106 | 133 |
    | Windows Chromium 159 | 150 | 175 | 229 | 174 | 229 |

    （CI run 51751339373；最終程式的 run 51756738298 數字相近。）結論只有兩點：「完全」比「最佳化」多約三成的主執行緒時間；Hybrid 與官方 uBO Lite 沒有可分辨的差距。不代表真實網站。
- F07（記錄器）：加入被關閉的彈出視窗與 popunder。
- 記憶體（HYB-MEM-01，run 51756738298）：首次有 Windows 的行程數字。Windows runner（Google Chrome 159／Chromium 159，private bytes）：官方 uBO Lite 45.4／48.3 MB，Hybrid 74.3／64.4 MB，記錄器開啟 125.4／131.8 MB，關閉後 67.7／72.4 MB。Linux Google Chrome 158（private）：34.9／59.8／114.4／55.3 MB。
- F05：更正過時的記載（使用者指令碼的路徑早已有測試）。
- F04：加入自我檢查（HYB-SELF-01）。「支援」分頁不移植的理由補上：原版的支援分頁會把回報送到 uBlock Origin 自己的追蹤系統，不適合非官方版本。
- F02：加入每日上游監看（只測試，不發布）。

未驗證（與先前相同）：使用者主機上的一切；真實網站上的彈出視窗與 popunder（測試用的是本機的測試頁與真實清單中的規則）。

- 0.5.7 已發布（run 51760955885）。最終程式在 Linux（Firefox 161）與 Windows（Firefox 162）的參照組上，POP／PU 六案 Hybrid 皆與參照一致；信任的網站 HYB-TRUST-01 在這一輪：Linux Chromium 159 官方 28/30、Hybrid 30/30。
- 「本機由清單重建」的研究（D47）不改變任何功能對等項目：它只說明清單更新可以怎麼送到使用者手上。
- F09（HTML 過濾等）：盤點了只有 proxy 做得到的規則——HTML 過濾 568 條、`replace=` 93 條、`ipaddress=` 117 條，合計佔清單的 0.17%，多數在 Chrome 上另有替代規則（`docs/STUDY-HTTPS-PROXY.md`）。狀態不變（partial）；這些是與參照之間確定存在、目前不打算補上的差異。
