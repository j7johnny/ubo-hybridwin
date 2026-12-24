# Hybrid Blocker - 檢查本機上還留有哪些與本程式相關的東西（只讀取，不變更）
param([switch]$Json)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
$f = Get-Footprint
$left = @()
# 指向另一個資料夾的註冊不算這一份的殘留
$ownKey = ($f.registryOwner -eq 'ours' -or $f.registryOwner -eq 'stale')
if ($ownKey)                     { $left += 'registry' }
# 空的上層機碼：只有在安裝記錄指出是本程式建立時才算殘留
$parentOurs = ($f.emptyParentKey -and (@(Get-CreatedKeys (Read-InstallRecord)) -contains $ParentKey))
if ($parentOurs)                 { $left += 'registry-parent' }
if ($f.processes.Count -ne 0)    { $left += 'process' }
if ($f.trayRecords.Count -ne 0)  { $left += 'tray-record' }
if ($f.chromeTraces.Count -ne 0) { $left += 'chrome-profile' }
if ($f.hostManifest)             { $left += 'host-manifest' }
if ($f.dataDir)                  { $left += 'data-folder' }
if ($Json) {
    [pscustomobject]@{ clean = ($left.Count -eq 0); left = $left; footprint = $f } | ConvertTo-Json -Depth 5
    exit ([int]($left.Count -ne 0))
}
function Show([string]$Label, [bool]$Present, [string]$Detail) {
    $mark = if ($Present) { '仍存在' } else { '無' }
    $color = if ($Present) { 'Yellow' } else { 'Green' }
    Write-Host ("  {0,-34} {1}" -f $Label, $mark) -ForegroundColor $color
    if ($Present -and $Detail) { Write-Host "      $Detail" }
}
Write-Host ''
Write-Host "Hybrid Blocker $($f.version) - 殘留檢查" -ForegroundColor Cyan
Show '登錄機碼（Native Messaging）' $ownKey "$($f.registryKey) = $($f.registryValue)"
if ($f.registryOwner -eq 'stale') { Write-Host '      （指向的檔案已不存在，可能是資料夾搬移前的位置）' }
if ($f.registryOwner -eq 'other') { Write-Host "      另有一份 Hybrid Blocker 的註冊，不屬於這個資料夾：$($f.registryValue)" }
if ($parentOurs) { Show '空的上層機碼 NativeMessagingHosts' $true '安裝時由本程式建立' }
elseif ($f.emptyParentKey) { Write-Host '      註：HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts 存在且是空的；安裝記錄未指出是本程式建立，故不處理。' }
Show '常駐程式執行中' ($f.processes.Count -ne 0) "PID $($f.processes -join ', ')"
Show '系統匣圖示記錄（Windows 所寫）' ($f.trayRecords.Count -ne 0) ($f.trayRecords -join '; ')
Show 'Chrome 設定檔中的擴充功能資料' ($f.chromeTraces.Count -ne 0) (($f.chromeTraces | ForEach-Object { "$($_.Profile): $($_.Item)" }) -join '; ')
Show 'host-manifest.json' $f.hostManifest $HostManifest
Show 'data 資料夾（記錄、備份、對照設定檔）' $f.dataDir "$DataDir  對照設定檔：$($f.compareProfiles -join ', ')"
Write-Host ''
if ($left.Count -eq 0) {
    Write-Host '沒有發現殘留。剩下的只有這個資料夾本身，可直接刪除：' -ForegroundColor Green
    Write-Host "  $Root"
} else {
    Write-Host "仍有 $($left.Count) 項。執行 uninstall.cmd 可逐項處理。" -ForegroundColor Yellow
    if ($f.chromeTraces.Count -ne 0) { Write-Host '  Chrome 設定檔內的項目請在 chrome://extensions 移除擴充功能來清除（Chrome 執行中時，檔案內容可能尚未更新，關閉 Chrome 後再檢查一次）。' }
}
Write-Host '說明：Windows 自己保留的「曾執行過某程式」記錄（例如 Prefetch、相容性快取）不在此列，任何可攜式程式都會留下，本工具不處理。'
exit ([int]($left.Count -ne 0))
