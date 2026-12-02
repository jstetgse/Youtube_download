$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$root = Join-Path $PWD 'tools-bin'
$staging = Join-Path $PWD 'build/tool-downloads'
New-Item -ItemType Directory -Force $root,$staging,'assets' | Out-Null
function Fetch($Url, $Name) {
  $file = Join-Path $staging $Name
  if (-not (Test-Path -LiteralPath $file)) {
    $temp = "$file.part"
    curl.exe -fLsS --retry 2 --max-time 240 $Url -o $temp
    if ($LASTEXITCODE -ne 0) { throw "Failed to retrieve $Name" }
    Move-Item -LiteralPath $temp -Destination $file -Force
  }
  return $file
}
$yt = Invoke-RestMethod 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
$ytAsset = $yt.assets | Where-Object name -eq 'yt-dlp.exe'
$hashAsset = $yt.assets | Where-Object name -eq 'SHA2-256SUMS'
$exe = Fetch $ytAsset.browser_download_url "yt-dlp-$($yt.tag_name).exe"
$sum = Fetch $hashAsset.browser_download_url "yt-dlp-$($yt.tag_name)-sha.txt"
$line = Get-Content $sum | Where-Object { $_ -match '^([a-f0-9]{64})\s+\*?yt-dlp\.exe$' }
if (-not $line -or (Get-FileHash $exe).Hash -ne ($line -split '\s+')[0]) { throw 'yt-dlp checksum mismatch' }
Copy-Item $exe (Join-Path $root 'yt-dlp.exe') -Force
$deno = Invoke-RestMethod 'https://api.github.com/repos/denoland/deno/releases/latest'
$denoAsset = $deno.assets | Where-Object name -eq 'deno-x86_64-pc-windows-msvc.zip'
$denoZip = Fetch $denoAsset.browser_download_url "deno-$($deno.tag_name).zip"
if (-not $denoAsset.digest -or ('sha256:' + (Get-FileHash $denoZip).Hash) -ne $denoAsset.digest) { throw 'Deno checksum mismatch' }
Expand-Archive -LiteralPath $denoZip -DestinationPath $root -Force
$ff = Invoke-RestMethod 'https://api.github.com/repos/GyanD/codexffmpeg/releases/latest'
$ffAsset = $ff.assets | Where-Object name -eq 'ffmpeg-release-essentials.zip'
if (-not $ffAsset) { $ffAsset = $ff.assets | Where-Object name -like '*essentials_build.zip' | Select-Object -First 1 }
$ffZip = Fetch $ffAsset.browser_download_url "ffmpeg-$($ff.tag_name).zip"
if (-not $ffAsset.digest -or ('sha256:' + (Get-FileHash $ffZip).Hash) -ne $ffAsset.digest) { throw 'FFmpeg checksum mismatch' }
Expand-Archive -LiteralPath $ffZip -DestinationPath (Join-Path $staging 'ffmpeg') -Force
$ffBin = Get-ChildItem (Join-Path $staging 'ffmpeg') -Filter ffmpeg.exe -Recurse | Select-Object -First 1
foreach ($name in 'ffmpeg.exe','ffprobe.exe') { Copy-Item (Join-Path $ffBin.Directory.FullName $name) $root -Force }
$ffDir = $ffBin.Directory.Parent.FullName
New-Item -ItemType Directory -Force 'notices/bundled' | Out-Null
Copy-Item (Join-Path $ffDir 'LICENSE') 'notices/bundled/FFmpeg-LICENSE.txt' -Force
Copy-Item (Fetch "https://raw.githubusercontent.com/denoland/deno/$($deno.tag_name)/LICENSE.md" "deno-$($deno.tag_name)-license.txt") 'notices/bundled/Deno-LICENSE.txt' -Force
Copy-Item (Fetch "https://raw.githubusercontent.com/yt-dlp/yt-dlp/$($yt.tag_name)/LICENSE" "yt-dlp-$($yt.tag_name)-license.txt") 'notices/bundled/yt-dlp-LICENSE.txt' -Force
Copy-Item (Fetch 'https://www.gnu.org/licenses/gpl-3.0.txt' 'GPL-3.txt') 'notices/bundled/GPL-3.txt' -Force
@"
yt-dlp $($yt.tag_name): $($yt.html_url)
Source including EJS references: https://github.com/yt-dlp/yt-dlp/tree/$($yt.tag_name)
Deno $($deno.tag_name): $($deno.html_url)
Source: https://github.com/denoland/deno/tree/$($deno.tag_name)
FFmpeg / FFprobe $($ff.tag_name): $($ff.html_url)
Matched source and dependency build information: https://www.gyan.dev/ffmpeg/builds/
FFmpeg upstream source: https://github.com/FFmpeg/FFmpeg/tree/n$($ff.tag_name)
"@ | Set-Content 'notices/bundled/Versions-and-source.txt'
node scripts/icon.mjs
