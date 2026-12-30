param([switch]$SkipPortable)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '../..')
$tools=(Resolve-Path '../../desktop/wpf-setup/build').Path
$env:DOTNET_ROOT="$tools/dotnet"
$env:NUGET_PACKAGES=(Resolve-Path '.nuget').Path
$env:DOTNET_CLI_HOME=(Resolve-Path '.dotnet').Path
$dot="$tools/dotnet/dotnet.exe"
$wix="$tools/wix/wix.exe"
$bridge=(New-Item -ItemType Directory -Force artifacts/bridge).FullName
$release=(Resolve-Path artifacts/stable).Path
$msi=(Resolve-Path "$release/installer-2.0.30003/WinUI.msi").Path
if((Get-FileHash $msi).Hash -ne '84EC23AD91EF76665B5C723C0763ABD53E36E51F2F0548FAF983DEA2D56CDDDC'){throw "Expected the verified stable MSI"}
if((Get-FileHash "$release/Media-Downloader-WinUI-2.0.0-x64.zip").Hash -ne '01a6ac5e5904949396522e84a38474a95ba8a4c57fd9508083f9f048eea52b43'){throw 'Unexpected stable ZIP'}
$exeHash=(Get-FileHash artifacts/2.0.0/Release-x64/MediaDownloader.WinUI.exe).Hash
$dllHash=(Get-FileHash artifacts/2.0.0/Release-x64/MediaDownloader.WinUI.dll).Hash
"namespace MediaDownloader.Setup; internal static class PayloadHashes { internal const string Exe=`"$exeHash`", Dll=`"$dllHash`"; }" | Set-Content "$bridge/PayloadHashes.cs"
if(!$SkipPortable){
  & $dot publish installer/transition/Portable.csproj -c Release -o "$bridge/portable"
  if($LASTEXITCODE){throw 'Portable build failed'}
}
Copy-Item "$bridge/portable/Media-Downloader-Portable.exe" $release -Force
Push-Location installer
$lastTemp=$env:TEMP
$lastTmp=$env:TMP
try {
  & $dot publish SetupUi.csproj -c Release -o "$bridge/ui" -p:AcceptEula=wix7 -p:Platform=x64 -p:ElectronBridge=true "-p:BridgeHashes=$bridge/PayloadHashes.cs"
  if($LASTEXITCODE){throw 'UI build failed'}
  $env:TEMP=$env:TMP=(New-Item -ItemType Directory -Force "$bridge/temp").FullName
  & $wix build Bundle.wxs -acceptEula wix7 -arch x64 -d "InstallerVersion=2.0.30003" -d "MsiPath=$msi" -d "UiRoot=$bridge/ui" -o "$release/Media-Downloader-WPF-Setup.exe"
  if($LASTEXITCODE){throw 'Bridge build failed'}
} finally {
  $env:TEMP=$lastTemp
  $env:TMP=$lastTmp
  Pop-Location
}
