Hybrid Blocker（非官方）— Windows 套件使用說明
====================================================

這是以 uBlock Origin Lite 原始碼為基礎的非官方修改版，與 uBlock Origin 專案無關，
也未獲其背書。請不要把這個版本的問題回報給 uBlock Origin 專案。
授權：GPL-3.0-or-later（LICENSE.txt）；各過濾清單依其各自授權（LIST-LICENSES.md）。


一、這個資料夾裡有什麼
----------------------
  extension\            擴充功能本體。在 Chrome 以「載入未封裝項目」載入這個資料夾。
  companion\            常駐程式 UboHybridCompanion.exe 與其原始碼（src\）。
  scripts\              安裝、解除安裝、殘留檢查的 PowerShell 腳本（可直接閱讀）。
  install.cmd           註冊常駐程式（選用）。
  uninstall.cmd         復原 install.cmd 的變更，清除本程式產生的資料。
  verify-clean.cmd      只檢查、不變更：列出本機上還留有哪些與本程式相關的東西。
  compare-ubol.cmd      用 Chrome + 官方 uBO Lite 開啟頁面（獨立設定檔）。
  compare-firefox.cmd   用 Firefox + 官方 uBlock Origin 開啟頁面（獨立設定檔）。
  VERSION.json          版本、清單日期、上游 commit。
  SHA256SUMS            本資料夾內每個檔案的 SHA-256。
  data\                 （執行後才出現）記錄檔、更新備份、對照用瀏覽器設定檔。

請先把整個資料夾放到固定位置（例如 D:\Apps\UboHybrid）。之後不要移動它；
若要移動，先執行 uninstall.cmd，移動後再重新安裝並重新載入擴充功能。


二、安裝
--------
有兩種用法，差別只在是否使用常駐程式。

（A）只用擴充功能（不改動 Windows 任何設定）
  1. Chrome 網址列輸入 chrome://extensions
  2. 開啟右上角「開發人員模式」
  3. 按「載入未封裝項目」，選擇本資料夾內的 extension 資料夾
  沒有系統匣圖示、沒有一鍵更新、沒有一鍵對照；其餘功能完全相同。

（B）加上常駐程式（建議；會新增一個登錄機碼）
  1. 執行 install.cmd。它會先列出將要做的變更並詢問，回答 Y 才會執行：
       - 新增登錄機碼（只在目前使用者，不需系統管理員權限）：
         HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid
         其預設值指向本資料夾的 companion\host-manifest.json
       - 在本資料夾寫入 companion\host-manifest.json 與 data\install-record.json
       - 移除本資料夾內檔案的「來自網際網路」標記
     不會變更：PATH、服務、排程、開機啟動、防火牆、憑證、系統代理、瀏覽器設定檔。
  2. 依（A）的步驟載入 extension 資料夾。
  3. 工作列通知區域會出現 Hybrid Blocker 圖示（可能收在「顯示隱藏的圖示」裡）。

常駐程式由 Chrome 在啟動時自動帶起，Chrome 關閉時跟著結束。它不會自己開機啟動，
不開任何網路連接埠，只在您按下「立即檢查」或每日自動檢查時連線到 GitHub。

Windows 若顯示「Windows 已保護您的電腦」或安全性警告：這是因為檔案來自網路下載且
沒有數位簽章。您可以先對下載的 ZIP 按右鍵 > 內容 > 勾選「解除封鎖」再解壓縮，
並用 SHA256SUMS 或發布頁的雜湊值核對檔案。


三、日常使用
------------
- 點工具列上的擴充功能圖示會開啟 uBlock Origin 原版的面板：
    大電源按鈕：對這個網站開啟或關閉過濾。
    統計：此頁面已攔截的請求、已連接的網域。
    開關列：不允許彈出視窗、大型媒體、外觀過濾、遠端字型、JavaScript（與原版相同，
            可用鎖頭存成永久）。
    工具列：閃電（暫時移除元素）、滴管（建立隱藏規則）、清單（開啟記錄器）、齒輪（設定）。
    「更多」：防火牆面板，與原版相同的動態過濾矩陣。點格子設定暫時規則，
              鎖頭儲存為永久規則，橡皮擦還原。
    「此網站的過濾模式」：uBO Lite 的四段模式，預設「完整」（見下方說明）。
  想用回 uBO Lite 的面板，可在設定頁最上方切換。
- 過濾模式的意義與官方 uBO Lite 相同，只有預設值不同（uBO Lite 預設「最佳」，本版預設「完整」）：
    不過濾：這個網站完全不處理。
    基本：只有網路規則。
    最佳：加上指令碼注入與針對特定網站的元素隱藏。
    完整：再加上通用的元素隱藏。最接近 uBlock Origin 的預設行為。
- 彈出視窗下方有三個按鈕：
    「用 uBO Lite 對照」「用 Firefox uBO 對照」：把目前頁面開到對照瀏覽器（需常駐程式）。
    「記錄問題」：記下哪個網站出了什麼問題，之後可在設定頁匯出。
- 設定頁（彈出面板的齒輪，或系統匣圖示 > Open settings）是 uBlock Origin 原版的 Dashboard：
    設定、過濾規則清單、自訂靜態過濾規則、自訂動態過濾規則、白名單、關於，
    另加一個「Hybrid」分頁：過濾模式、常駐程式與更新、對照、問題記錄、診斷。
