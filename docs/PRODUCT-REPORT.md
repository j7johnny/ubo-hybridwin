# 2026-12-24 工作報告：YouTube 研究與成品（0.5.0）

- 使用者指示（2026-12-24）：以 `release` 設定檔發布 prerelease；核准 Native Messaging 提案；直接做成成品，在平常使用的 Chrome 設定檔長期實測；提供與官方 uBO Lite（Chrome）及 uBlock Origin（Firefox）人工對照的方式；製作成品前先研究 YouTube；移除必須盡可能乾淨。
- 執行位置：GitHub Actions 與雲端 Linux 容器。**使用者的 Windows 主機未連線、未寫入**；登錄檔的寫入與刪除只發生在 GitHub 的拋棄式 Windows runner 上。
- 分支 `claude/product-1`（及用於平行執行 CI 的 `claude/product-2`）。主要 run：[51501205805](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51501205805)（YouTube）、[51502800545](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51502800545)（全部測試＋Windows 套件）。發布的 run 與雜湊見第 6 節。

## 1. 摘要

| 項目 | 結果 |
|---|---|
| YouTube 研究 | 完成。可測範圍內 Hybrid ＝ 官方 uBO Lite ＝ Firefox uBO；可測範圍很窄。見 `docs/YOUTUBE-REPORT.md` |
| 成品套件 | 完成：擴充功能＋常駐程式（系統匣、更新、回復、對照）＋安裝／解除安裝／殘留檢查腳本＋說明 |
| Windows 上的端到端測試 | 通過 25/25（Google Chrome 159，路徑含空白與中文） |
| 安裝 → 使用 → 解除安裝後的殘留 | 檢查為乾淨；登錄機碼已移除 |
| 移除擴充功能後 Chrome 設定檔的殘留 | 專屬儲存資料夾全部消失；快取與歷史記錄中仍有痕跡（第 4 節） |
| 上游版本基準 | 推進到 2026-12-23／24（uBO 1.78.3 開發版程式碼、參考組 uBO 1.78.2、uBO Lite 2026.1223.54），全部測試通過 |
| 發布 | 見第 6 節 |
| 使用者主機上的實測 | **尚未進行**，這是下一步 |

## 2. 成品的組成與設計

見 `docs/PRODUCT.md`（設計、足跡、信任邊界、未驗證項目）與套件內 `README.txt`（使用說明）。決定記錄於 `docs/DECISIONS.md` D22–D27。重點：

- 可攜式資料夾，不用安裝程式，不需系統管理員權限。唯一的系統變更是已核准的那一個 HKCU 機碼，由使用者自己執行 `install.cmd` 並回答 Y 後寫入。
- 常駐程式以 C# 撰寫，用 Windows 內建的編譯器建置，約 29 KB，不需隨附 runtime（取代先前「先用 Node」的決定）。由 Chrome 啟動與結束，不建立開機啟動項目。
- 更新：CI 建置整包擴充功能；常駐程式下載、核對 SHA-256、備份、替換檔案；擴充功能重新載入。只在使用者按下按鈕時安裝。
- 對照：使用者已安裝的 Chrome／Firefox ＋ 套件資料夾內的獨立設定檔 ＋ 官方商店版本。
- 另外加入「問題記錄」：長期實測時隨手記下哪個網站出了什麼問題，可匯出。

## 3. 測試結果（run 51502800545）

