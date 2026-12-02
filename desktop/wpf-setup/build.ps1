param(
    [string]$Version = '1.0.4',
    [string]$AppRoot = (Join-Path $PSScriptRoot '../release/win-unpacked'),
    [string]$Dotnet = (Join-Path $PSScriptRoot 'build/dotnet/dotnet.exe'),
    [string]$Wix = (Join-Path $PSScriptRoot 'build/wix/wix.exe')
)
$ErrorActionPreference = 'Stop'
$AppRoot = (Resolve-Path -LiteralPath $AppRoot).Path
$Dotnet = (Resolve-Path -LiteralPath $Dotnet).Path
$Wix = (Resolve-Path -LiteralPath $Wix).Path
Set-Location $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $AppRoot 'Media Downloader.exe'))) { throw 'Electron executable is missing from AppRoot' }
if (-not (Test-Path -LiteralPath (Join-Path $AppRoot 'resources/app.asar'))) { throw 'Electron app.asar is missing from AppRoot' }
if ($Version -notmatch '^\d{1,3}\.\d{1,3}\.\d{1,5}$') { throw 'Enter a three-part MSI version' }
$Output = Join-Path $PSScriptRoot "release/$Version"
$env:DOTNET_ROOT = Split-Path $Dotnet
$env:DOTNET_CLI_HOME = Join-Path $PSScriptRoot 'build'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
$env:NUGET_PACKAGES = Join-Path $PSScriptRoot 'build/nuget'
$intermediate = Join-Path $PSScriptRoot "build/$Version"
$ui = Join-Path $intermediate 'publish-ui'
$msi = Join-Path $intermediate 'MediaDownloader.msi'
$setup = Join-Path $Output 'Media-Downloader-WPF-Setup.exe'
New-Item -ItemType Directory -Force $Output,$intermediate | Out-Null
& $Dotnet publish SetupUi.csproj -c Release -o $ui -p:AcceptEula=wix7
if ($LASTEXITCODE -ne 0) { throw 'WPF publish failed' }
& $Wix build Package.wxs AppFiles.wxs -acceptEula wix7 -arch x64 -d "InstallerVersion=$Version" -d "AppRoot=$AppRoot" -o $msi
if ($LASTEXITCODE -ne 0) { throw 'MSI build failed' }
& $Wix build Bundle.wxs -acceptEula wix7 -arch x64 -d "InstallerVersion=$Version" -d "MsiPath=$msi" -d "UiRoot=$ui" -o $setup
if ($LASTEXITCODE -ne 0) { throw 'Burn build failed' }
