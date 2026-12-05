$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$toolRoot = Join-Path $projectRoot '.toolchain'
$env:JAVA_HOME = Join-Path $toolRoot 'jdk'
$env:ANDROID_HOME = Join-Path $toolRoot 'sdk'
$env:ANDROID_USER_HOME = Join-Path $toolRoot 'android-user'
$env:GRADLE_USER_HOME = Join-Path $toolRoot 'gradle-user'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"

& (Join-Path $PSScriptRoot 'build-native.ps1')
Push-Location $projectRoot
try {
    & .\gradlew.bat --no-daemon --console=plain :app:assembleDebug :app:testDebugUnitTest
    if ($LASTEXITCODE -ne 0) { throw 'Android verification build failed.' }
    $apk = Join-Path $projectRoot 'app/build/outputs/apk/debug/app-debug.apk'
    $buildTools = Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
    & (Join-Path $buildTools 'apksigner.bat') verify --print-certs $apk
    if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }
    & (Join-Path $buildTools 'zipalign.exe') -c -P 16 4 $apk
    if ($LASTEXITCODE -ne 0) { throw 'APK ZIP alignment verification failed.' }
    & python (Join-Path $PSScriptRoot 'inspect_native.py') $apk
    if ($LASTEXITCODE -ne 0) { throw 'APK native ELF verification failed.' }
} finally { Pop-Location }
