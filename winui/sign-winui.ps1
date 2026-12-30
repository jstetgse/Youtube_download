param([string]$ReleaseFolder=(Join-Path $PSScriptRoot 'artifacts/per-user'))
$ErrorActionPreference='Stop'
$secret=Join-Path $PSScriptRoot '../../desktop/.release-secrets/ed25519.dpapi'
$secure=(Get-Content -LiteralPath $secret -Raw).Trim() | ConvertTo-SecureString
(ConvertFrom-SecureString $secure -AsPlainText) | node (Join-Path $PSScriptRoot 'sign-winui.mjs') $ReleaseFolder
if($LASTEXITCODE -ne 0){throw 'Signing failed'}
