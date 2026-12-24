> **已由成品套件取代（2026-12-24）。** 使用者改為直接在平常的 Chrome 設定檔使用成品，步驟見套件內的 `README.txt`（原文 `hybrid/README.package.zh-TW.txt`）。本文件保留作為在獨立設定檔試用的參考；其中的版本與雜湊不再更新。

# Phase 4：實機試用步驟（Windows + 正式版 Chrome）

目的：在真實網站上收集「完整版 uBO 引擎的判定」與「實際結果」的差異統計，作為後續補功能的依據；同時確認 Hybrid 在品牌版 Chrome 能正常載入與運作。

整個試用使用**獨立的 Chrome 設定檔資料夾**，不會動到您平常使用的 Chrome 設定檔、書籤、登入狀態或擴充功能。

## 0. 試用版本

| 項目 | 值 |
|---|---|
| 檔案 | `hybrid-chromium-0.4.0.zip` |
| SHA-256 | `9c39cc319fc1b01d6da1cd4788d4117707ad4d0f102e408b60169a7296df5533` |
| Extension ID（載入後應顯示） | `eljbgaibcchnjgnimeloonbehkieclmp` |
| 取得方式 | 對話中附上的檔案；或 GitHub → Actions → 最新一次 `main` 的 `ci` → Artifacts → `hybrid-extension` |

這個版本**尚未在品牌版 Chrome 上執行過**，這次試用就是第一次。

## 1. 會寫入哪些位置

| 位置 | 內容 | 誰寫入 |
|---|---|---|
| `C:\ubo-hybrid-trial\ext\` | 解壓縮後的擴充功能 | 您（步驟 2） |
| `C:\ubo-hybrid-trial\profile\` | 試用專用的 Chrome 設定檔 | Chrome |
| 您的「下載」資料夾 | 匯出的摘要檔（步驟 7） | Chrome，除非您另選位置 |

不需要安裝任何東西，不需要系統管理員權限，不修改 PATH、憑證、代理或服務。

未驗證的部分：Chrome 啟動時可能照常更新它自己在登錄檔與 `%LOCALAPPDATA%\Google\Chrome` 的少量狀態（例如更新檢查、當機回報設定），這與您平常啟動 Chrome 時相同，與本擴充功能無關。我沒有在 Windows 上實際比對過，所以不宣稱零痕跡。

## 2. 準備檔案

開啟 PowerShell（一般權限即可），在 ZIP 所在的資料夾執行。

確認檔案完整：

```powershell
Get-FileHash .\hybrid-chromium-0.4.0.zip -Algorithm SHA256
```

輸出的 `Hash` 必須與第 0 節的 SHA-256 相同（大小寫不拘）。不同就請停下來告訴我。

解壓縮：

```powershell
Expand-Archive .\hybrid-chromium-0.4.0.zip -DestinationPath C:\ubo-hybrid-trial\ext
```

## 3. 以獨立設定檔啟動 Chrome

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="C:\ubo-hybrid-trial\profile" --no-first-run --no-default-browser-check
```

如果出現找不到檔案的錯誤，Chrome 可能安裝在別處，請改用下列其中一個路徑：

- `C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`
- `$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe`

確認真的是獨立設定檔：

1. 開出來的視窗應該是全新的，沒有書籤、沒有登入、沒有其他擴充功能。
2. 在網址列輸入 `chrome://version`，「設定檔路徑」應該在 `C:\ubo-hybrid-trial\profile` 底下。**如果不是，請關閉視窗並停止，不要繼續載入擴充功能。**
3. 同一頁第一行是 Chrome 版本號，請記下來。

您平常的 Chrome 可以同時開著，兩者互不影響。

## 4. 載入擴充功能

1. 在試用視窗的網址列輸入 `chrome://extensions`。
2. 開啟右上角的「開發人員模式」。
3. 按「載入未封裝項目」，選擇 `C:\ubo-hybrid-trial\ext` 資料夾（裡面直接有 `manifest.json` 的那一層）。
4. 確認卡片顯示：名稱 **Hybrid Blocker (unofficial)**、版本 **0.4.0**、ID **eljbgaibcchnjgnimeloonbehkieclmp**。
5. 卡片上若出現紅色的「錯誤」按鈕，請點開並把內容記下來。

