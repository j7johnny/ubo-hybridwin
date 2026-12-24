# Hybrid Blocker - 解除安裝（復原 install.cmd 所做的變更，並清除本程式產生的資料）
param([switch]$Yes, [switch]$KeepData)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
$f = Get-Footprint
Write-Host ''
Write-Host "Hybrid Blocker $($f.version) - 解除安裝" -ForegroundColor Cyan
Write-Host "資料夾：$Root"
Write-Host ''

# 0. 擴充功能本身只能由您在 Chrome 內移除
if ($f.chromeTraces.Count -ne 0) {
    Write-Host '您的 Chrome 設定檔中仍有這個擴充功能：' -ForegroundColor Yellow
    $f.chromeTraces | ForEach-Object { Write-Host "  $($_.Profile): $($_.Item)" }
    Write-Host '請先到 chrome://extensions 對「Hybrid Blocker」按「移除」。'
    Write-Host 'Chrome 會一併刪除它的設定、自訂規則與所有儲存資料；本工具不會修改您的 Chrome 設定檔。'
    Write-Host '（若已移除但 Chrome 仍在執行，這份清單可能尚未更新。）'
    if (-not (Confirm-Step '仍要繼續解除安裝其餘部分嗎？' -Yes:$Yes)) { Write-Host '已取消，沒有做任何變更。'; exit 2 }
}

# 1. 結束常駐程式（只結束位於本資料夾的那一個）
foreach ($p in Get-CompanionProcess) {
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
    Write-Host "已結束常駐程式（PID $($p.Id)）"
}

# 2. 登錄機碼
if (Test-Path -LiteralPath $HostKey) {
    Remove-Item -LiteralPath $HostKey -Force
    Write-Host "已刪除登錄機碼 $($f.registryKey)"
} else {
    Write-Host '登錄機碼：本來就不存在'
}
$record = if (Test-Path -LiteralPath $RecordFile) { Get-Content -LiteralPath $RecordFile -Raw -Encoding UTF8 | ConvertFrom-Json } else { $null }
if ($record -and $record.parentKeyExisted -eq $false -and (Test-Path -LiteralPath $ParentKey) -and @(Get-ChildItem -LiteralPath $ParentKey).Count -eq 0 -and @((Get-Item -LiteralPath $ParentKey).Property).Count -eq 0) {
    Remove-Item -LiteralPath $ParentKey -Force
    Write-Host '已刪除安裝時一併建立、現在已空的上層機碼 NativeMessagingHosts'
}

# 3. 系統匣圖示記錄（Windows 自己寫入的；刪除與否皆無功能影響）
$tray = @(Get-TrayRecords)
if ($tray.Count -ne 0) {
    Write-Host ''
    Write-Host "Windows 為系統匣圖示保留了 $($tray.Count) 筆記錄（位於 HKEY_CURRENT_USER\Control Panel\NotifyIconSettings）。"
    if (Confirm-Step '要刪除這些指向本程式的記錄嗎？' -Yes:$Yes) {
        foreach ($k in $tray) { Remove-Item -LiteralPath $k.PSPath -Recurse -Force; Write-Host "  已刪除 $($k.PSChildName)" }
    }
}

# 4. 本程式在資料夾內產生的檔案
if (Test-Path -LiteralPath $HostManifest) { Remove-Item -LiteralPath $HostManifest -Force; Write-Host '已刪除 host-manifest.json' }
if ((Test-Path -LiteralPath $DataDir) -and -not $KeepData) {
    Write-Host ''
    Write-Host "data 資料夾內有：記錄檔、更新備份、對照用瀏覽器設定檔（$($f.compareProfiles -join ', ')）。"
    if (Confirm-Step '要刪除整個 data 資料夾嗎？（對照用瀏覽器視窗請先關閉）' -Yes:$Yes) {
        try { Remove-Item -LiteralPath $DataDir -Recurse -Force; Write-Host '已刪除 data 資料夾' }
        catch { Write-Host "無法完整刪除 data 資料夾：$($_.Exception.Message)" -ForegroundColor Yellow; Write-Host '請關閉對照用瀏覽器後再執行一次。' }
    }
}

Write-Host ''
& (Join-Path $PSScriptRoot 'verify.ps1')
exit $LASTEXITCODE
