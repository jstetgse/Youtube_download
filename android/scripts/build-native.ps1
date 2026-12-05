$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$nativeRoot = Join-Path $projectRoot '.toolchain/native'
$sdk = Join-Path $projectRoot '.toolchain/sdk'
$ndk = Join-Path $sdk 'ndk/28.2.13676358'
$cmakeBin = Join-Path $sdk 'cmake/3.22.1/bin'
$null = New-Item -ItemType Directory -Force $nativeRoot

function Get-VerifiedFile($Url, $Path, $Checksum) {
    if (-not (Test-Path -LiteralPath $Path) -or (Get-FileHash -LiteralPath $Path).Hash -ne $Checksum) {
        & curl.exe -fsSL --retry 2 -o $Path $Url
        if ($LASTEXITCODE) { throw "Download failed: $Url" }
    }
    if ((Get-FileHash -LiteralPath $Path).Hash -ne $Checksum) { throw "SHA-256 mismatch: $Path" }
}

$ffmpeg = Join-Path $nativeRoot 'ffmpeg-upstream.aar'
$ffmpegUrl = 'https://repo.maven.apache.org/maven2/io/github/junkfood02/youtubedl-android/ffmpeg/0.18.1/ffmpeg-0.18.1.aar'
Get-VerifiedFile $ffmpegUrl $ffmpeg '0A87FFA6CF912B0FE76C1A99B9107F543EE2F247935FAE2C71F0822EB7BC5F49'
$webp = Join-Path $nativeRoot 'libwebp-1.6.0.tar.gz'
$webpUrl = 'https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-1.6.0.tar.gz'
Get-VerifiedFile $webpUrl $webp 'E4AB7009BF0629FD11982D4C2AA83964CF244CFFBA7347ECD39019A9E38C4564'

$source = Join-Path $nativeRoot 'libwebp-1.6.0'
$build = Join-Path $nativeRoot 'webp-arm64'
$stage = Join-Path $nativeRoot 'webp-install'
if (-not (Test-Path -LiteralPath (Join-Path $source 'CMakeLists.txt'))) {
    & tar.exe -xf $webp -C $nativeRoot
    if ($LASTEXITCODE) { throw 'WebP source extraction failed.' }
}

$cmakeOptions = @(
    "-DCMAKE_MAKE_PROGRAM=$(Join-Path $cmakeBin 'ninja.exe')"
    "-DCMAKE_TOOLCHAIN_FILE=$(Join-Path $ndk 'build/cmake/android.toolchain.cmake')"
    "-DCMAKE_INSTALL_PREFIX=$stage"
    '-DCMAKE_BUILD_TYPE=Release', '-DANDROID_ABI=arm64-v8a', '-DANDROID_PLATFORM=android-29'
    '-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON', '-DBUILD_SHARED_LIBS=ON'
    '-DWEBP_BUILD_LIBWEBPDECODER=ON', '-DWEBP_BUILD_ANIM_UTILS=OFF'
    '-DWEBP_BUILD_CWEBP=OFF', '-DWEBP_BUILD_DWEBP=OFF', '-DWEBP_BUILD_GIF2WEBP=OFF'
    '-DWEBP_BUILD_IMG2WEBP=OFF', '-DWEBP_BUILD_VWEBP=OFF', '-DWEBP_BUILD_WEBPINFO=OFF'
    '-DWEBP_BUILD_WEBPMUX=OFF', '-DWEBP_BUILD_EXTRAS=OFF'
)
& (Join-Path $cmakeBin 'cmake.exe') -S $source -B $build -G Ninja @cmakeOptions
if ($LASTEXITCODE) { throw 'Android WebP configuration failed.' }
& (Join-Path $cmakeBin 'cmake.exe') --build $build --target install --parallel 4
if ($LASTEXITCODE) { throw 'Android WebP build failed.' }

$llvm = Join-Path $ndk 'toolchains/llvm/prebuilt/windows-x86_64'
$packOptions = @(
    $ffmpeg, (Join-Path $stage 'lib'), (Join-Path $llvm 'sysroot/usr/lib/aarch64-linux-android/libc++_shared.so')
    (Join-Path $llvm 'bin/llvm-readelf.exe'), (Join-Path $nativeRoot 'ffmpeg-arm64.aar')
)
& python (Join-Path $PSScriptRoot 'repack-ffmpeg.py') @packOptions
if ($LASTEXITCODE) { throw 'FFmpeg Android runtime repack failed.' }

$launcherOutput = Join-Path $nativeRoot 'launcher/arm64-v8a'
$null = New-Item -ItemType Directory -Force $launcherOutput
$launcher = Join-Path $launcherOutput 'libqueueexec.so'
$sourceFile = Join-Path $projectRoot 'app/src/main/native/queue_exec.c'
& (Join-Path $llvm 'bin/aarch64-linux-android29-clang.cmd') -O2 -Wall -Wextra -Werror $sourceFile -o $launcher
if ($LASTEXITCODE) { throw 'Download process launcher build failed.' }