選用：點卡片的「詳細資料」，開啟「允許使用者指令碼」。不開也能試用；這個開關只影響自訂規則裡的部分進階功能。

## 5. 開啟診斷

1. 點工具列的拼圖圖示，把 Hybrid Blocker 釘選到工具列。
2. 對圖示按右鍵 →「選項」，開啟設定頁。
3. 切到「About」分頁，點「Hybrid settings: My rules, entity rules, diagnostics」。
4. 勾選「啟用診斷」。幾秒內狀態列應顯示「引擎就緒」與規則數量。
5. 這個分頁可以留著，它每 2 秒更新一次。

診斷預設是關閉的；它只在這個試用設定檔裡被您開啟。

## 6. 瀏覽

請在試用視窗裡照平常的習慣瀏覽 20–30 分鐘。涵蓋面越廣，資料越有用，例如：

- 新聞與入口網站（含台灣常用的網站）
- 影音網站
- 購物網站
- 論壇、部落格、搜尋結果頁
- 您平常覺得廣告特別多、或以前用 uBO 時需要特別處理的網站

注意事項：

- **不要登入**銀行、支付、電子郵件等敏感帳號。這個設定檔是全新的，本來就沒有登入狀態，維持這樣即可。
- 同一個網站請至少開兩次（或重新整理一次）。「實體網域規則」第一次造訪不一定來得及生效，這是已知限制。
- 遇到網站壞掉（版面錯亂、影片不能播、按鈕沒反應），請記下網站與症狀。可以點工具列圖示，把該網站的過濾模式往左調一格再試，並記下調整後是否恢復。

## 7. 匯出摘要

回到診斷分頁，按「匯出可分享的摘要」，會下載 `hybrid-diagnostics-summary.json`。

摘要的內容：各分類的總數、依資源類型的統計、造成每個差異的規則文字與請求送往的主機名稱、引擎載入時間。

摘要**不包含**：您造訪的頁面網址、完整的請求網址、個別請求的時間。

但請留意：專為單一網站寫的規則，規則文字本身會帶有該網站的名稱（例如 `||ads.example^$domain=某網站.*`）。所以分享前請用記事本打開看一遍，把不想讓我看到的項目刪掉即可，不影響其餘資料。

「匯出完整記錄」那個按鈕會包含您造訪的頁面，**這次試用不需要它**。

## 8. 回報給我

請把下列內容貼回對話（不要提交到 GitHub，repo 是公開的）：

1. `hybrid-diagnostics-summary.json` 的內容。
2. Chrome 版本號（步驟 3）。
3. `chrome://extensions` 是否出現錯誤，內容是什麼。
4. Chrome 啟動時是否跳出關於「開發人員模式擴充功能」的警告。
5. 壞掉的網站與症狀（如果有）。
6. 任何覺得奇怪的地方：變慢、圖示數字不對、彈出視窗打不開等。

## 9. 清除

1. 關閉試用的 Chrome 視窗（所有從步驟 3 開出來的視窗）。
2. 刪除整個資料夾：

```powershell
Remove-Item -Recurse -Force C:\ubo-hybrid-trial
```

3. 刪除「下載」資料夾裡的 `hybrid-diagnostics-summary.json` 與 ZIP。

如果想保留試用環境之後再用，略過清除即可；下次用步驟 3 的指令重新開啟，擴充功能與設定都還在。

## 10. 這個版本的已知限制

- 過濾清單是建置當時的快照（`lists-20261223-0938`），不會自動更新。
- 實體網域規則首次造訪不保證生效（見 `docs/PHASE3-REPORT.md` 第 5 節）。
- 診斷只比對靜態網路規則的阻擋與放行；cosmetic、scriptlet、redirect、removeparam 不在比對範圍。
- 開啟診斷時背景程序會持續運作，比平常耗資源。
- ZIP 內含清單的編譯結果，清單的散布條款尚未逐一確認，請勿轉發。
