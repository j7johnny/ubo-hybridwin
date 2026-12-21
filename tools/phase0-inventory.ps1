<#
.SYNOPSIS
  Phase 0 read-only inventory for the uBO Hybrid project.

.DESCRIPTION
  Reads tool and browser versions. Does not install, modify, or elevate.
  The ONLY write is one text report under <project>\reports\.
  Run from the project root in a normal (non-admin) PowerShell:
      powershell -NoProfile -ExecutionPolicy Bypass -File tools\phase0-inventory.ps1
  "-ExecutionPolicy Bypass" applies to this single process only.

  NOTE: this script has not been executed on Windows by its author. Read it first.
#>
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'reports'
$out = Join-Path $outDir ("phase0-inventory-{0}.txt" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
$lines = New-Object System.Collections.Generic.List[string]
function Add([string]$s) { $lines.Add($s) }

Add "# uBO Hybrid Phase 0 inventory (read-only)"
Add ("date_utc: " + (Get-Date).ToUniversalTime().ToString('s') + 'Z')

Add "`n## OS"
try {
  $os = Get-CimInstance Win32_OperatingSystem
  Add ("caption: " + $os.Caption)
  Add ("version: " + $os.Version + " build " + $os.BuildNumber)
  Add ("arch: " + $os.OSArchitecture)
} catch { Add "os: Unknown ($($_.Exception.Message))" }
Add ("powershell: " + $PSVersionTable.PSVersion.ToString())
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Add ("running_elevated: " + $admin)

Add "`n## Tools on PATH (version only; nothing is installed)"
$tools = @(
  @('git','--version'), @('node','--version'), @('npm','--version'),
  @('python','--version'), @('py','--version'), @('uv','--version'),
  @('dotnet','--version'), @('docker','--version'), @('gh','--version'),
  @('wsl','--status')
)
foreach ($t in $tools) {
  $cmd = Get-Command $t[0] -ErrorAction SilentlyContinue
  if ($null -eq $cmd) { Add ("{0}: absent" -f $t[0]); continue }
  try {
    $v = (& $t[0] $t[1] 2>&1 | Select-Object -First 1)
    Add ("{0}: {1}  [{2}]" -f $t[0], $v, $cmd.Source)
  } catch { Add ("{0}: present, version Unknown" -f $t[0]) }
}

Add "`n## Browsers (file version only; profiles are not opened)"
$candidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Mozilla Firefox\firefox.exe",
  "${env:ProgramFiles(x86)}\Mozilla Firefox\firefox.exe"
)
foreach ($p in $candidates) {
  if ($p -and (Test-Path $p)) {
    Add ("{0}: {1}" -f $p, (Get-Item $p).VersionInfo.ProductVersion)
  }
}

Add "`n## Baseline for later before/after comparison (read-only)"
Add ("user_PATH_entries: " + ([Environment]::GetEnvironmentVariable('Path','User') -split ';' | Where-Object { $_ }).Count)
Add ("machine_PATH_entries: " + ([Environment]::GetEnvironmentVariable('Path','Machine') -split ';' | Where-Object { $_ }).Count)
foreach ($k in @('HKCU:\Software\Google\Chrome\NativeMessagingHosts','HKLM:\Software\Google\Chrome\NativeMessagingHosts')) {
  if (Test-Path $k) {
    $names = (Get-ChildItem $k -ErrorAction SilentlyContinue | ForEach-Object { $_.PSChildName }) -join ', '
    Add ("{0}: {1}" -f $k, $names)
  } else { Add ("{0}: key absent" -f $k) }
}
try {
  $px = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction Stop
  Add ("system_proxy_enabled: " + $px.ProxyEnable)
} catch { Add "system_proxy_enabled: Unknown" }
try {
  Add ("user_root_cert_count: " + (Get-ChildItem Cert:\CurrentUser\Root).Count)
} catch { Add "user_root_cert_count: Unknown" }

Add "`n## Free disk space on project drive"
try {
  $drive = (Get-Item $root).PSDrive
  Add ("{0}: {1:N1} GB free" -f $drive.Name, ($drive.Free / 1GB))
} catch { Add "disk: Unknown" }

if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
$lines | Set-Content -Path $out -Encoding UTF8
Write-Host "Report written to: $out"
Write-Host "No other location was written by this script."
