param([switch]$Create, [string]$ReleaseFolder)
$ErrorActionPreference = 'Stop'
$desktop = Split-Path $PSScriptRoot
$secret = Join-Path $desktop '.release-secrets/ed25519.dpapi'
if ($Create) {
    $public = Join-Path $desktop 'src/release-key.ts'
    if ((Test-Path -LiteralPath $secret) -or (Test-Path -LiteralPath $public)) { throw 'An update signing key already exists. Keep the original key.' }
    $pair = node -e "const c=require('node:crypto'); const {publicKey,privateKey}=c.generateKeyPairSync('ed25519'); process.stdout.write(JSON.stringify({public:publicKey.export({format:'der',type:'spki'}).toString('base64'),private:privateKey.export({format:'pem',type:'pkcs8'})}))" | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$pair.private) { throw 'Key generation failed' }
    $encrypted = ConvertFrom-SecureString (ConvertTo-SecureString $pair.private -AsPlainText -Force)
    New-Item -ItemType Directory -Path (Split-Path $secret) -Force | Out-Null
    Set-Content -LiteralPath $secret -Value $encrypted
    Set-Content -LiteralPath $public -Value ("export const releasePublicKey = '{0}';" -f $pair.public)
} else {
    if (!$ReleaseFolder) { throw 'Specify the folder containing both Windows release artifacts.' }
    $secure = (Get-Content -LiteralPath $secret -Raw).Trim() | ConvertTo-SecureString
    (ConvertFrom-SecureString $secure -AsPlainText) | node (Join-Path $PSScriptRoot 'sign-release.mjs') $ReleaseFolder
    if ($LASTEXITCODE -ne 0) { throw 'Release signing failed' }
}
