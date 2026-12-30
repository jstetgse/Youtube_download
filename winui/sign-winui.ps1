param([string]$ReleaseFolder=(Join-Path $PSScriptRoot 'artifacts/stable'))
$ErrorActionPreference='Stop'
$secret=Join-Path $PSScriptRoot '../../desktop/.release-secrets/ed25519.dpapi'
$secure=(Get-Content -LiteralPath $secret -Raw).Trim() | ConvertTo-SecureString
(ConvertFrom-SecureString $secure -AsPlainText) | node (Join-Path $PSScriptRoot 'sign-winui.mjs') $ReleaseFolder
if($LASTEXITCODE -ne 0){throw 'Signing failed'}
$assets=Get-ChildItem -LiteralPath $ReleaseFolder -File | Where-Object Extension -in '.exe','.zip','.json','.sig'
if($assets.Count -ne 8){throw "Unexpected release assets"}
$assets | Sort-Object Name | ForEach-Object { "$((Get-FileHash -LiteralPath $_.FullName).Hash.ToLowerInvariant())  $($_.Name)" } | Set-Content (Join-Path $ReleaseFolder 'SHA256SUMS.txt') -Encoding ascii
