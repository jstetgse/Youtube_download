param([string]$Dotnet='dotnet',[Parameter(Mandatory)][string]$ToolsDirectory)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$tools=[IO.Path]::GetFullPath($ToolsDirectory)
$release=Join-Path $root 'artifacts/2.0.0/Release-x64'
New-Item -ItemType Directory -Force (Join-Path $root 'artifacts/stable') | Out-Null
$zip=Join-Path $root 'artifacts/stable/Media-Downloader-WinUI-2.0.0-x64.zip'
$env:NUGET_PACKAGES=Join-Path $root '.nuget'
$env:DOTNET_CLI_HOME=Join-Path $root '.dotnet'
foreach($name in 'yt-dlp','ffmpeg','ffprobe','deno'){
    if(!(Test-Path -LiteralPath (Join-Path $tools "$name.exe") -PathType Leaf)){throw "Missing media tool: $name.exe"}
}
& $Dotnet build (Join-Path $root 'MediaDownloader.csproj') -c Debug -p:Platform=x64
if($LASTEXITCODE -ne 0){throw 'Debug build failed'}
& $Dotnet publish (Join-Path $root 'MediaDownloader.csproj') -c Release -p:Platform=x64 -o $release
if($LASTEXITCODE -ne 0){throw 'Release build failed'}
New-Item -ItemType Directory -Force (Join-Path $release 'tools') | Out-Null
foreach($name in 'yt-dlp','ffmpeg','ffprobe','deno'){Copy-Item -LiteralPath (Join-Path $tools "$name.exe") -Destination (Join-Path $release 'tools') -Force}
New-Item -ItemType Directory -Force (Join-Path $release 'notices') | Out-Null
Copy-Item (Join-Path $root '../desktop/notices/bundled/*') (Join-Path $release 'notices') -Recurse -Force
Copy-Item (Join-Path $root 'RELEASE-NOTES.md') $release -Force
Copy-Item (Join-Path $root 'README.md') $release -Force
Copy-Item (Join-Path $root 'TagLibSharp-LICENSE.txt') (Join-Path $release 'notices') -Force
Compress-Archive -Path (Join-Path $release '*') -DestinationPath $zip -CompressionLevel Optimal -Force
Get-FileHash -Algorithm SHA256 -LiteralPath $zip
