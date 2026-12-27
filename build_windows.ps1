# Requires: PowerShell 7+, bun, Rust stable, Tauri CLI 2 (cargo install tauri-cli --version "^2"),
#           Inno Setup 6.6 or later (https://jrsoftware.org/isdl.php)
#           cargo-license is NOT needed (the licence list comes from cargo metadata)
# Purpose : Build the signed JmRemote Hub for Windows (installer + the app exe) into releases/<version>/
#
# The installer is an Inno Setup one (installer.iss), like the plugins'. The hub has no auto-updater:
# it must not reach the internet, so there is no updater key, latest.json or deploy step.
#
#   .\build_windows.ps1                 # signed with the shared Azure Key Vault certificate
#   .\build_windows.ps1 -SkipCodeSign   # unsigned (test builds)

[CmdletBinding()]
param(
  # Skip Authenticode signing (Azure Key Vault).
  [switch]$SkipCodeSign,
  # The AzureSignTool command or path (default: azuresigntool on PATH).
  [string]$AzureSignToolPath = "azuresigntool"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoDir = $PSScriptRoot
$HubDir = Join-Path $RepoDir 'hub'
$WebDir = Join-Path $RepoDir 'web'
$AppDir = Join-Path $HubDir 'apps\hub-tauri'
$SignScript = Join-Path $AppDir 'sign-azure.ps1'
$InstallerScript = Join-Path $RepoDir 'installer.iss'

# =========================
# Authenticode signing (Azure Key Vault + DigiCert): sign-azure.ps1 signs one file. It is called here
# for the app exe, and by Inno Setup for the uninstaller and the installer.
# =========================

function Assert-Command([string]$Name, [string]$Hint) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { throw "$Name not found. $Hint" }
}

function Assert-CodeSignPrereqs {
  if (-not (Get-Command $AzureSignToolPath -ErrorAction SilentlyContinue)) {
    throw "AzureSignTool ('$AzureSignToolPath') not found. Install it with 'dotnet tool install --global AzureSignTool', or pass -SkipCodeSign."
  }
  $hasSpEnv = $env:AZURE_CLIENT_ID -and $env:AZURE_TENANT_ID -and $env:AZURE_CLIENT_SECRET
  $hasAzCli = [bool](Get-Command az -ErrorAction SilentlyContinue)
  $hasAzPs = [bool](Get-Module -ListAvailable -Name Az.Accounts)
  if (-not ($hasSpEnv -or $hasAzCli -or $hasAzPs)) {
    throw "No Azure Key Vault credentials: set AZURE_CLIENT_ID/AZURE_TENANT_ID/AZURE_CLIENT_SECRET, run 'az login' or 'Connect-AzAccount', or pass -SkipCodeSign."
  }
  $authMode = if ($hasSpEnv) { "service principal (environment)" } elseif ($hasAzCli) { "Azure CLI session" } else { "Az PowerShell session" }
  Write-Host "  Code signing auth: $authMode" -ForegroundColor DarkCyan
}

function Resolve-InnoSetup {
  $c = Get-Command ISCC -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $path = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
  if (Test-Path -LiteralPath $path) { return $path }
  throw "Inno Setup not found. Install it from https://jrsoftware.org/isdl.php"
}

function Invoke-Checked([string]$What, [scriptblock]$Command) {
  & $Command
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" }
}

function Assert-Signed([string]$Path) {
  $sig = Get-AuthenticodeSignature -LiteralPath $Path
  if ($sig.Status -ne 'Valid') {
    throw "Authenticode signature not valid ($($sig.Status)): $($sig.StatusMessage)`n  $Path"
  }
  Write-Host "  Authenticode: Valid - $(Split-Path -Leaf $Path) ($($sig.SignerCertificate.Subject))" -ForegroundColor Green
}

# -----------------------------------------------------------------------------------------------

