# 2026-12-23 工作報告：Phase 3 後續、Phase 4 自動化驗證、Phase 5 原型

- 執行位置：GitHub Actions（`ubuntu-24.04`、`windows-2025`）＋雲端 Linux 容器。使用者 Windows 主機未連線、未寫入。
- 分支 `claude/overnight-1`。主要證據：run [51362760061](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51362760061)（核心測試）、[51301072733](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51301072733)（修正後的真實網站巡覽）、[51296124766](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51296124766)（修正前的巡覽）。數據讀自 job log 的 `SUMMARY` 行。
- 瀏覽器：Chrome for Testing 159.0.8154.112；runner 上安裝的品牌版 **Google Chrome 159.0.8154.59（Windows）**與 158.0.8127.88（Linux）；Firefox 161／162 + uBO 1.78.0。

## 1. 摘要

| 項目 | 結果 |
|---|---|
| Hybrid 在品牌版 Google Chrome（Windows）上執行 | **通過**：全部測試套件 |
| 真實網站（56 個公開首頁）上完整引擎與實際結果的差異 | 修正 Shadow Engine 後：約 13,450 個請求，**漏擋 0、多擋 0、未知 0** |
| Shadow Engine 的資料來源錯誤 | **已修正**（先前回報的 29 個「漏擋」是假的） |
| 動態過濾（My rules） | 新增。與上游引擎比對 5,088 個樣本，0 差異 |
| `$~doc` 規則造成的誤擋 | 發現並修正（官方 uBOL 也有此問題） |
| 假設 H1（改寫規則檔後 reload 會重新索引） | **成立**，含品牌版 Chrome |
| Native Messaging 往返（原型） | 通過，含 Windows 品牌版 Chrome |
| 系統匣圖示（原型） | 可用 Windows 內建的 .NET Framework 編譯並執行 |
| 清單授權查證 | 57 個中 36 相容、17 有條件、3 不明、1 不相容 |
| 使用者實機試用 | **仍未進行** |

產物版本 0.4.0。雜湊見 `docs/PHASE4-TRIAL.md` 與 CI log。

## 2. 品牌版 Chrome 上的驗證

品牌版 Chrome 137 起忽略 `--load-extension`。測試改由 DevTools 協定的 `Extensions.loadUnpacked` 載入擴充功能（需 `--enable-unsafe-extension-debugging`），因此 CI 可以直接使用 runner 上安裝的 Google Chrome。

在 Windows 的 Google Chrome 159.0.8154.59（`navigator.userAgentData` 的品牌含「Google Chrome」）上通過：冒煙 16 項、Shadow Engine 23 項、實體網域規則 14 項、動態過濾 2 套、reload 重新索引、Native Messaging 往返。

與使用者手動載入的差別：載入方式是協定而非 `chrome://extensions` 的按鈕；瀏覽器為 headless；設定檔是全新的。擴充功能本身與瀏覽器執行檔相同。

## 3. 真實網站巡覽

`tests/realsites/sites.json` 的 56 個公開首頁（台灣與國際各半），每站造訪兩次，Hybrid 開啟診斷。

| 執行 | 瀏覽器 | 請求數 | agree-block | agree-allow | dnr-missed | dnr-extra | unknown |
|---|---|---|---|---|---|---|---|
| 修正前 | Google Chrome 159（Windows） | 13,482 | 1,496 | 11,957 | 29 | 0 | 0 |
| 修正前 | Chrome for Testing 159（Linux） | 13,027 | 1,361 | 11,637 | 29 | 0 | 0 |
| 修正後 | Google Chrome 159（Windows） | 13,479 | 1,454 | 12,025 | **0** | 0 | 0 |
| 修正後 | Chrome for Testing 159（Linux） | 13,453 | 1,480 | 11,973 | **0** | 0 | 0 |

每個請求的引擎評估時間平均約 50–60 µs。

限制，必須一併閱讀：
- 56 個網站中約 11 個對資料中心 IP 或 headless 瀏覽器回應 401／403（例如 momoshop、ptt、books.com.tw、reuters、forbes、imdb），實際載入的是錯誤頁，請求很少。有效樣本約 45 個網站。
- 只造訪首頁、未登入、未互動（只捲動一次）。內頁、影片播放、登入後的行為都不在內。
- 比對範圍只有靜態網路規則的阻擋／放行。
- 「0 漏擋」的意思是：在這些頁面上，DNR 的結果與完整 uBO 引擎對同一份清單的判定一致。它不代表與 Firefox 上的 uBO 整體行為一致。

