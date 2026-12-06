$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$toolRoot = Join-Path $projectRoot '.toolchain'
$sdk = Join-Path $toolRoot 'sdk'
$null = New-Item -ItemType Directory -Force $toolRoot, $sdk

function Get-Archive($Url, $File, $Hash) {
    if (-not (Test-Path -LiteralPath $File) -or
        (Get-FileHash -LiteralPath $File).Hash -ne $Hash) {
        & curl.exe --fail --location --silent --show-error --retry 2 --output $File $Url
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $Url" }
    }
    if ((Get-FileHash -LiteralPath $File).Hash -ne $Hash) { throw "Checksum mismatch: $File" }
}

if (-not (Test-Path (Join-Path $toolRoot 'jdk/bin/java.exe'))) {
    $jdkAssets = Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/17/hotspot?architecture=x64&image_type=jdk&os=windows&vendor=eclipse'
    $package = $jdkAssets[0].binary.package
    $zip = Join-Path $toolRoot 'jdk.zip'
    Get-Archive $package.link $zip $package.checksum
    $unpacked = Join-Path $toolRoot 'jdk-unpacked'
    Expand-Archive -LiteralPath $zip -DestinationPath $unpacked -Force
    $jdkDirectory = Get-ChildItem -LiteralPath $unpacked -Directory | Select-Object -First 1
    Move-Item -LiteralPath $jdkDirectory.FullName -Destination (Join-Path $toolRoot 'jdk')
}
$env:JAVA_HOME = Join-Path $toolRoot 'jdk'
$env:ANDROID_HOME = $sdk
$env:ANDROID_USER_HOME = Join-Path $toolRoot 'android-user'
$env:GRADLE_USER_HOME = Join-Path $toolRoot 'gradle-user'
$env:Path = "$env:JAVA_HOME\bin;$sdk\platform-tools;$env:Path"

$sdkManager = Join-Path $sdk 'cmdline-tools/19.0/bin/sdkmanager.bat'
if (-not (Test-Path -LiteralPath $sdkManager)) {
    $zip = Join-Path $toolRoot 'cmdline-tools.zip'
    $digest = '54a582f3bf73e04253602f2d1c80bd5868aac115'
    $url = 'https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip'
    if (-not (Test-Path -LiteralPath $zip) -or (Get-FileHash -Algorithm SHA1 -LiteralPath $zip).Hash -ne $digest) {
        & curl.exe --fail --location --silent --show-error --retry 2 --output $zip $url
        if ($LASTEXITCODE -ne 0) { throw 'Android SDK command-line tools download failed.' }
    }
    if ((Get-FileHash -Algorithm SHA1 -LiteralPath $zip).Hash -ne $digest) { throw 'Invalid Android SDK checksum.' }
    $unpacked = Join-Path $toolRoot 'sdk-unpacked'
    Expand-Archive -LiteralPath $zip -DestinationPath $unpacked -Force
    $sdkTools = Join-Path $sdk 'cmdline-tools'
    $null = New-Item -ItemType Directory -Force $sdkTools
    Move-Item -LiteralPath (Join-Path $unpacked 'cmdline-tools') -Destination (Join-Path $sdkTools '19.0')
}

$licenseAnswers = 1..30 | ForEach-Object { 'y' }
$packageFile = Join-Path $toolRoot 'sdk-packages.txt'
@('platforms;android-37.1', 'build-tools;36.0.0', 'platform-tools', 'ndk;28.2.13676358', 'cmake;3.22.1') |
    Set-Content -LiteralPath $packageFile -Encoding ascii
$licenseAnswers | & $sdkManager "--sdk_root=$sdk" "--package_file=$packageFile"
if ($LASTEXITCODE -ne 0) { throw 'Android SDK package setup failed.' }
foreach ($file in @('platforms/android-37.1/android.jar', 'build-tools/36.0.0/apksigner.bat', 'platform-tools/adb.exe')) {
    if (-not (Test-Path -LiteralPath (Join-Path $sdk $file))) { throw "SDK package file missing: $file" }
}
