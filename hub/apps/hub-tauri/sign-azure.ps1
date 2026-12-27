# Signs one file with the shared Azure Key Vault certificate. build_windows.ps1 calls it for the app
# exe, and Inno Setup (installer.iss: SignTool) for the uninstaller and the installer.
#
# Authentication is -kvm (DefaultAzureCredential): AZURE_CLIENT_ID / AZURE_TENANT_ID /
# AZURE_CLIENT_SECRET (service principal) or an `az login` / Connect-AzAccount session. No secret
# is stored here.

param(
    [Parameter(Mandatory = $true, Position = 0)][string]$FilePath,
    [string]$AzureSignToolPath = 'azuresigntool'
)

$ErrorActionPreference = 'Stop'

& $AzureSignToolPath sign `
    -kvu 'https://jun-codesign-kv.vault.azure.net/' `
    -kvc 'jun-codesigning-2026' `
    -kvm `
    -tr 'http://timestamp.digicert.com' `
    -td sha256 `
    -fd sha256 `
    "$FilePath"

exit $LASTEXITCODE