| 測試 | 環境 | 結果 |
|---|---|---|
| 常駐程式編譯 | Windows runner，`Framework64\v4.0.30319\csc.exe` | 成功，29,184 bytes |
| 常駐程式自我測試 | 同上 | 7/7 |
| 安裝前殘留檢查 | 同上 | 乾淨 |
| `install.ps1` | 同上 | 成功；登錄值指向含中文的路徑 |
| PRODUCT-01（真實套件） | Google Chrome 159.0.8154.59 | **25/25** |
| PRODUCT-01（替身） | Chrome for Testing 159，Linux | 20/20 |
| 對照啟動（乾跑） | Windows runner | Chrome 與 Firefox 的路徑皆偵測到，參數正確 |
| 對照啟動（實際） | 同上 | Chrome 以獨立設定檔啟動成功。Firefox 未實際啟動 |
| PRODUCT-02 | 兩個平台 | 5/5 |
| `uninstall.ps1` → 殘留檢查 | Windows runner | 乾淨；機碼不存在；Windows 的系統匣圖示記錄 1 筆已刪除 |
| 既有測試套件（冒煙、Shadow、實體規則、動態過濾、差異測試等） | 四個瀏覽器設定 | 全部通過；差異測試 C 與 A 仍為 32 相同、2 不同 |

PRODUCT-01 在真實套件上涵蓋：連線、回報版本、系統匣程序存在、常駐程式確實位於套件資料夾、設定頁顯示連線、對照乾跑、非網頁網址不會被傳給瀏覽器、未知目標被拒絕、實際啟動對照用 Chrome、**雜湊錯誤的更新被拒絕且磁碟未變動**、發現更新、設定頁出現安裝按鈕、更新已寫入磁碟、新版不再包含的檔案被刪除、重新載入後瀏覽器執行新版、更新後重新連線、ruleset 仍啟用、回復還原檔案、回復後瀏覽器執行舊版、回復還原被刪的檔案、問題記錄、彈出視窗按鈕、關閉與重新開啟常駐程式、瀏覽器關閉後常駐程式結束。

開發過程中發現：Node 22.24 的 `fs.cpSync` 在 Windows 上遇到含非 ASCII 字元的路徑會讓程序直接結束且沒有任何訊息。這只影響測試程式（已改用自己的複製函式）；成品的常駐程式是 C#，不受影響，且測試本身就在含中文的路徑下通過。

## 4. 移除的乾淨程度（實測）

