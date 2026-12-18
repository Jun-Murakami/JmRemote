# Requires: PowerShell 7+, bun, Rust stable, Tauri CLI 2 (cargo install tauri-cli --version "^2"),
#           cargo-license is NOT needed (the licence list comes from cargo metadata)
# Purpose : Build the signed JmRemote Hub for Windows (MSI + the app exe) into hub/releases/<version>/
#
# Based on the Dialog series' build_windows_release.ps1 (signing, config override, log filter).
# Unlike those apps the hub has no auto-updater: it must not reach the internet, so there is no
# updater key, latest.json or deploy step.
#
#   .\build_windows_release.ps1                 # signed with the shared Azure Key Vault certificate
#   .\build_windows_release.ps1 -SkipCodeSign   # unsigned (test builds)

[CmdletBinding()]
param(
  # Skip Authenticode signing (Azure Key Vault).
  [switch]$SkipCodeSign,
  # The AzureSignTool command or path (default: azuresigntool on PATH).
  [string]$AzureSignToolPath = "azuresigntool"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$HubDir = $PSScriptRoot
$RepoDir = Split-Path -Parent $HubDir
$WebDir = Join-Path $RepoDir 'web'
$AppDir = Join-Path $HubDir 'apps\hub-tauri'
$TauriConfPath = Join-Path $AppDir 'tauri.conf.json'
$BuildLog = Join-Path $HubDir 'tauri-build.log'

# =========================
# Authenticode signing (Azure Key Vault + DigiCert), as in the Dialog series.
# tauri.conf.json's bundle.windows.signCommand has tauri build sign the exe, then the MSI;
# apps/hub-tauri/sign-azure.ps1 limits it to those two (allow list). Build-time-only settings
# (absolute paths, or no signing with -SkipCodeSign) go in a temporary JSON merged with
# `tauri build --config`, so tauri.conf.json itself is never rewritten.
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

# Absolute PowerShell path (the bundler's child process may not have pwsh on PATH).
function Resolve-PwshPath {
  foreach ($name in @('pwsh', 'powershell')) {
    $c = Get-Command $name -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
  }
  $fallback = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  if (Test-Path -LiteralPath $fallback) { return $fallback }
  throw "No PowerShell executable (pwsh/powershell) found."
}

# The temporary config merged over tauri.conf.json (JSON Merge Patch: null removes signCommand).
function New-BuildConfigOverride {
  if ($SkipCodeSign) {
    $signCommand = $null
    Write-Host "  -SkipCodeSign: building without signCommand." -ForegroundColor Yellow
  } else {
    $conf = Get-Content -LiteralPath $TauriConfPath -Raw | ConvertFrom-Json
    $sc = $conf.bundle.windows.signCommand
    $wrapperPath = Join-Path $AppDir 'sign-azure.ps1'
    $signArgs = @($sc.args | ForEach-Object { if ($_ -like '*sign-azure.ps1') { $wrapperPath } else { $_ } })
    $signCommand = [ordered]@{ cmd = (Resolve-PwshPath); args = $signArgs }
  }
  $override = @{ bundle = @{ windows = @{ signCommand = $signCommand } } }
  $path = Join-Path ([System.IO.Path]::GetTempPath()) "jmremote-hub-build-$([guid]::NewGuid()).json"
  [System.IO.File]::WriteAllText($path, ($override | ConvertTo-Json -Depth 10), [System.Text.UTF8Encoding]::new($false))
  return $path
}

# tauri build (MSI only), with the signing phase's verbose verification noise kept out of the
# console. The full output goes to tauri-build.log (its tail is shown on failure).
function Invoke-FilteredTauriBuild([string]$ConfigOverridePath) {
  $dropPatterns = @(
    '^File: ', 'Successfully verified:', 'SignTool Error: No signature found',
    '^\s*Number of errors:\s*\d+\s*$', '^Index\s+Algorithm\s+Timestamp', '^=+\s*$',
    'with a custom signing command\s*$', '^\s+Signing [A-Za-z]:[\\/]',
    'Signing Output of signing command:', 'sign-azure: skip', '^\s*$'
  )
  Push-Location -LiteralPath $AppDir
  try {
    cargo tauri build --bundles msi --config $ConfigOverridePath 2>&1 | Tee-Object -FilePath $BuildLog | ForEach-Object {
      $line = if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.ToString() } else { [string]$_ }
      $drop = $false
      foreach ($p in $dropPatterns) { if ($line -match $p) { $drop = $true; break } }
      if (-not $drop) { Write-Host $line }
    }
    $code = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($code -ne 0) {
    Write-Host "--- tauri build failed. Last 40 lines (full log: $BuildLog) ---" -ForegroundColor Red
    Get-Content -LiteralPath $BuildLog -Tail 40 | ForEach-Object { Write-Host $_ }
    throw "tauri build failed (exit $code)"
  }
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

Write-Host "[3/6] tauri build (Windows, MSI$(if (-not $SkipCodeSign) { ', signed' }))" -ForegroundColor Cyan
$configOverridePath = New-BuildConfigOverride
try {
  Invoke-FilteredTauriBuild $configOverridePath
} finally {
  Remove-Item -LiteralPath $configOverridePath -ErrorAction SilentlyContinue
}

Write-Host "[4/6] Locate the artifacts" -ForegroundColor Cyan
$releaseDir = Join-Path $HubDir 'target\release'
$exe = Join-Path $releaseDir 'jmremote-hub.exe'
$msi = Get-ChildItem -LiteralPath (Join-Path $releaseDir 'bundle\msi') -Filter "*_${version}_x64_*.msi" |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not (Test-Path -LiteralPath $exe)) { throw "App exe not found: $exe" }
if (-not $msi) { throw "MSI for $version not found in $releaseDir\bundle\msi" }
Write-Host "  exe: $exe"
Write-Host "  MSI: $($msi.FullName)"

if (-not $SkipCodeSign) {
  Write-Host "[5/6] Verify signatures" -ForegroundColor Cyan
  Assert-Signed $exe
  Assert-Signed $msi.FullName
} else {
  Write-Host "[5/6] Signatures: skipped (-SkipCodeSign)" -ForegroundColor Yellow
}

Write-Host "[6/6] Copy to hub/releases/$version" -ForegroundColor Cyan
$destDir = Join-Path $HubDir "releases\$version"
New-Item -ItemType Directory -Force -Path $destDir | Out-Null
$suffix = if ($SkipCodeSign) { '_unsigned' } else { '' }
$msiDest = Join-Path $destDir "JmRemoteHub_${version}_Windows_x64${suffix}.msi"
$exeDest = Join-Path $destDir "JmRemoteHub_${version}_Windows_x64${suffix}.exe"
Copy-Item -LiteralPath $msi.FullName -Destination $msiDest -Force
Copy-Item -LiteralPath $exe -Destination $exeDest -Force

Write-Host "Done" -ForegroundColor Green
Write-Host "  - Installer: $msiDest"
Write-Host "  - App exe  : $exeDest"
