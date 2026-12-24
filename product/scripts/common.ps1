# Hybrid Blocker - 共用函式（install / uninstall / verify 皆載入此檔）
# 只讀取資訊；不在此檔做任何變更。
Set-StrictMode -Version 2
$script:Root = Split-Path -Parent $PSScriptRoot
$script:Version = Get-Content -LiteralPath (Join-Path $Root 'VERSION.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$script:HostName = $Version.nativeHost
$script:ExtensionId = $Version.extensionId
$script:ParentKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts'
$script:HostKey = Join-Path $ParentKey $HostName
$script:Exe = Join-Path $Root 'companion\UboHybridCompanion.exe'
$script:HostManifest = Join-Path $Root 'companion\host-manifest.json'
$script:DataDir = Join-Path $Root 'data'
$script:RecordFile = Join-Path $DataDir 'install-record.json'
$script:ExtensionDir = Join-Path $Root 'extension'

function Confirm-Step([string]$Question, [switch]$Yes) {
    if ($Yes) { return $true }
    $answer = Read-Host "$Question [Y/N]"
    return $answer -match '^(y|yes|是)$'
}

function Get-RegistryDefault([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    return (Get-Item -LiteralPath $Path).GetValue('')
}

function Get-CompanionProcess {
    @(Get-Process -Name 'UboHybridCompanion' -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -eq $Exe } catch { $false }
    })
}

# Windows 11 為每個出現過的系統匣圖示保留一筆記錄（由 Windows 自己寫入）。
function Get-TrayRecords {
    $base = 'HKCU:\Control Panel\NotifyIconSettings'
    if (-not (Test-Path -LiteralPath $base)) { return @() }
    @(Get-ChildItem -LiteralPath $base -ErrorAction SilentlyContinue | Where-Object {
        $_.GetValue('ExecutablePath') -eq $Exe
    })
}

# 在 Chrome 設定檔中尋找本擴充功能留下的東西。只讀取，不修改。
function Get-ChromeTraces {
    $found = @()
    $userData = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
    if (-not (Test-Path -LiteralPath $userData)) { return $found }
    foreach ($profile in Get-ChildItem -LiteralPath $userData -Directory -ErrorAction SilentlyContinue) {
        if (-not (Test-Path -LiteralPath (Join-Path $profile.FullName 'Preferences'))) { continue }
        foreach ($file in 'Secure Preferences', 'Preferences') {
            $p = Join-Path $profile.FullName $file
            if ((Test-Path -LiteralPath $p) -and (Select-String -LiteralPath $p -SimpleMatch -Pattern $ExtensionId -Quiet)) {
                $found += [pscustomobject]@{ Profile = $profile.Name; Item = $file; Path = $p }
            }
        }
        foreach ($dir in 'Local Extension Settings', 'Sync Extension Settings', 'Extension Rules', 'Extension Scripts', 'Storage\ext') {
            $p = Join-Path (Join-Path $profile.FullName $dir) $ExtensionId
            if (Test-Path -LiteralPath $p) { $found += [pscustomobject]@{ Profile = $profile.Name; Item = $dir; Path = $p } }
        }
        $idb = Join-Path $profile.FullName 'IndexedDB'
        if (Test-Path -LiteralPath $idb) {
            foreach ($d in Get-ChildItem -LiteralPath $idb -Directory -Filter "chrome-extension_${ExtensionId}_*" -ErrorAction SilentlyContinue) {
                $found += [pscustomobject]@{ Profile = $profile.Name; Item = 'IndexedDB'; Path = $d.FullName }
            }
        }
    }
    return $found
}

function Get-Footprint {
    $parentExists = Test-Path -LiteralPath $ParentKey
    $siblings = if ($parentExists) { @(Get-ChildItem -LiteralPath $ParentKey -ErrorAction SilentlyContinue).Count } else { 0 }
    [pscustomobject]@{
        root            = $Root
        version         = $Version.version
        registryKey     = $HostKey -replace '^HKCU:', 'HKEY_CURRENT_USER'
        registryValue   = Get-RegistryDefault $HostKey
        parentKeyExists = $parentExists
        parentKeyOtherHosts = if (Test-Path -LiteralPath $HostKey) { $siblings - 1 } else { $siblings }
        hostManifest    = Test-Path -LiteralPath $HostManifest
        processes       = @(Get-CompanionProcess | ForEach-Object { $_.Id })
        trayRecords     = @(Get-TrayRecords | ForEach-Object { $_.Name })
        chromeTraces    = @(Get-ChromeTraces)
        dataDir         = Test-Path -LiteralPath $DataDir
        compareProfiles = @(if (Test-Path -LiteralPath (Join-Path $DataDir 'compare')) { Get-ChildItem -LiteralPath (Join-Path $DataDir 'compare') -Directory | ForEach-Object { $_.Name } })
    }
}