Write-Host "[1/6] Check tools" -ForegroundColor Cyan
Assert-Command bun 'Install bun (https://bun.sh).'
Assert-Command cargo 'Install Rust (https://rustup.rs).'
cargo tauri --version *> $null
if ($LASTEXITCODE -ne 0) { throw "Tauri CLI not found. Install it with: cargo install tauri-cli --version `"^2`"" }
$iscc = Resolve-InnoSetup
if ($SkipCodeSign) {
  Write-Host "  -SkipCodeSign: no Authenticode signing" -ForegroundColor Yellow
} else {
  Assert-CodeSignPrereqs
}

$version = [regex]::Match((Get-Content -LiteralPath (Join-Path $HubDir 'Cargo.toml') -Raw), '(?ms)^\[workspace\.package\].*?^version\s*=\s*"([^"]+)"').Groups[1].Value
if (-not $version) { throw "No [workspace.package] version in hub/Cargo.toml" }
Write-Host "  JmRemote Hub $version"

Write-Host "[2/6] Build the web bundles (phone page, hub window, licence list)" -ForegroundColor Cyan
Push-Location -LiteralPath $WebDir
try {
  Invoke-Checked 'bun install' { bun install --frozen-lockfile }
  Invoke-Checked 'phone page build' { bun run build }
  # build:admin regenerates src/admin/third-party-licenses.json first (fails on a missing text).
  Invoke-Checked 'hub window build' { bun run build:admin }
} finally {
  Pop-Location
}
$licenseDiff = git -C $RepoDir status --porcelain -- web/src/admin/third-party-licenses.json
if ($licenseDiff) {
  Write-Host "  Note: the licence list changed with the dependencies; commit web/src/admin/third-party-licenses.json." -ForegroundColor Yellow
}

Write-Host "[3/6] tauri build (Windows)" -ForegroundColor Cyan
Push-Location -LiteralPath $AppDir
try {
  Invoke-Checked 'tauri build' { cargo tauri build --no-bundle }
} finally {
  Pop-Location
}
$builtExe = Join-Path $HubDir 'target\release\jmremote-hub.exe'
if (-not (Test-Path -LiteralPath $builtExe)) { throw "App exe not found: $builtExe" }

$destDir = Join-Path $RepoDir "releases\$version"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null
$suffix = if ($SkipCodeSign) { '_unsigned' } else { '' }
$exeDest = Join-Path $destDir "JmRemoteHub_${version}_Windows_x64${suffix}.exe"
$setupName = "JmRemoteHub_${version}_Windows_Setup${suffix}"
$setupDest = Join-Path $destDir "$setupName.exe"

Write-Host "[4/6] App exe$(if (-not $SkipCodeSign) { ' (signed)' })" -ForegroundColor Cyan
Copy-Item -LiteralPath $builtExe -Destination $exeDest -Force
if (-not $SkipCodeSign) {
  Invoke-Checked 'signing the app exe' { & $SignScript $exeDest -AzureSignToolPath $AzureSignToolPath }
}

Write-Host "[5/6] Installer (Inno Setup$(if (-not $SkipCodeSign) { ', signed' }))" -ForegroundColor Cyan
$isccArgs = @('/Q', "/DMyAppVersion=$version", "/DHubExe=$exeDest", "/F$setupName")
if (-not $SkipCodeSign) {
  # Inno Setup's own placeholders: $q is a quotation mark, $f the (quoted) file to sign.
  $pwsh = (Get-Process -Id $PID).Path
  $isccArgs += '/DSign', ('/Shubsign=$q{0}$q -NoProfile -ExecutionPolicy Bypass -File $q{1}$q $f -AzureSignToolPath $q{2}$q' -f $pwsh, $SignScript, $AzureSignToolPath)
}
Invoke-Checked 'Inno Setup' { & $iscc @isccArgs $InstallerScript }

if (-not $SkipCodeSign) {
  Write-Host "[6/6] Verify signatures" -ForegroundColor Cyan
  Assert-Signed $exeDest
  Assert-Signed $setupDest
} else {
  Write-Host "[6/6] Signatures: skipped (-SkipCodeSign)" -ForegroundColor Yellow
}

Write-Host "Done" -ForegroundColor Green
Write-Host "  - Installer: $setupDest"
Write-Host "  - App exe  : $exeDest"
