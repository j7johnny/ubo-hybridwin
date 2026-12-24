# Build the companion with the C# compiler that ships with Windows
# (.NET Framework 4.x). No SDK, no NuGet, nothing installed.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File native\companion\build.ps1 -Out <dir> -Version <x.y.z> -ExtensionId <id> -Repo <owner/name>
param(
    [Parameter(Mandatory = $true)][string]$Out,
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$ExtensionId,
    [Parameter(Mandatory = $true)][string]$Repo
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^[0-9.]+$' -or $ExtensionId -notmatch '^[a-p]{32}$' -or $Repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { throw 'invalid build parameters' }
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'csc.exe of .NET Framework 4 was not found' }
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$info = Join-Path $Out 'BuildInfo.cs'
@"
internal static class BuildInfo
{
    public const string CompanionVersion = "$Version";
    public const string ExtensionId = "$ExtensionId";
    public const string Repo = "$Repo";
}
"@ | Set-Content -LiteralPath $info -Encoding UTF8
$exe = Join-Path $Out 'UboHybridCompanion.exe'
& $csc /nologo /target:winexe /optimize+ /warn:4 /platform:anycpu "/out:$exe" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    (Join-Path $PSScriptRoot 'Companion.cs') $info
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }
Remove-Item -LiteralPath $info
Write-Host "built $exe ($((Get-Item $exe).Length) bytes) with $csc"
