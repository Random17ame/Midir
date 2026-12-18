$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Wrangler { & npx.cmd --yes wrangler@4 @args; if ($LASTEXITCODE -ne 0) { throw 'Wrangler command failed. See output above.' } }
Write-Host 'Enable R2 in the Cloudflare dashboard first. R2 can incur usage charges. Use a separate private bucket.'
Wrangler login
# Deploy provisions the bucket if it does not already exist. Without a secret uploads are disabled.
Wrangler deploy
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes); $rng.Dispose()
$key = [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
$key | & npx.cmd --yes wrangler@4 secret put UPLOAD_KEY
if ($LASTEXITCODE -ne 0) { throw 'Secret installation failed. Uploads remain unavailable until configured.' }
Write-Host 'Copy the deployed HTTPS workers.dev URL from above and the following key into Midir Settings > Share Links. Keep this key private. Running setup again rotates it.'
Write-Host $key
