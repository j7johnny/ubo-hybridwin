# 環境變更清冊
狀態：使用者主機上尚未執行任何開發、測試或盤點。下列第一筆為雲端容器內的研究活動。

| 日期 | 操作/工具 | 預期寫入位置 | 實際寫入位置 | 是否核准 | 清理/復原方法 | 驗證證據/Unknown |
|---|---|---|---|---|---|---|
| 2026-12-21 | Phase 0 唯讀研究（git clone、ls-remote、網路搜尋） | 雲端容器 `/home/user/gorhill/ublock`、`/home/user/ublockorigin/ubol-home`、`/home/user/handoff` | 同左（暫時性容器，工作階段結束即回收） | 屬使用者指派的 Phase 0 範圍 | 容器回收；無需主機清理 | 使用者 Windows 主機：未連線，未寫入。此列不構成主機零污染的驗證 |
| 2026-12-21 | `tools/phase0-inventory.ps1`（已撰寫，**未執行**） | 若使用者執行：`<專案>\reports\phase0-inventory-*.txt` | 未執行，Unknown | 待使用者決定 | 刪除該報告檔 | 腳本未在 Windows 測試 |
| 2026-12-21 | Phase 0b 驗證（git fetch、npm lockfile 產生、Node 測試、Playwright Chromium headless） | 雲端容器：`/home/user/handoff/.work`、`.profiles`、`reports`；scratchpad；`/home/user/ublockorigin/uassets` | 同左。另有 npm 快取寫入 scratchpad。使用容器預裝的 Playwright 與 Chromium，未安裝任何工具 | 使用者同意開始 Phase 0b | `npm run clean`；容器回收 | 使用者 Windows 主機：未連線，未寫入。此列不構成主機零污染的驗證 |
| 2026-12-21 | 本機注意事項（尚未發生） | `npx playwright install` 預設寫入使用者目錄下的瀏覽器快取，不在專案內 | 未執行 | 未核准 | 本機不執行；如需本機執行須先設定 `PLAYWRIGHT_BROWSERS_PATH` 指向專案內 | 待日後驗證 |
| 2026-12-21 | 推送到 GitHub `j7johnny/ubo-hybridwin`（`main`）並執行 GitHub Actions | 遠端 repo；GitHub 代管的 runner（執行後即銷毀）；artifact 保留 30 天 | 同左 | 使用者明確要求 | 刪除 repo 或 artifact | 公開 repo，Actions 不計費。使用者 Windows 主機：未連線，未寫入 |
| 2026-12-21 | Phase 0c：分支 `claude/phase-0c` 推送、GitHub Actions 執行；runner 內下載 Chrome for Testing、uBO XPI、過濾清單，產生自簽測試憑證 | GitHub 代管 runner 的工作目錄（`.cache/browsers`、`.work`、`.profiles`）；artifact 保留 30 天 | 同左；runner 執行後即銷毀。測試憑證未加入任何信任存放區 | 使用者同意開始 Phase 0c | 刪除分支或 artifact | 使用者 Windows 主機：未連線，未寫入 |
| 2026-12-21 | Phase 1：分支 `claude/phase-1`、GitHub Actions 執行；發布 prerelease `lists-20261221-1459`（清單快照） | GitHub repo、Release、runner 工作目錄；雲端容器 `dist/`、`.work/` | 同左 | 使用者同意以 Release 保存快照並開始 Phase 1 | 刪除 Release 與標籤；刪除分支 | 使用者 Windows 主機：未連線，未寫入 |
| 2026-12-22 | Phase 2：分支 `claude/phase-2`、GitHub Actions 執行；雲端容器建置與測試 | GitHub repo、runner 工作目錄；雲端容器 `dist/`、`.work/`、`.profiles/`、`reports/` | 同左 | 使用者同意開始 Phase 2 | 刪除分支；容器回收 | 使用者 Windows 主機：未連線，未寫入 |
| 2026-12-22 | Phase 3：分支 `claude/phase-3`、GitHub Actions 執行；雲端容器建置與測試 | GitHub repo、runner 工作目錄；雲端容器 `dist/`、`.work/`、`.profiles/`、`reports/` | 同左 | 使用者同意開始 Phase 3 | 刪除分支；容器回收 | 使用者 Windows 主機：未連線，未寫入 |
| 2026-12-23 | 分支 `claude/overnight-1`、GitHub Actions 多次執行；發布 prerelease `lists-20261223-0938`（原始清單快照）；CI 造訪 56 個公開網站首頁 | GitHub repo、Release、runner 工作目錄；雲端容器 `dist/`、`.work/`、`.profiles/`、`reports/` | 同左 | 使用者要求盡量推進並同意公開 | 刪除 Release 與分支；容器回收 | 使用者 Windows 主機：未連線，未寫入 |
| 2026-12-23 | Native Messaging 測試在 **GitHub 的 Windows runner** 上寫入並刪除 `HKCU\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid_probe` | 拋棄式 runner 的登錄檔 | 同左；測試結束時確認已刪除 | 屬 CI 內的測試；需設定 `UBH_ALLOW_REGISTRY_TEST=1` 才會執行 | runner 執行後即銷毀 | 使用者主機上**沒有**任何登錄檔變更 |
| 2026-12-24 | 分支 `claude/product-1`、`claude/product-2`；GitHub Actions 多次執行；prerelease `lists-20261224-0246`；CI 造訪 YouTube 公開頁面 | GitHub repo、Release、runner | 同左 | 使用者要求研究 YouTube 並製作成品 | 刪除 Release 與分支 | 使用者主機：未連線，未寫入 |
| 2026-12-24 | **GitHub 的 Windows runner** 上：`install.ps1` 寫入 `HKCU\Software\Google\Chrome\NativeMessagingHosts\io.github.j7johnny.ubo_hybrid`；Windows 自行寫入 `HKCU\Control Panel\NotifyIconSettings` 一筆；`uninstall.ps1` 將兩者刪除 | 拋棄式 runner 的登錄檔 | 同左；殘留檢查回報乾淨 | 驗證成品的安裝與解除安裝 | runner 執行後即銷毀 | 使用者主機上沒有任何登錄檔變更 |
| （尚未發生）| 使用者自行執行套件的 `install.cmd` 並回答 Y 時：新增上述 HKCU 機碼；寫入 `companion\host-manifest.json`、`data\`；系統匣圖示出現後 Windows 11 會寫入一筆 `NotifyIconSettings` 記錄 | 使用者主機，目前使用者範圍 | 套件資料夾＋一個 HKCU 機碼＋Windows 自己的一筆圖示記錄 | 已核准的 `docs/PROPOSAL-NATIVE-MESSAGING.md` | `uninstall.cmd`，再以 `verify-clean.cmd` 確認 | 由使用者執行，本工作階段不會也無法代為執行 |
| 2026-12-24 | 發布 prerelease `hybrid-0.5.0`（Windows 套件、擴充功能、`update.json`） | GitHub Release（公開） | 同左 | 使用者明確指示以 release 設定檔發布 prerelease | 在 GitHub 刪除該 Release 與標籤 | 以一般 HTTPS 下載後雜湊相符 |
| 2026-12-24 | 發布 prerelease `hybrid-0.5.1` | GitHub Release（公開） | 同左 | 使用者指示發布 0.5.1，並授權測試期間的後續版本直接發布（D29） | 在 GitHub 刪除該 Release 與標籤 | 以一般 HTTPS 下載更新包，雜湊相符 |
| 2026-12-24 | 使用者回報已在其主機執行 0.5.0 的安裝（`install.cmd`）並載入擴充功能，系統匣圖示出現 | 使用者主機：一個 HKCU 機碼、套件資料夾內的檔案、Windows 的系統匣圖示記錄、Chrome 設定檔內的擴充功能資料 | 如 `docs/PRODUCT.md` 第 2 節 | 使用者自行執行 | `uninstall.cmd` → `verify-clean.cmd` | 依使用者口頭回報；本工作階段無法連到該主機查證 |
| 2026-12-24 | 發布 prerelease `hybrid-0.5.2`；分支 `claude/ui-port-2`、`claude/live-lists`，GitHub Actions 多次執行 | GitHub Release（公開）、runner | 同左 | D29（測試期間的 prerelease 可直接發布） | 在 GitHub 刪除該 Release 與標籤 | 發布後的真實更新來源測試通過 |
| 2026-12-24 | CI（含 Windows runner）讓擴充功能向 `ublockorigin.github.io` 下載官方 quick fixes 清單；CI 第三次造訪 YouTube 公開頁面 | runner 的拋棄式瀏覽器設定檔 | 同左 | 屬 CI 測試範圍 | runner 結束即消失 | — |
| 2026-12-25 | **GitHub 的 Windows runner** 上：新增的安裝腳本測試會重複安裝／解除安裝、把 HKCU 機碼的值暫時改指向一個測試檔、在 `data\` 內建立一個 junction、暫時移除再放回空的 `NativeMessagingHosts` 上層機碼 | 拋棄式 runner 的登錄檔與暫存資料夾 | 同左；步驟結束時檢查機碼不存在、junction 指向的檔案仍在 | 屬 CI 測試範圍 | runner 結束即消失 | CI 摘要 `product.installTwice`、`product.otherCopy`、`product.staleAndLink` |
| （尚未發生）| 0.5.3 起，使用者執行 `install.cmd` 時，若 `HKCU\Software\Google`、`…\Google\Chrome`、`…\NativeMessagingHosts` 任一層原本不存在，會一併建立並記在 `data\install-record.json`；`uninstall.cmd` 會刪除其中已空的那幾層。使用者開啟「即時清單」後，擴充功能會每 12 小時連到 `ublockorigin.github.io` | 使用者主機：HKCU（僅上述路徑）；對外連線一個主機 | 同左 | Native Messaging 提案已核准；即時清單由使用者自行在設定頁開啟 | `uninstall.cmd`；關閉即時清單 | `verify-clean.cmd` |
| 2026-12-24 | 發布 prerelease `hybrid-0.5.3`（run 51665657782；前一次 51663402850 因測試逾時未發布） | GitHub Release（公開）、runner | 同左 | D29 | 在 GitHub 刪除該 Release 與標籤 | 發布後的真實更新來源測試通過（`product.updateReal` 7/7） |
| 2026-12-24 | 分支 `claude/logger`、`claude/ui-more`；GitHub Actions 多次執行。Windows runner 上嘗試暫時移開 `HKCU\Software\Google\Chrome\NativeMessagingHosts` 以測試上層機碼的建立與移除：系統拒絕（Access is denied），機碼未被更動 | 拋棄式 runner | 無變更 | 屬 CI 測試範圍 | runner 結束即消失 | 步驟輸出 `parentKeyNotSetAside`；該路徑在 CI 未涵蓋 |
| 2026-12-24 | 發布 prerelease `hybrid-0.5.4`（run 51673264206） | GitHub Release（公開）、runner | 同左 | D29 | 在 GitHub 刪除該 Release 與標籤 | 發布後的真實更新來源測試通過（7/7），解除安裝後乾淨 |
| （尚未發生）0.5.5 起，使用者在設定頁開啟「停用預先擷取」或「停用超連結稽核」時 | Chrome 的對應設定改由本擴充功能控制（值為關閉） | 使用者的 Chrome 設定檔 | Chrome 偏好設定兩項；只在使用者自己開啟時 | 由使用者在設定頁操作；預設關閉（D36） | 在設定頁關閉、按重設、或移除擴充功能，Chrome 即恢復自己的值 | HYB-DASH-01：開啟後 `controlled_by_this_extension`，關閉／重設後交還 |
| （尚未發生）0.5.5 起 | 擴充功能新增 `privacy`、`contextMenus` 權限；網頁右鍵選單多出本擴充功能的項目 | 使用者的 Chrome 設定檔（擴充功能本身） | 擴充功能權限 | 隨 0.5.5 更新（D29） | 設定頁可關閉右鍵選單；回到上一個版本即移除權限 | Chromium 158 實測更新後維持啟用；使用者的 Chrome 未驗證 |
| 2026-12-24 | 分支 `claude/ui-more` 的 GitHub Actions 執行（51677918808、51680237584 被後續執行取消；51682572544、51685955870 完成）；兩個獨立審查代理在雲端容器內唯讀執行 | 拋棄式 runner、雲端容器 | 無 | 屬開發流程 | runner 結束即消失 | 51685955870 全部工作通過 |
| 2026-12-25 | 發布 prerelease `hybrid-0.5.5`（run 51688957872） | GitHub Release（公開）、runner | 同左 | D29 | 在 GitHub 刪除該 Release 與標籤 | 發布後的真實更新來源測試通過（7/7），解除安裝後乾淨 |
| （尚未發生）0.5.6 起，使用者在「訂閱過濾清單」頁按下訂閱時 | 擴充功能連線到該清單的位址並定期更新（與既有的匯入清單相同） | 使用者的 Chrome 設定檔（擴充功能儲存區）、對外連線 | 匯入清單一筆 | 由使用者按下「訂閱」 | 「過濾規則清單」分頁移除該清單 | HYB-CMD-01：按下之前沒有請求 |
| 2026-12-25 | 發布 prerelease `hybrid-0.5.6`（run 51695739102）；分支 `claude/ui-next` 的 CI（run 51692413089） | GitHub Release（公開）、runner | 同左 | D29 | 在 GitHub 刪除該 Release 與標籤 | 發布後的真實更新來源測試通過，解除安裝後乾淨 |
| 2026-12-25 | 分支 `claude/watch-selfcheck`：CI（run 51747160343、51751339373、51756738298）與上游監看的試跑（run 51742817718、51747160517、51751340810、51756739428） | GitHub runner（公開 repository，不計費） | 同左；未發布、未提交到 main | 使用者同意「依照你的建議執行」（項目 1、2、3a） | 無需復原（runner 用後即棄） | 各 run 的結果見 `PROGRESS.md` |
| （合併到 main 後開始）每日上游監看 `upstream-watch.yml` | 每天 19:23 UTC 在 runner 上以最新上游建置與測試；失敗時在本 repository 開一則 issue（恢復時自動關閉） | GitHub runner、本 repository 的 issue | 不修改 repository 內容、不發布 Release、不碰使用者主機 | 同上（項目 3a）。「每日自動發布」未同意、未實作 | 刪除或停用該 workflow；關閉 issue | 試跑 run 51747160517 通過 |
| （尚未發生）0.5.7 起，使用者按下「執行自我檢查」時 | 擴充功能短暫加入再移除兩條工作階段規則（只針對 `.invalid` 名稱）；借用過濾引擎約一秒後釋放 | 使用者的 Chrome 設定檔（擴充功能的工作階段規則，記憶體） | 結束時還原；不連線、不讀取頁面 | 由使用者按下按鈕 | 自動還原；重新啟動瀏覽器亦會清除 | HYB-SELF-01：規則前後相同、過程中沒有請求 |
| （尚未發生）0.5.7 起，使用者把網站設為「不過濾」時 | 擴充功能多加一條動態規則（ID 5,099,999，放行該網站的請求） | 使用者的 Chrome 設定檔（擴充功能的動態規則） | 一條規則，隨信任清單增減 | 由使用者操作電源按鈕／白名單 | 取消信任即移除；移除擴充功能時一併消失 | HYB-TRUST-01 |

每次建置、測試、下載或原生整合均按需要更新；不記錄機密或真實瀏覽資料。任何超出專案隔離範圍的變更須先核准。