### 3.1 Shadow Engine 的錯誤與修正

第一次巡覽回報 29 個漏擋（`||piano.io^`、`||optimizely.com^`、`||rubiconproject.com^` 等）。追查後發現是 Shadow Engine 自己錯了：

- 上游建置為每個 ruleset 快取的清單文字，在展開 `!#include` 時已經用 uBOL 的前置處理環境裁剪過，留下不成對的 `!#if`／`!#endif`。
- 我再用 uBO 的環境裁剪一次，結果把大段內容（含 `||piano.io^$badfilter` 這類取消規則）誤刪。

修正：清單快照改存**原始清單**（每個檔案由伺服器送出的原樣），Shadow Engine 由原始清單以完整 uBO 環境編譯，使用上游自己的 `fetchList`。上游建置則透過 fetch shim 從同一份快照離線重播（`docs/DECISIONS.md` D16、D17）。

Phase 2 報告中 fixture 上的結果不受影響（那些案例恰好沒有踩到被誤刪的區段），但 Phase 2 的 Shadow Engine 在真實網站上會產生假的 `dnr-missed`，已在此更正。

## 4. 差異測試的新類別

案例由 19 個增為 34 個。兩個 runner 結果相同。

| 類別 | 案例數 | C（Hybrid）與 A（Firefox uBO） | B（官方 uBOL）與 A |
|---|---|---|---|
| network | 18 | 18 相同 | 16 相同、2 不同 |
| navigation | 2 | 2 相同 | 1 相同、1 不同 |
| network-url（removeparam） | 1 | 1 相同 | 1 相同 |
| cosmetic | 6 | 6 相同 | 3 相同、3 不同 |
| eval（scriptlet、CSP、HTML filtering、重導資源） | 7 | 5 相同、2 不同 | 4 相同、3 不同 |
| **合計** | **34** | **32 相同、2 不同、0 未知** | 25 相同、9 不同、0 未知 |

34 個是人工設計的案例，其中不少是專為已知缺口而設。**「34 個中 32 個相同」不是相容度比例。**

已知的差異與原因：

| 案例 | 內容 | A（uBO） | B（uBOL） | C（Hybrid） | 判斷 |
|---|---|---|---|---|---|
| EVAL-004 | HTML filtering：`jeuxvideo.com##^script:has-text(...)` | 行內腳本被移除 | 腳本執行 | 腳本執行 | 平台限制：Chrome 擴充功能不能改寫回應內容。需 Proxy |
| EVAL-003 | `||community.ipinfo.io^$csp=worker-src 'none'` | worker 仍執行 | worker 被擋 | worker 被擋 | Hybrid 與 uBOL 依規則擋下；Firefox 上的 uBO 沒擋，**原因未查明** |
| NAV-002／EVAL-001 | `||pahe.plus^$~doc` | 可導覽，scriptlet 生效 | 顯示「頁面已封鎖」 | 修正後同 A | uBOL 的誤擋，Hybrid 已修正（第 5 節） |

## 5. `$~doc` 誤擋

`||pahe.plus^$~doc` 明確排除文件，uBO 不會阻擋到該網站的導覽。上游的 DNR 轉換把 `~doc` 省略（DNR 規則沒有指定資源類型時本來就不含 `main_frame`），之後推導嚴格封鎖規則時就無法與一般的 `||host^` 區分，於是官方 uBOL 對該網站顯示「頁面已封鎖」。

- 規模：全部 57 個 ruleset 中只有 1 個主機名受影響（`pahe.plus`，在 uBlock filters）。
- 修正：`tools/fix-strictblock.mjs` 在建置時把這類主機名從嚴格封鎖清單移除（若另有一般規則封鎖同一主機則保留）。
- 這是本專案第一個刻意偏離上游產出的過濾資料。CI 會把同一修正套用到未修改建置的副本，要求兩者相同。

## 6. 動態過濾（My rules）