**本程式自己建立的東西**：`uninstall.cmd` 執行後，殘留檢查回報為乾淨（登錄機碼、`host-manifest.json`、`data\`、常駐程式程序、Windows 的系統匣圖示記錄皆不存在）。剩下套件資料夾本身，手動刪除即可。

**Chrome 設定檔內**（PRODUCT-02：讓擴充功能實際存入設定、191 條動態規則、762 條工作階段規則、7 個已註冊指令碼、21 個儲存鍵，再移除，再開一次瀏覽器，然後對整個設定檔做位元組搜尋）：

| 區域 | 移除後 | 說明 |
|---|---|---|
| 以擴充功能 ID 命名的資料夾與檔案（設定、規則、IndexedDB 等） | **0** | 移除前有；Chrome 已刪除 |
| `Code Cache\js` | 61 個檔案提到 ID | 已編譯指令碼的快取，以指令碼位址為鍵。清除「快取圖片和檔案」可移除 |
| `History`、`Favicons`、`Sessions` | 各 1–2 | 測試中曾在分頁開啟擴充功能的頁面，與任何造訪過的頁面相同。清除瀏覽記錄可移除 |
| `Preferences`／`Secure Preferences` | 1 | 留下一個以 ID 為名的**空物件**，沒有內容 |
| `Extension Scripts`、`Extension State`、`Service Worker` | 各 1–3 | 多個擴充功能共用的資料庫檔案。位元組搜尋無法區分「已刪除、等待資料庫整理」與「仍有效」；透過擴充功能 API 查詢，擴充功能已不在清單中 |

也就是說：功能上已完全移除；鑑識等級的位元組痕跡仍在 Chrome 的快取、歷史與共用資料庫中，這是 Chrome 的行為，本工具不修改使用者的 Chrome 設定檔，因此不處理。

以「--load-extension」命令列載入時，另會留下 `Managed Extension Settings\<ID>` 資料夾；以「載入未封裝項目」（使用者的方式，測試以相同的程式路徑模擬）則不會。

## 5. 其他變更

- Shadow Engine：把請求方法交給引擎（先前 `method=` 規則在診斷中一律判為不符）。
- 設定頁重新排序；修正「我的規則」說明中過時的文字（`inline-script` 其實支援）。
- 清單快照 `lists-20261224-0246`；`tools/refresh-pins.mjs`。
- CI：新增 `product`（Windows 套件）、`release`（所有 job 通過才發布）、`post-release`（從真正的 Release 更新）、`youtube` job；移除獨立的 `release.yml` 與過時的試用文件雜湊檢查。
- `docs/PHASE4-TRIAL.md`（在獨立設定檔試用）已由套件的 `README.txt` 取代。

## 6. 發布

- Release：<https://github.com/j7johnny/ubo-hybridwin/releases/tag/hybrid-0.5.0>（prerelease，`release` 設定檔）。
- 發布的 run：[51508520300](https://github.com/j7johnny/ubo-hybridwin/actions/runs/51508520300)，在 `main` 的 commit `4465c1f`。`release` job 依賴 `build`、`verify`（兩個平台）、`branded-chrome`（兩個平台）、`product`，全部通過後才執行。

| 檔案 | 大小 | SHA-256 |
|---|---|---|
| `UboHybrid-0.5.0-win.zip`（完整套件） | 11,624,659 | `086728552298c8b9c777b5fd9390656219fb399e80ab16080609abd854d96069` |
| `hybrid-chromium-release-0.5.0.zip`（擴充功能；更新時下載的就是它） | 11,955,473 | `7770dcd290e1623fa96fdc7d5e7a5da5d13b3d4358a9a83031da329d6fb9e923` |
| `update.json` | 435 | `bd7d52784f12f51d1fe1fb86c58a04953c12383baf0ef5f4aaa9237dcce4eed2` |
| `companion\UboHybridCompanion.exe`（在套件內） | 29,184 | `9547aab56b565772c2d72cb9e2c7c2e1acf58c66fc0c76984cde7c5874387f89` |

發布後的驗證：

- 由雲端容器以一般 HTTPS 下載 `UboHybrid-0.5.0-win.zip` 與 `SHA256SUMS.txt`，雜湊相符；ZIP 內 1,145 個項目，`README.txt` 為含 BOM 的 UTF-8。
- **PRODUCT-03（同一個 run 的 `post-release` job）**：在 Windows runner 上下載已發布的套件、安裝，把擴充功能的版本改成 0.0.1，再讓常駐程式從**真正的 GitHub Release** 檢查、下載、核對並套用更新。7/7 通過：回報的最新版為 0.5.0、下載並套用（2.1 秒）、套用的 ZIP 雜湊等於上表、舊版殘留的檔案被移除、重新載入後瀏覽器執行 0.5.0、ruleset 啟用、之後回報「已是最新」。隨後解除安裝，殘留檢查為乾淨。

這個版本的清單日期是 2026-12-24。之後的每個版本都需要有人觸發 CI（`ci.yml`，輸入 `publish` 填入 `publish`，並先把 `hybrid/branding.json` 的版本號加一、視需要以 `tools/refresh-pins.mjs` 與 `list-snapshot.yml` 更新基準與清單）。

## 7. 未完成、未驗證

1. **使用者主機上的實測**：安裝、系統匣圖示外觀、防毒與 SmartScreen 的反應、登入狀態下的網站（特別是 YouTube）、長時間使用。
2. Firefox 對照的實際啟動，以及在對照設定檔加入官方擴充功能的手動流程。
3. 定期自動建置與發布：機制已備妥，**未啟用**，需要使用者決定。沒有它，清單只會在有人手動觸發 CI 時更新。
4. 記憶體占用（常駐程式連線會讓擴充功能的背景程式持續存活）。
5. 常駐程式本身的自動更新；執行檔簽章；更新的獨立簽章。
6. 先前已列的項目：EVAL-003 的原因、否定實體條件、動態過濾的矩陣介面、Proxy（HTML 過濾）。
