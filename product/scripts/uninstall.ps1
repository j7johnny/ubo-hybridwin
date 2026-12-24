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

# 1. 登錄機碼。先刪除，Chrome 就不會在下一步之後又把常駐程式啟動起來。
switch ($f.registryOwner) {
    'none'  { Write-Host '登錄機碼：本來就不存在' }
    'other' {
        Write-Host "登錄機碼指向另一個資料夾的 Hybrid Blocker：$($f.registryValue)" -ForegroundColor Yellow
        Write-Host '那不是這個資料夾的安裝。刪除它會讓另一份的常駐程式無法被 Chrome 啟動。'
        if (-not $Yes -and (Confirm-Step '仍要刪除這個登錄機碼嗎？')) {
            Remove-Item -LiteralPath $HostKey -Force
            Write-Host "已刪除登錄機碼 $($f.registryKey)"
        } else {
            Write-Host '已保留該登錄機碼。'
        }
    }
    default {
        Remove-Item -LiteralPath $HostKey -Force
        Write-Host "已刪除登錄機碼 $($f.registryKey)"
    }
}
$record = Read-InstallRecord
if ($null -eq $record -and (Test-Path -LiteralPath $RecordFile)) {
    Write-Host '安裝記錄無法讀取；不會刪除任何上層機碼。' -ForegroundColor Yellow
}
$created = @(Get-CreatedKeys $record)
foreach ($k in @($ChainKeys[2], $ChainKeys[1], $ChainKeys[0])) {
    if ($created -contains $k -and (Test-EmptyKey $k)) {
        Remove-Item -LiteralPath $k -Force
        Write-Host "已刪除安裝時一併建立、現在已空的上層機碼 $($k -replace '^HKCU:', 'HKEY_CURRENT_USER')"
    }
}

# 2. 結束常駐程式（只結束位於本資料夾的那一個）
foreach ($p in Get-CompanionProcess) {
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
    Write-Host "已結束常駐程式（PID $($p.Id)）"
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
        try { Remove-Tree $DataDir; Write-Host '已刪除 data 資料夾' }
        catch { Write-Host "無法完整刪除 data 資料夾：$($_.Exception.Message)" -ForegroundColor Yellow; Write-Host '請關閉對照用瀏覽器後再執行一次。' }
    }
}

Write-Host ''
& (Join-Path $PSScriptRoot 'verify.ps1')
exit $LASTEXITCODE