設定頁新增文字編輯器，接受 uBO 的動態過濾規則語法（`來源 目的地 類型 動作`）。

- 編譯方式：規則載入上游的 `DynamicHostRuleFiltering` 引擎，對規則能區分的每種組合（來源、目的地、第一／第三方、資源類型）詢問其判定，輸出 DNR 動態規則。`noop` 不輸出規則，交還靜態規則決定。
- 支援類型：`*`、`3p`、`3p-script`、`3p-frame`、`1p-script`、`image`、`inline-script`（以 CSP 回應標頭實作，與 uBO 使用的政策相同）。
- 不支援：開關（`no-scripting:` 等）、網址規則。輸入時會逐行回報。
- 沒有 Popup 的防火牆矩陣介面，只有文字編輯。

驗證：

| 測試 | 內容 | 結果 |
|---|---|---|
| HYB-DYN-01 | 11 組規則情境，5,088 個樣本；以瀏覽器的 `declarativeNetRequest.testMatchOutcome` 取得實際會套用的規則，與上游引擎的判定逐一比對 | 0 差異 |
| HYB-DYN-02 | 擴充功能內 14 項：封鎖第三方腳本、`noop` 交還靜態規則、`allow` 蓋過靜態封鎖、目的地 `noop`、`inline-script`、重啟後保留、診斷分類、信任網站、清空 | 通過 |

已知差異與限制：
- 第一／第三方由發起請求的框架判定（DNR 的行為），uBO 由分頁判定。對頂層文件發出的請求兩者相同；子框架內的請求可能不同。未量測。
- 信任網站（「不過濾」）：uBOL 的 allow-all 規則優先權較高，但 Chrome 對頁面最早期的請求套用它時有競速。實測在設為不過濾的網站上，約 1/40 的造訪仍有一個早期請求被擋（官方 uBOL 的靜態規則 0/40，Hybrid 靜態規則 1/40，樣本小）。

## 7. 其他完成項目

### 7.1 H1：清單可不經商店更新
改寫磁碟上的靜態 ruleset 檔案後，`chrome.runtime.reload()`、`chrome://extensions` 的重新載入、DevTools 協定的重新載入，都會讓瀏覽器索引新規則。已在 Chrome for Testing 159 與品牌版 Chrome 159（Windows）、158（Linux）驗證。先前的「未知」是因為測試設定檔沒有開啟開發人員模式，Chrome 在 reload 時會停用未封裝擴充功能。

意義：清單更新不需要重新安裝擴充功能，但需要有東西改寫檔案（常駐程式，或使用者手動替換資料夾）。流程尚未實作。

### 7.2 Native Messaging 與系統匣（原型，僅 CI）
- `native/host/host.mjs`：Node 寫的 host，只回應 `ping`／`info`，不寫磁碟、不開連接埠。
- 往返測試：Linux 以設定檔資料夾內的檔案註冊；Windows 在 runner 上寫入一個 HKCU 值並於結束時刪除（測試會檢查已刪除）。Windows 品牌版 Chrome 159：7/7 通過，單次呼叫約 60–80 ms（含啟動 host 程序）；Linux：6/6，約 25 ms。
- `native/tray/TrayIcon.cs`：只負責通知區域圖示。以 Windows 內建的 `csc.exe`（.NET Framework 4.8.1，Release 533509）編譯，產物 7,680 bytes，不需隨附 runtime。自我測試、`quit` 指令、父程序關閉時自動結束，三項皆通過。
- **未與擴充功能整合，未在使用者主機做任何註冊。** 註冊提案見 `docs/PROPOSAL-NATIVE-MESSAGING.md`，待核准。
- 未驗證：圖示在真實桌面上是否正確顯示（runner 沒有人看）；選單點擊。

### 7.3 清單授權
由獨立的研究代理逐一查證，結果在 `docs/LIST-LICENSES.md` 與 `licenses/list-licenses-verified.json`。這是對公開授權文字的閱讀，不是法律意見；部分網站無法連線，只能依次級來源。

