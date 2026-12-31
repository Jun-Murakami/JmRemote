# Requires: PowerShell 5.1 or 7, Inno Setup 6.6 or later (https://jrsoftware.org/isdl.php)
# Purpose : Pack JmRemote Hub and the eight JUCE plug-ins into one installer in releases/<version>/
#
# It builds none of them: it takes the finished installers of the hub (build_windows.ps1 here) and of the
# plug-ins (build_windows.ps1 in the repositories next to this one). See installer_all_in_one.iss.
#
#   .\build_all_in_one_windows.ps1                 # signed with the shared Azure Key Vault certificate
#   .\build_all_in_one_windows.ps1 -SkipCodeSign   # test build; the installers inside may be unsigned too

[CmdletBinding()]
param(
  # Skip Authenticode signing (Azure Key Vault), and accept unsigned installers.
  [switch]$SkipCodeSign,
  # The AzureSignTool command or path (default: azuresigntool on PATH).
  [string]$AzureSignToolPath = "azuresigntool"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoDir = $PSScriptRoot
$PluginsDir = Split-Path -Parent $RepoDir
$Products = 'MixCompare', 'ZeroEQ', 'ZeroComp', 'ZeroLimit', 'ZeroGate', 'ZeroStrip', 'TinyVU', 'TestTone'
$SignScript = Join-Path $RepoDir 'hub\apps\hub-tauri\sign-azure.ps1'
$InstallerScript = Join-Path $RepoDir 'installer_all_in_one.iss'

function Resolve-InnoSetup {
  $c = Get-Command ISCC -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $path = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
  if (Test-Path -LiteralPath $path) { return $path }
  throw "Inno Setup not found. Install it from https://jrsoftware.org/isdl.php"
}

function Assert-Signed([string]$Path) {
  $sig = Get-AuthenticodeSignature -LiteralPath $Path
  if ($sig.Status -ne 'Valid') {
    throw "Authenticode signature not valid ($($sig.Status)): $($sig.StatusMessage)`n  $Path"
  }
}

# The product's own AppId: the last {GUID} on the line that defines it
function Get-AppId([string]$Path) {
  $text = Get-Content -LiteralPath $Path -Raw
  $m = [regex]::Match($text, '(?m)^#define MyAppId "(\{[0-9A-F-]+\})"')
  if (-not $m.Success) { $m = [regex]::Match($text, '(?m)^AppId=\{(\{[0-9A-F-]+\})') }
  if (-not $m.Success) { throw "No AppId in $Path" }
  return $m.Groups[1].Value
}

Write-Host "[1/4] Check the installers to pack" -ForegroundColor Cyan
$iscc = Resolve-InnoSetup
if (-not $SkipCodeSign -and -not (Get-Command $AzureSignToolPath -ErrorAction SilentlyContinue)) {
  throw "AzureSignTool ('$AzureSignToolPath') not found. Install it with 'dotnet tool install --global AzureSignTool', or pass -SkipCodeSign."
}

$hubVersion = [regex]::Match((Get-Content -LiteralPath (Join-Path $RepoDir 'hub\Cargo.toml') -Raw), '(?ms)^\[workspace\.package\].*?^version\s*=\s*"([^"]+)"').Groups[1].Value
if (-not $hubVersion) { throw "No [workspace.package] version in hub/Cargo.toml" }
$hubSetup = Join-Path $RepoDir "releases\$hubVersion\JmRemoteHub_${hubVersion}_Windows_Setup.exe"
if ($SkipCodeSign -and -not (Test-Path -LiteralPath $hubSetup)) { $hubSetup = $hubSetup -replace '\.exe$', '_unsigned.exe' }

$list = @([pscustomobject]@{ Name = 'JmRemote Hub'; Version = $hubVersion; Setup = $hubSetup; Script = (Join-Path $RepoDir 'installer.iss') })
foreach ($name in $Products) {
  $dir = Join-Path $PluginsDir $name
  if (-not (Test-Path -LiteralPath "$dir\VERSION")) { throw "$name not found: its repository must be next to this one ($dir)" }
  $version = (Get-Content -LiteralPath "$dir\VERSION" -Raw).Trim()
  $list += [pscustomobject]@{ Name = $name; Version = $version; Setup = "$dir\releases\$version\${name}_${version}_Windows_Setup.exe"; Script = "$dir\installer.iss" }
}

$allInOne = Get-Content -LiteralPath $InstallerScript -Raw
foreach ($p in $list) {
  if (-not (Test-Path -LiteralPath $p.Setup)) { throw "$($p.Name) $($p.Version) has no installer yet. Run its build_windows.ps1 first.`n  $($p.Setup)" }
  if (-not $SkipCodeSign) { Assert-Signed $p.Setup }
  $appId = Get-AppId $p.Script
  if (-not $allInOne.Contains("'$appId'")) { throw "$($p.Name) has the AppId $appId, which installer_all_in_one.iss does not know" }
  $setup = Get-Item -LiteralPath $p.Setup
  if ($setup.LastWriteTime -lt (Get-Item -LiteralPath $p.Script).LastWriteTime) {
    Write-Host "  Note: $($p.Name)'s installer is older than its installer.iss" -ForegroundColor Yellow
  }
  Write-Host ("  {0,-13} {1,-7} {2,6:N1} MB  {3:yyyy-MM-dd HH:mm}" -f $p.Name, $p.Version, ($setup.Length / 1MB), $setup.LastWriteTime)
}

Write-Host "[2/4] Licence texts" -ForegroundColor Cyan
# The installers inside run without their windows, so their licences are shown here.
$agpl = Get-Content -LiteralPath (Join-Path $PluginsDir "$($Products[0])\LICENSE") -Raw
foreach ($name in $Products) {
  $other = Get-Content -LiteralPath (Join-Path $PluginsDir "$name\LICENSE") -Raw
  if (($other -replace '\s+', ' ').Trim() -ne ($agpl -replace '\s+', ' ').Trim()) { throw "$name has another licence text than $($Products[0])" }
}
$line = '-' * 78
$licenses = Join-Path ([IO.Path]::GetTempPath()) "jmremote-all-in-one-licenses-$PID.txt"
# The AGPL asks for the way to the source code next to the program.
$sources = (@('JmRemote') + $Products | ForEach-Object { "  https://github.com/Jun-Murakami/$_" }) -join "`n"
$text = "JmRemote Hub is under the MIT License.`n`nThe plug-ins ($($Products -join ', ')) are under the GNU Affero General Public License, version 3 or later.`n`n" +
  "They are separate programs that this installer only brings together. The source code of each version is at:`n$sources`n`nBoth licences follow.`n`n$line`n`n" +
  (Get-Content -LiteralPath (Join-Path $RepoDir 'LICENSE') -Raw).Trim() + "`n`n$line`n`n" + $agpl.Trim() + "`n"
[IO.File]::WriteAllText($licenses, ($text -replace "`r?`n", "`r`n"), (New-Object Text.UTF8Encoding $true))

Write-Host "[3/4] Installer (Inno Setup$(if (-not $SkipCodeSign) { ', signed' }))" -ForegroundColor Cyan
$suffix = if ($SkipCodeSign) { '_unsigned' } else { '' }
$dest = Join-Path $RepoDir "releases\$hubVersion\JmRemote_AllInOne_${hubVersion}_Windows_Setup${suffix}.exe"
try {
  $isccArgs = @('/Q', "/DHubVersion=$hubVersion", "/DHubSetup=$hubSetup", "/DLicenses=$licenses")
  if ($suffix) { $isccArgs += "/DSuffix=$suffix" }
  & $iscc @isccArgs $InstallerScript
  if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed (exit $LASTEXITCODE)" }
} finally {
  Remove-Item -LiteralPath $licenses -ErrorAction SilentlyContinue
}

if ($SkipCodeSign) {
  Write-Host "[4/4] Signature: skipped (-SkipCodeSign)" -ForegroundColor Yellow
} else {
  Write-Host "[4/4] Sign" -ForegroundColor Cyan
  & $SignScript $dest -AzureSignToolPath $AzureSignToolPath
  if ($LASTEXITCODE -ne 0) { throw "signing the installer failed (exit $LASTEXITCODE)" }
  Assert-Signed $dest
}

Write-Host "Done" -ForegroundColor Green
Write-Host ("  - {0} ({1:N1} MB)" -f $dest, ((Get-Item -LiteralPath $dest).Length / 1MB))
