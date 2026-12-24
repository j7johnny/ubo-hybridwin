# Hybrid Blocker - 安裝常駐程式的註冊（Native Messaging）
# 變更範圍：只在 HKEY_CURRENT_USER 新增一個機碼，並在本資料夾內寫入兩個檔案。
# 不需要系統管理員權限。可隨時用 uninstall.cmd 復原。
param([switch]$Yes, [switch]$SkipIntegrity)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Write-Host ''
Write-Host "Hybrid Blocker $($Version.version) - 安裝" -ForegroundColor Cyan
Write-Host "資料夾：$Root"
Write-Host ''

# 1. 檔案完整性
if (-not $SkipIntegrity) {
    # SHA256SUMS 是下載時的內容。擴充功能若已由常駐程式更新過，extension 資料夾自然與它不同
    # （每次更新的檔案在套用前已各自比對過 SHA-256），這時只核對其餘檔案。
    $extVersion = $null
    try { $extVersion = (Get-Content -LiteralPath (Join-Path $ExtensionDir 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version } catch { }
    $extUpdated = ($null -ne $extVersion -and $extVersion -ne $Version.version)
    $bad = 0; $count = 0; $skipped = 0
    foreach ($line in Get-Content -LiteralPath (Join-Path $Root 'SHA256SUMS') -Encoding UTF8) {
        if ($line -notmatch '^([0-9a-f]{64})  (.+)$') { continue }
        if ($extUpdated -and $Matches[2].StartsWith('extension/')) { $skipped++; continue }
        $count++
        $file = Join-Path $Root ($Matches[2] -replace '/', '\')
        if (-not (Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower() -ne $Matches[1]) {
            Write-Host "  檔案不符：$($Matches[2])" -ForegroundColor Red
            $bad++
        }
    }
    if ($bad -ne 0) { throw "有 $bad 個檔案與 SHA256SUMS 不符。請重新下載並解壓縮，不要繼續安裝。" }
    Write-Host "[1/4] 檔案完整性：$count 個檔案全部相符"
    if ($extUpdated) { Write-Host "      擴充功能已更新為 $extVersion（下載時為 $($Version.version)），略過 extension 資料夾的 $skipped 個檔案。" }
} else {
    Write-Host '[1/4] 檔案完整性：已略過（-SkipIntegrity）'
}
if (-not (Test-Path -LiteralPath $Exe)) { throw "找不到 $Exe" }
if ($Root -match '\\(Temp|Tmp)\\' -or $Root -like "$env:TEMP*") {
    Write-Host '  注意：這個資料夾看起來是暫存位置。請先把整個資料夾移到固定位置再安裝。' -ForegroundColor Yellow
}

# 2. 說明將要做的變更，取得同意
$before = Get-Footprint
Write-Host ''
Write-Host '[2/4] 即將進行的變更：'
Write-Host "  (a) 登錄檔：新增 $($before.registryKey)"
Write-Host "      預設值 = $HostManifest"
Write-Host "  (b) 檔案：寫入 $HostManifest"
Write-Host "  (c) 檔案：寫入 $RecordFile（安裝記錄，供解除安裝使用）"
Write-Host '  (d) 移除本資料夾內檔案的「來自網際網路」標記（只影響本資料夾）'
Write-Host '  不會變更：PATH、服務、排程、開機啟動、防火牆、憑證、系統代理、您的瀏覽器設定檔。'
if ($before.registryOwner -eq 'other') {
    Write-Host "  目前該機碼指向另一個資料夾的 Hybrid Blocker：$($before.registryValue)" -ForegroundColor Yellow
    Write-Host '  繼續的話會改為指向這個資料夾；另一份的常駐程式將不再被 Chrome 啟動。' -ForegroundColor Yellow
} elseif ($before.registryValue -and $before.registryValue -ne $HostManifest) {
    Write-Host "  目前該機碼已存在，值為：$($before.registryValue)（將被覆寫）" -ForegroundColor Yellow
}
Write-Host ''
if (-not (Confirm-Step '要進行以上變更嗎？' -Yes:$Yes)) { Write-Host '已取消，沒有做任何變更。'; exit 2 }

# 3. 執行。先確認常駐程式能在這台電腦上執行，再寫入登錄檔。
[IO.Directory]::CreateDirectory($DataDir) | Out-Null
Get-ChildItem -LiteralPath $Root -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
$selftest = & $Exe --selftest | Out-String
if ($LASTEXITCODE -ne 0) { Write-Host $selftest; throw '常駐程式自我測試失敗；尚未寫入登錄檔。' }
$manifestObject = [ordered]@{
    name            = $HostName
    description     = 'Hybrid Blocker companion (unofficial)'
    path            = $Exe
    type            = 'stdio'
    allowed_origins = @("chrome-extension://$ExtensionId/")
}
[IO.File]::WriteAllText($HostManifest, ($manifestObject | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
# 哪幾層上層機碼是本程式建立的：沿用先前安裝記錄的內容，再加上這次才不存在的。
$created = @(Get-CreatedKeys (Read-InstallRecord))
foreach ($k in $ChainKeys) {
    if (-not (Test-Path -LiteralPath $k) -and $created -notcontains $k) { $created += $k }
}
$record = [ordered]@{
    installedAt       = (Get-Date).ToUniversalTime().ToString('s') + 'Z'
    version           = $Version.version
    root              = $Root
    registryKey       = $before.registryKey
    createdKeys       = $created
    parentKeyExisted  = ($created -notcontains $ParentKey)
    previousValue     = $before.registryValue
}
[IO.File]::WriteAllText($RecordFile, ($record | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
New-Item -Path $HostKey -Force | Out-Null
Set-Item -LiteralPath $HostKey -Value $HostManifest
Write-Host '[3/4] 已完成註冊'

# 4. 驗證
$after = Get-Footprint
if ($after.registryValue -ne $HostManifest) { throw '驗證失敗：登錄值與預期不同' }
Write-Host '[4/4] 驗證通過：登錄值正確，常駐程式可執行'
Write-Host ''
Write-Host '接下來（在您的 Chrome 中手動進行）：' -ForegroundColor Cyan
Write-Host '  1. 網址列輸入 chrome://extensions'
Write-Host '  2. 開啟右上角「開發人員模式」'
Write-Host '  3. 按「載入未封裝項目」，選擇這個資料夾：'
Write-Host "     $ExtensionDir" -ForegroundColor Green
Write-Host '  4. 載入後工作列通知區域會出現 Hybrid Blocker 圖示（可能在「顯示隱藏的圖示」內）'
Write-Host ''
Write-Host '復原方式：先在 chrome://extensions 移除擴充功能，再執行 uninstall.cmd。'
exit 0