- 相容 36、有條件相容 17（需署名、附授權文字等）、不明 3、不相容 1。
- 不相容：`pol-0`（CC BY-NC-SA 4.0）。不明：`pgl`（Peter Lowe，據稱為限制營利使用的 McRae GPL，未能在作者網站查證）、`bgr-0`、`pol-3`。
- `pgl` 是**預設啟用**的清單。
- 新增 `release` 建置設定檔，排除上述 4 個清單（53 個 ruleset）。`full` 設定檔維持全部，供自用。
- 產物內附 `LIST-LICENSES.md`，列出所含清單的授權與條件。
- 新增手動觸發的 `release.yml`（發布 release 設定檔為 prerelease）。**尚未執行**，等使用者決定。

### 7.4 文件
`ARCHITECTURE.md` 依實際架構改寫（原文保留於 `docs/ARCHITECTURE-original.md`）。

## 8. 真實網站上的三組比較

同一批首頁分別以「無擴充功能」「官方 uBOL」「Hybrid」各造訪一次，只統計三組都回應 200 的 38 個網站。每組只跑一次，廣告內容每次不同，數字只能看量級。

| 瀏覽器 | 組別 | 完成的請求 | 被擴充功能擋下 | 接觸的主機數（各站加總） | 載入時間中位數 |
|---|---|---|---|---|---|
| Chrome for Testing 159（Linux） | 無擴充 | 13,904 | 0 | 3,054 | 1,685 ms |
| | 官方 uBOL | 4,904 | 528 | 436 | 943 ms |
| | Hybrid | 4,937 | 538 | 435 | 815 ms |
| Google Chrome 159（Windows） | 無擴充 | 13,698 | 0 | 3,070 | 2,382 ms |
| | 官方 uBOL | 4,995 | 517 | 449 | 1,080 ms |
| | Hybrid | 5,018 | 532 | 450 | 1,185 ms |

- 兩者都讓完成的請求減少約 64%、接觸的主機減少約 86%。
- 在這些網站上 Hybrid 與官方 uBOL 沒有可辨識的差別，符合預期：Hybrid 的網路層新增功能（實體網域規則、動態過濾）在這批網站上沒有被觸發（已安裝實體規則的網站數為 0）。
- 載入時間是單次量測，不能據以比較兩個擴充功能的快慢。
- 「被擋下」只計入以 `ERR_BLOCKED_BY_CLIENT` 失敗的請求；被擋的腳本原本會再發出的請求不會出現，所以「完成的請求」的降幅遠大於「被擋下」的數量。

## 8b. 最終 CI 數字（run 51362760061）

| 測試 | Chrome for Testing 159（兩平台） | Google Chrome 159（Windows）／158（Linux） |
|---|---|---|
| HYB-SMOKE-01 | 16/16 | 16/16 |
| HYB-SHADOW-01 | 23/23 | 23/23 |
| HYB-ENTITY-01 | 14/14 | 14/14 |
| HYB-DYN-01 | 12/12，5,088 樣本 0 差異 | 同左 |
| HYB-DYN-02 | 14/14 | 14/14 |
| H1-RELOAD | 四種重新載入方式皆重新索引 | 同左 |
| NATIVE-01 | 未在此 job 執行 | Windows 7/7、Linux 6/6 |
| REAL-01 | 漏擋 0、多擋 0、未知 0 | 同左 |

信任網站檢查記錄的豁免次數：三個 job 為 5/5，一個為 4/5（第 6 節所述的競速）。

建置：兩次離線建置的 ZIP 雜湊相同；套用記錄在案的兩項變更後，過濾資料與未修改建置相同。此次執行之後另有一處文字修改（隱私說明），最終產物雜湊以合併後 `main` 的 CI 與 `docs/PHASE4-TRIAL.md` 為準。

## 9. 仍未完成

1. 使用者實機試用（`docs/PHASE4-TRIAL.md`）。CI 已涵蓋「能否在品牌版 Chrome 載入並運作」與「公開首頁上的差異」，尚未涵蓋：手動載入流程、有畫面的真實使用、登入後的網站、長時間使用。
2. EVAL-003 的原因。
3. 動態過濾的 Popup 矩陣介面；開關與網址規則。
4. 否定實體條件（196 條）；redirect／regex 類實體規則（20 個範本）。
5. 清單自動更新流程；常駐程式與擴充功能的整合；Proxy。
6. `pgl` 等 3 個不明授權需人工向作者網站確認。
7. 效能：記憶體占用、Complete 模式的成本仍未量測。
