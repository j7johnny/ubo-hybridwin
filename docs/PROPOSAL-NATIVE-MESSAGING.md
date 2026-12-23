# 提案：在使用者主機註冊 Native Messaging host（尚未執行，待核准）

狀態：**提案**。依 `ENVIRONMENT.md`，任何登錄檔變更都必須先提出必要性、替代方案、最小範圍、影響與復原方式，取得明確同意後才能執行。本文件就是那份說明。在核准之前，這項變更只會在 GitHub 的拋棄式 runner 上進行。

## 1. 必要性

擴充功能無法寫入檔案，也無法在背景長時間執行。下列功能需要一個本機程式：

| 功能 | 為什麼擴充功能做不到 |
|---|---|
| 不重新安裝就更新過濾清單 | 靜態 ruleset 是擴充功能目錄裡的檔案，擴充功能自己不能改寫 |
| 本機 Proxy（HTML filtering、`replace=`、消除首次造訪競速） | 需要監聽連接埠與處理回應內容 |
| 系統匣圖示 | 擴充功能沒有通知區域 API |

Native Messaging 是 Chrome 讓擴充功能與本機程式溝通的正式機制。**在 Windows 上，Chrome 只從登錄檔尋找 host**，沒有以檔案註冊的方式（Linux／macOS 才有）。

只使用 Phase 1–4 的功能（擴充功能本身）時，**不需要**這項變更。

## 2. 替代方案

| 方案 | 評估 |
|---|---|
| 不裝常駐程式 | 可行。失去上表三項功能，其餘不受影響。這是目前的狀態 |
| 擴充功能連本機 HTTP／WebSocket（loopback） | 不需登錄檔，但要自行處理：任何網頁都能對 loopback 發請求（CSRF、DNS rebinding）、身分驗證、連接埠衝突、常駐程式得自己想辦法開機啟動（那又是另一種主機變更）。攻擊面比 Native Messaging 大。未實作、未測試 |
| HKLM 註冊 | 需要系統管理員權限，影響所有使用者。不採用 |
| 企業政策 | 專案目標明確排除 |

## 3. 最小變更範圍

只新增**一個**登錄機碼，位於目前使用者範圍，不需系統管理員權限：

```
HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid
    (預設值) = <portable 資料夾>\host-manifest.json
```

- 不修改 PATH、服務、排程、開機啟動、防火牆、憑證、系統代理。
- host 程式與 manifest 都放在使用者自選的 portable 資料夾內。
- manifest 的 `allowed_origins` 只列 Hybrid 擴充功能的固定 ID，不使用萬用字元（Chrome 也不允許）。
- host 由 Chrome 在擴充功能呼叫時才啟動，以 stdin／stdout 溝通，不開任何連接埠。

系統匣圖示與 Proxy 是 host 啟動之後的事，各自另有提案（Proxy 涉及根 CA 信任，影響更大）。

## 4. 可能影響

- Chrome 之後會在該擴充功能要求時啟動 `host-manifest.json` 指向的程式。若 portable 資料夾被移動或刪除，連線會失敗，擴充功能退回無常駐程式的模式；不影響瀏覽。
- 登錄機碼本身只有一個字串值，對系統其他部分沒有作用。
- 任何能寫入該 portable 資料夾的程式都能替換 host。資料夾應放在只有使用者本人可寫入的位置。
- 解除安裝時若忘了刪除機碼，會留下一個指向不存在檔案的值，無功能影響。

## 5. 執行、驗證與復原

註冊（一般權限的 PowerShell，尚未提供腳本）：

```powershell
New-Item -Path 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid' -Force |
  Set-ItemProperty -Name '(default)' -Value 'C:\路徑\host-manifest.json'
```

驗證：

```powershell
Get-ItemProperty 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid'
```

復原：

```powershell
Remove-Item 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid'
```

復原後再執行一次驗證指令，應回報找不到路徑。

## 6. 目前的證據

- `tests/native/roundtrip.mjs`：測試用擴充功能與原型 host 的往返測試。Linux 上以設定檔資料夾內的檔案註冊；Windows 上在 CI runner 寫入並刪除一個 HKCU 值，測試結束時檢查該值已移除。結果見 `PROGRESS.md`。
- 原型 host（`native/host/host.mjs`）只回應 `ping` 與 `info`，不寫入磁碟。

## 7. 需要使用者決定

- 是否同意在進入 Phase 6 時新增上述一個 HKCU 機碼。
- portable 資料夾放在哪裡。

在取得同意之前不會產生註冊腳本，也不會請使用者執行第 5 節的指令。
