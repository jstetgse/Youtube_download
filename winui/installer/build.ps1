param([string]$Version="2.0.30002",[string]$Label="2.0.0-rc01",[string]$Payload="2.0.0-rc01")
$ErrorActionPreference="Stop"
Set-Location $PSScriptRoot
$ToolRoot=(Resolve-Path "../../../desktop/wpf-setup/build").Path
$Dotnet="$ToolRoot/dotnet/dotnet.exe"
$Wix="$ToolRoot/wix/wix.exe"
$AppRoot=(Resolve-Path "../artifacts/$Payload/Release-x64").Path
$env:DOTNET_ROOT=Split-Path $Dotnet
$env:DOTNET_CLI_HOME=(Resolve-Path "../.dotnet").Path
$env:NUGET_PACKAGES=(Resolve-Path "../.nuget").Path
$Output=Join-Path (Resolve-Path "../artifacts").Path "per-user"
$intermediate=Join-Path $Output "installer-$Version"
$ui=Join-Path $intermediate "ui"
$msi=Join-Path $intermediate "WinUI.msi"
$setup=Join-Path $Output "Media-Downloader-Setup-$Label-x64.exe"
if(Test-Path "$AppRoot/MediaDownloader.WinUI.exe" -PathType Leaf) {
  if(Get-ChildItem $AppRoot -Recurse -Force -Attributes ReparsePoint){throw "Invalid payload link"}
}else{throw "Missing app"}
New-Item -ItemType Directory -Force $Output,$intermediate | Out-Null
& $Dotnet publish SetupUi.csproj -c Release -o $ui -p:AcceptEula=wix7 -p:Platform=x64
if ($LASTEXITCODE -ne 0) { throw 'WinUI publish failed' }
& $Wix build Package.wxs AppFiles.wxs -acceptEula wix7 -arch x64 -d "InstallerVersion=$Version" -d "AppRoot=$AppRoot" -o $msi
if ($LASTEXITCODE -ne 0) { throw 'MSI build failed' }
& $Wix build Bundle.wxs -acceptEula wix7 -arch x64 -d "InstallerVersion=$Version" -d "MsiPath=$msi" -d "UiRoot=$ui" -o $setup
if ($LASTEXITCODE -ne 0) { throw 'Burn build failed' }
