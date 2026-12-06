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
$x265Archive = Join-Path $nativeRoot 'x265_4.1.tar.gz'
Get-VerifiedFile 'https://downloads.videolan.org/pub/videolan/x265/x265_4.1.tar.gz' $x265Archive 'A31699C6A89806B74B0151E5E6A7DF65DE4B49050482FE5EBF8A4379D7AF8F29'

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

$x265Source = Join-Path $nativeRoot 'x265_4.1/source'
if (-not (Test-Path -LiteralPath (Join-Path $x265Source 'CMakeLists.txt'))) {
    & tar.exe -xf $x265Archive -C $nativeRoot
    if ($LASTEXITCODE) { throw 'x265 source extraction failed.' }
}
$x265Cmake = Join-Path $x265Source 'CMakeLists.txt'
$x265Config = Get-Content -Raw -LiteralPath $x265Cmake
# Android uses pthreads from bionic libc and has no separate libpthread.
$androidConfig = $x265Config -replace '(?m)^    list\(APPEND PLATFORM_LIBS pthread\)\r?$', ('    if(NOT ANDROID)' + [Environment]::NewLine + '        list(APPEND PLATFORM_LIBS pthread)' + [Environment]::NewLine + '    endif()')
if ($androidConfig -ne $x265Config) {
    Set-Content -LiteralPath $x265Cmake -Value $androidConfig -NoNewline -Encoding utf8
}
$x265Options = @(
    "-DCMAKE_MAKE_PROGRAM=$(Join-Path $cmakeBin 'ninja.exe')"
    "-DCMAKE_TOOLCHAIN_FILE=$(Join-Path $ndk 'build/cmake/android.toolchain.cmake')"
    '-DCMAKE_BUILD_TYPE=Release', '-DANDROID_ABI=arm64-v8a', '-DANDROID_PLATFORM=android-29'
    '-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON', '-DANDROID_STL=c++_shared'
    '-DCMAKE_POSITION_INDEPENDENT_CODE=ON', '-DENABLE_CLI=OFF', '-DENABLE_ASSEMBLY=OFF', '-DENABLE_LIBNUMA=OFF'
)
$x265Ten = Join-Path $nativeRoot 'x265-main10-arm64'
$x265Combined = Join-Path $nativeRoot 'x265-multilib-arm64'
$cmake = Join-Path $cmakeBin 'cmake.exe'
& $cmake -S $x265Source -B $x265Ten -G Ninja @x265Options -DHIGH_BIT_DEPTH=ON -DEXPORT_C_API=OFF -DENABLE_SHARED=OFF
if ($LASTEXITCODE) { throw 'x265 Main10 configuration failed.' }
& $cmake --build $x265Ten --target x265-static --parallel 6
if ($LASTEXITCODE) { throw 'x265 Main10 build failed.' }
$x265TenLibrary = Join-Path $x265Ten 'libx265.a'
# Mirror the upstream multilib build. Keep the Main8 API and dispatch Main10 to the 10-bit archive.
& $cmake -S $x265Source -B $x265Combined -G Ninja @x265Options -DHIGH_BIT_DEPTH=OFF -DEXPORT_C_API=ON -DENABLE_SHARED=ON "-DEXTRA_LIB=$x265TenLibrary" -DLINKED_10BIT=ON
if ($LASTEXITCODE) { throw 'x265 multilib configuration failed.' }
& $cmake --build $x265Combined --target x265-shared --parallel 6
if ($LASTEXITCODE) { throw 'x265 multilib build failed.' }
$x265Library = Join-Path $x265Combined 'libx265.so'
$llvm = Join-Path $ndk 'toolchains/llvm/prebuilt/windows-x86_64'
$packOptions = @(
    $ffmpeg, (Join-Path $stage 'lib'), (Join-Path $llvm 'sysroot/usr/lib/aarch64-linux-android/libc++_shared.so'), $x265Library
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