- 從原版 uBlock Origin 搬家：在原版的設定頁按「備份至檔案」，再到這裡的設定頁按
  「從檔案還原」。還原後會列出哪些項目已還原、哪些做不到。


四、與官方版本對照
------------------
用途：某個網站看起來有問題（廣告沒擋掉、頁面壞掉）時，立刻看官方版本在同一頁的表現。

- 「Chrome + 官方 uBO Lite」：用您已安裝的 Google Chrome 另開一個獨立視窗，
  使用 data\compare\chrome-ubol 這個獨立設定檔。
- 「Firefox + 官方 uBlock Origin」：用您已安裝的 Firefox，
  使用 data\compare\firefox-ubo 這個獨立設定檔。

第一次使用時會同時開啟官方商店頁面，請在那個視窗裡自行加入官方擴充功能
（只需一次，之後會保留）。這兩個設定檔與您平常的瀏覽器設定檔完全分開，
不會讀取或修改您平常的書籤、登入狀態、擴充功能。

注意：
- 對照設定檔是未登入狀態。需要登入才看得到的差異，請在對照視窗內另行登入。
- Firefox 必須已安裝；沒有安裝時按鈕會回報「Firefox was not found」。
- 沒有常駐程式時，可改用 compare-ubol.cmd 與 compare-firefox.cmd
  （後面可接網址，例如 compare-ubol.cmd https://example.com/ ）。


五、更新
--------
過濾清單是包在擴充功能裡的，要換新清單就要換新版擴充功能。

- 即時清單（建議開啟，0.5.3 起）：讓擴充功能自己追蹤 uBlock Origin 官方變動最快的
  「quick fixes」清單（YouTube 等網站的修正多半在這裡），不必等新版。
    1. chrome://extensions → Hybrid Blocker →「詳細資料」→ 開啟「允許使用者指令碼」。
    2. 設定頁 → Hybrid 分頁 →「即時清單」→ 勾選。
  之後擴充功能約每 12 小時自行到 ublockorigin.github.io 下載一次。不需要常駐程式。

- 有常駐程式：設定頁「常駐程式與更新」>「立即檢查」>「安裝更新」。
  常駐程式會下載新版擴充功能、核對 SHA-256、備份目前版本、替換 extension 資料夾內的檔案，
  然後擴充功能自動重新載入。您的設定與自訂規則會保留。
  不滿意可按「回到上一個版本」。
- 沒有常駐程式：到專案的 Releases 頁面下載新版，用新的 extension 資料夾內容取代舊的，
  再到 chrome://extensions 對 Hybrid Blocker 按重新載入。
- 預設每天自動「檢查」一次（只檢查、不安裝），有新版時系統匣圖示會變色。
  可在設定頁關閉。

更新只會從 https://github.com/j7johnny/ubo-hybridwin 的 Releases 下載。
常駐程式本身不會自動更新；需要換新時，下載完整套件重新安裝。


六、解除安裝
------------
順序很重要：

  1. 在 chrome://extensions 對「Hybrid Blocker」按「移除」。
     Chrome 會刪除它的設定、自訂規則、動態規則與儲存資料。
  2. 關閉對照用的瀏覽器視窗（如果開著）。
  3. 執行 uninstall.cmd。它會逐項詢問並處理：
       - 結束常駐程式（只結束本資料夾裡的那一個）
       - 刪除安裝時新增的登錄機碼
       - 刪除 Windows 為系統匣圖示保留的記錄（Windows 11；可選）
       - 刪除 host-manifest.json 與 data 資料夾（含對照用設定檔；可選）
  4. 執行 verify-clean.cmd 確認沒有殘留。
  5. 刪除整個資料夾。

解除安裝後仍會留下、本工具不處理的東西（請自行判斷是否需要清除）：
  - Chrome 的快取：已編譯指令碼快取中仍有本擴充功能的檔案位址；若曾在分頁開啟
    擴充功能的頁面（設定頁等），瀏覽記錄中也會有。清除方式：Chrome 的
    「清除瀏覽資料」勾選「瀏覽記錄」與「快取圖片和檔案」。
  - Chrome 設定檔內部資料庫中，已刪除的記錄在 Chrome 自行整理之前可能仍以位元組形式存在。
  - Windows 對「曾執行過某個程式」的自有記錄（例如 Prefetch、相容性快取、
    Windows 10 的系統匣圖示歷史）。任何可攜式程式都會留下這類記錄。
  - 「開發人員模式」開關：若您原本沒有開啟，請自行在 chrome://extensions 關閉。


七、隱私
--------
- 擴充功能不蒐集資料。它只在一種情況下自己對外連線：您開啟「即時清單」或匯入
  清單時，向該清單的位址（即時清單為 ublockorigin.github.io）下載清單內容。
- 常駐程式只在檢查更新與下載更新時連線到 api.github.com 與 github.com
  （GitHub 會看到您的 IP 位址，與您用瀏覽器開啟該頁面相同）。
- 診斷記錄只在記憶體中；問題記錄與自訂規則存在擴充功能的本機儲存區；
  常駐程式的記錄檔 data\companion.log 不含您造訪的網址。
- 詳見擴充功能內的隱私說明頁（設定頁上方連結）。


八、已知限制
------------
@KNOWN_LIMITS@

完整的測試結果與差異清單：專案內的 PROGRESS.md、PARITY.md、docs\ 下的各份報告。
