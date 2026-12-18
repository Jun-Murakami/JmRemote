# Signing wrapper that Tauri calls once per file through bundle.windows.signCommand (same as the
# Dialog series, sharing their Azure Key Vault certificate).
#
# Tauri asks to sign many PE files while bundling (the app exe, WiX's own DLLs, temporary files).
# Signing all of them in Azure Key Vault is slow, costs more and is pointless, so this is an
# allow list: only what is shipped is signed, everything else passes through with exit 0.
#   - the app exe : jmremote-hub.exe directly under target\...\release\
#   - the MSI     : *.msi
# Tauri does not re-verify after a custom signing command (it trusts the exit code), which is what
# makes the allow list work. build_windows_release.ps1 verifies the results itself.
#
# Authentication is -kvm (DefaultAzureCredential): AZURE_CLIENT_ID / AZURE_TENANT_ID /
# AZURE_CLIENT_SECRET (service principal) or an `az login` / Connect-AzAccount session. No secret
# is stored here.

param([Parameter(Mandatory = $true, Position = 0)][string]$FilePath)

$ErrorActionPreference = 'Stop'

$signPatterns = @(
    '\.msi$',                                  # MSI installer
    '[\\/]release[\\/]jmremote-hub\.exe$'      # the app exe (release root only)
)

$shouldSign = $false
foreach ($pat in $signPatterns) {
    if ($FilePath -match $pat) { $shouldSign = $true; break }
}

if (-not $shouldSign) {
    Write-Host "sign-azure: skip -> $FilePath"
    exit 0
}

Write-Host "sign-azure: signing -> $FilePath"
& azuresigntool sign `
    -kvu 'https://jun-codesign-kv.vault.azure.net/' `
    -kvc 'jun-codesigning-2026' `
    -kvm `
    -tr 'http://timestamp.digicert.com' `
    -td sha256 `
    -fd sha256 `
    "$FilePath"

exit $LASTEXITCODE
