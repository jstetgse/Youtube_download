$ErrorActionPreference = 'Stop'
$desktop = Split-Path $PSScriptRoot
Set-Location $desktop
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d{1,3}\.\d{1,3}\.\d{1,5}$') { throw 'A stable three-part version is required.' }
$output = "release/v$version"
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw 'TypeScript check failed.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'App build failed.' }
& .\node_modules\.bin\electron-builder.cmd --win portable --x64 --publish never "--config.directories.output=$output"
if ($LASTEXITCODE -ne 0) { throw 'Portable build failed.' }
& pwsh -NoProfile -File wpf-setup/build.ps1 -Version $version -AppRoot (Resolve-Path "$output/win-unpacked").Path
if ($LASTEXITCODE -ne 0) { throw 'WPF installer build failed.' }
Copy-Item -LiteralPath "wpf-setup/release/$version/Media-Downloader-WPF-Setup.exe" -Destination $output
& pwsh -NoProfile -File scripts/release-key.ps1 -ReleaseFolder (Resolve-Path $output).Path
if ($LASTEXITCODE -ne 0) { throw 'Release signing failed.' }
