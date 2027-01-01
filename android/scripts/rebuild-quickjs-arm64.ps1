# Requires the Android NDK r28b, Python 3, and an authorized ARM64 ADB device.
param(
    [Parameter(Mandatory)] [string] $Archive,
    [Parameter(Mandatory)] [string] $Ndk,
    [Parameter(Mandatory)] [string] $Adb,
    [Parameter(Mandatory)] [string] $Serial,
    [Parameter(Mandatory)] [string] $Output
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$archivePath = (Resolve-Path -LiteralPath $Archive).Path
$ndkPath = (Resolve-Path -LiteralPath $Ndk).Path
$adbPath = (Resolve-Path -LiteralPath $Adb).Path
$expected = '2f20074c25166ef6f781f381c50d57b502cb85d470d639abccebbef7954c83bf'
if ((Get-FileHash -LiteralPath $archivePath).Hash -ne $expected) { throw 'Unexpected QuickJS archive SHA-256' }
if (-not (Select-String -LiteralPath (Join-Path $ndkPath 'source.properties') -Quiet -Pattern '^Pkg.Revision\s*=\s*28\.2\.13676358$')) {
    throw 'Android NDK 28.2.13676358 is required'
}
if (Test-Path -LiteralPath $Output) { throw 'Use a new output directory' }
$work = (New-Item -ItemType Directory -Path $Output).FullName
$llvm = Join-Path $ndkPath 'toolchains/llvm/prebuilt/windows-x86_64/bin'
$clang = Join-Path $llvm 'clang.exe'
$flags = @('--target=aarch64-linux-android29', '-O2', '-D_GNU_SOURCE', '-include', 'version.h', '-ffile-prefix-map=.=.', '-Wl,-z,max-page-size=16384')
$core = @('quickjs.c', 'dtoa.c', 'libregexp.c', 'libunicode.c', 'cutils.c', 'quickjs-libc.c')
$remote = (& $adbPath -s $Serial shell mktemp -d /data/local/tmp/md-stage71-qjs.XXXXXXXX).Trim()
if ($remote -cnotmatch '^/data/local/tmp/md-stage71-qjs\.[A-Za-z0-9]+$') { throw 'Unexpected temporary directory' }

try {
    & tar.exe -xf $archivePath -C $work
    Push-Location (Join-Path $work 'quickjs-2025-04-26')
    try {
        Set-Content -LiteralPath 'version.h' -Encoding ascii -Value '#define CONFIG_VERSION "2025-04-26"'
        & $clang @flags qjsc.c @core -lm -ldl -o (Join-Path $work 'qjsc')
        & $adbPath -s $Serial push (Join-Path $work 'qjsc') 'repl.js' $remote
        & $adbPath -s $Serial shell "cd $remote && chmod 700 qjsc && ./qjsc -s -c -o repl.c -m repl.js"
        & $adbPath -s $Serial pull "$remote/repl.c" 'repl.c'
        & $clang @flags qjs.c repl.c @core -lm -ldl -o (Join-Path $work 'libqjs.so')
        & (Join-Path $llvm 'llvm-readelf.exe') -lW (Join-Path $work 'libqjs.so')
        Get-FileHash -LiteralPath (Join-Path $work 'libqjs.so')
    } finally {
        Pop-Location
    }
} finally {
    & $adbPath -s $Serial shell "rm -f $remote/qjsc $remote/repl.js $remote/repl.c && rmdir $remote"
}
