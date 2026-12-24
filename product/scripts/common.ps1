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
# 登錄機碼的上層路徑，由外到內。安裝時若其中某一層不存在會一併建立，並記在安裝記錄裡；
# 解除安裝只會刪除「記錄為本程式建立、且現在是空的」那幾層。
$script:ChainKeys = @('HKCU:\Software\Google', 'HKCU:\Software\Google\Chrome', $ParentKey)

function Confirm-Step([string]$Question, [switch]$Yes) {
    if ($Yes) { return $true }
    $answer = Read-Host "$Question [Y/N]"
    return $answer -match '^(y|yes|是)$'
}

function Get-RegistryDefault([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    return (Get-Item -LiteralPath $Path).GetValue('')
}

# 機碼存在、且沒有任何子機碼與值
function Test-EmptyKey([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $false }
    $key = Get-Item -LiteralPath $Path
    return ($key.SubKeyCount -eq 0 -and $key.ValueCount -eq 0)
}

# 安裝記錄；不存在或內容損壞時回傳 $null
function Read-InstallRecord {
    if (-not (Test-Path -LiteralPath $RecordFile)) { return $null }
    try { return (Get-Content -LiteralPath $RecordFile -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}

function Get-RecordValue($Record, [string]$Name) {
    if ($null -eq $Record) { return $null }
    $p = $Record.PSObject.Properties[$Name]
    if ($null -eq $p) { return $null }
    return $p.Value
}

# 安裝記錄中「由本程式建立」的上層機碼。只接受 $ChainKeys 內的路徑。
function Get-CreatedKeys($Record) {
    $keys = @()
    $listed = Get-RecordValue $Record 'createdKeys'
    if ($null -ne $listed) { $keys += @($listed) }
    elseif ((Get-RecordValue $Record 'parentKeyExisted') -eq $false) { $keys += $ParentKey }   # 0.5.2 以前的記錄格式
    $keys | Where-Object { $ChainKeys -contains $_ }
}

# 登錄機碼屬於誰：none（不存在）、ours（指向本資料夾，或是空的）、
# stale（指向已不存在的檔案，例如資料夾搬移前的位置）、other（指向另一份仍存在的 Hybrid Blocker）
function Get-RegistryOwner {
    if (-not (Test-Path -LiteralPath $HostKey)) { return 'none' }
    $value = Get-RegistryDefault $HostKey
    if ([string]::IsNullOrEmpty($value) -or $value -eq $HostManifest) { return 'ours' }
    try { if (Test-Path -LiteralPath $value) { return 'other' } } catch { }
    return 'stale'
}

# 刪除整個資料夾，但遇到連結（junction、符號連結）只刪除連結本身，不進入它指向的位置。
function Remove-Tree([string]$Path) {
    $attributes = [IO.File]::GetAttributes($Path)
    $isDirectory = ($attributes -band [IO.FileAttributes]::Directory) -ne 0
    if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        if ($isDirectory) { [IO.Directory]::Delete($Path, $false) } else { [IO.File]::Delete($Path) }
        return
    }
    if ($isDirectory) {
        foreach ($child in [IO.Directory]::GetFileSystemEntries($Path)) { Remove-Tree $child }
        [IO.Directory]::Delete($Path, $false)
        return
    }
    if (($attributes -band [IO.FileAttributes]::ReadOnly) -ne 0) { [IO.File]::SetAttributes($Path, [IO.FileAttributes]::Normal) }
    [IO.File]::Delete($Path)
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
        registryOwner   = Get-RegistryOwner
        emptyParentKey  = Test-EmptyKey $ParentKey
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
