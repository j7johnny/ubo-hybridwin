# 研究：在使用者的電腦上自行由清單重建擴充功能（「方法 B」的可行性）

日期：2026-12-25。狀態：**研究，不是產品功能**。這裡的程式（`tools/kit-capture.mjs`、`tools/make-kit.mjs`、`tools/local-rebuild.mjs`、`tools/cp-shim.mjs`、`tools/probe-paths.mjs`、`.github/workflows/kit-study.yml`）沒有進入發布的套件，也不影響發布流程。決策見 `docs/DECISIONS.md` D47。

## 問題

目前清單的新舊取決於本專案多久發布一版。使用者問過「能不能讓本機每天依照 uBlock Origin 官方更新」。兩條路：

- **方法 A**：CI 每天建置、測試、發布，本機的常駐程式下載（已有更新機制；每日自動發布尚未獲同意）。
- **方法 B**：本機自己抓清單、自己把清單轉成 Chrome 的規則。

方法 B 的第一個疑問是：建置流程現在靠 bash、git、jq、zip 和上游的 shell script，Windows 上沒有這些。這份研究只回答這一題：**轉換這一步能不能只靠一個 Node 執行檔在 Windows 上完成，而且結果和 CI 建置的一樣？**

## 做法

1. 上游的建置 script（`tools/make-mv3.sh`，未修改）會先把檔案擺好，再執行真正做轉換的 `make-rulesets.js`。在它啟動的那一刻，把擺好的工作目錄和「與清單無關的擴充功能檔案」各複製一份（`tools/kit-capture.mjs`，經 `NODE_OPTIONS` 載入，不動上游的檔案）。
2. 加上 uBlock Origin 引擎、本專案自己的四個建置步驟、它們需要的上游檔案與 Public Suffix List，組成一個「工具包」（`tools/make-kit.mjs`）。
3. `tools/local-rebuild.mjs` 只用 Node 內建模組，依 `tools/build-hybrid.sh` 的順序執行同樣的步驟：上游的 `make-rulesets.js`（未修改）→ 引擎資料 → entity 規則 → strict-block 修正 → transform。
4. 比對：重建出來的每一個檔案與同一次 CI 建置的結果逐檔比對（SHA-256）。

## 結果（都有執行證據）

| 項目 | 結果 | 證據 |
|---|---|---|
| Linux，PATH 只有 node、無網路 | 1,130 個檔案與建置結果完全相同（release 設定檔）；full 設定檔 1,152 個檔案也相同 | kit-study run 51763801634；本機 |
| **Windows Server 2025，cmd，只有 Node 22.24.0，沒有取出 repository、沒有 bash** | 1,130 個檔案與 Linux 上的建置完全相同 | kit-study run 51763801634 |
| Windows，輸出資料夾在含空白與中文的路徑 | 相同 | 同上 |
| Windows，工具包、清單、輸出全部在含空白與中文的路徑 | 相同 | 同上 |
| 同一個工具包＋前一天的清單快照（`lists-20261223-0938`） | 重建成功（83 個檔案不同，都是清單資料）；載入後 smoke 16/16、Shadow Engine 23/23 通過 | 本機（Chromium 158） |
| 時間 | Linux 約 9–11 秒；Windows runner 12–16 秒 | 同上 |
| 記憶體 | 最大的一個行程約 340 MB（Linux 上量；Windows 未量） | 本機 |
| 大小 | 工具包 16 MB（壓縮後 4.1 MB）；清單快照壓縮後 6.1 MB | run 51763801634 |

**結論：轉換這一步在 Windows 上只靠 Node 可以完成，結果與 CI 建置逐檔相同。**

### 過程中發現的問題

- **Node 22.24.0 在 Windows 上，`fs.cpSync` 遇到含非 ASCII 字元的路徑會讓整個行程中止（0xC0000409）或回報 ENOENT**（`tools/probe-paths.mjs`，run 51763801634：`copyFileSync`、單一檔案的 `cpSync`、以該路徑為工作目錄啟動行程都正常，只有遞迴複製不行）。使用者的 Windows 帳號或資料夾名稱若有中文就會碰到。研究裡以一般的檔案函式取代（`tools/cp-shim.mjs`）後通過。這是 Node 的問題，不是本專案或上游 uBlock Origin 的問題；目前的產品在使用者電腦上不執行 Node，所以不受影響。
- 第一版的取代函式漏了 `filter` 選項，逐檔比對立刻指出 48 個檔案不同——比對確實有效。

## 這份研究**沒有**回答的事

方法 B 要成為產品，還需要下列各項，都還沒做、沒測：

1. **Node 從哪裡來。** Windows 的 `node.exe` 約 80 MB，要放在產品資料夾內（不安裝、不改 PATH）。這與「縮減 runtime」的方向相反。替代做法（在 Chrome 的 offscreen 文件裡轉換再交給常駐程式寫檔、或以 .NET 內嵌的 JavaScript 引擎執行）沒有研究。
2. **在本機抓清單。** 96 個檔案，來自各清單的伺服器；使用者的 IP 會直接連到這些伺服器（和 uBlock Origin 本身一樣）。CI 上每天都在做（上游監看），Windows 本機上沒有試過。
3. **套用。** 常駐程式把新的擴充功能資料夾換上去並重新載入——更新機制已經在做同樣的事（`product.updateReal`），但「由本機重建的結果」這條路沒有接上。
4. **沒有測試把關。** 方法 A 的每一版都通過全部測試才發布；方法 B 在本機沒有瀏覽器測試。可以用 0.5.7 的「自我檢查」在重建並重新載入後自動檢查、失敗就退回上一份，但這只涵蓋自我檢查看得到的問題。
5. **工具包必須與擴充功能的版本一致**，每次發布都要附一份。
6. 清單的授權：本機自行抓取的清單不經過發布，`licenses/release-excluded.json` 排除的清單在方法 B 下是否納入，需要使用者決定。
7. 使用者的真實 Windows 上沒有執行過任何一步（runner 是 Windows Server 2025）。

## 建議

技術上最大的疑問已經排除。但方法 B 多出的東西（80 MB 的 Node、沒有測試把關的每日變更、多一條更新路徑）換到的只是「不經過本專案的 CI」。**方法 A（CI 每日建置、測試、發布）成本低得多，而且每一版都有測試證據**；每日上游監看（D42）已經在每天驗證它的前半段。建議先做方法 A，方法 B 留作 CI 不可用時的備案。兩者都需要使用者明確同意才會啟用。
