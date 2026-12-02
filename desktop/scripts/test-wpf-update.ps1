param(
    [Parameter(Mandatory)][string]$BaselineMsi,
    [Parameter(Mandatory)][string]$UpdateExe,
    [Parameter(Mandatory)][string]$UnpackedApp,
    [string]$BaselineVersion = '1.0.3',
    [string]$ExpectedVersion = '1.0.4',
    [switch]$ExpectRollback
)
$ErrorActionPreference = 'Stop'
$desktop = Split-Path $PSScriptRoot
$work = Join-Path $desktop ('build/update-test-' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Force $work
$target = Join-Path $work 'Installed'
$exe = Join-Path $target 'Media Downloader.exe'
$key = 'HKCU:\Software\MediaDownloader\DesktopInstaller'
$machine = 'HKLM:\Software\MediaDownloader\DesktopInstaller'
$profile = Join-Path $env:APPDATA 'Media Downloader/settings.json'
$settingsHash = if (Test-Path -LiteralPath $profile) { (Get-FileHash -LiteralPath $profile).Hash } else { $null }
$fixture = Join-Path $work 'test-media.txt'
Set-Content -LiteralPath $fixture 'Local file outside the installation folder'
$fixtureHash = (Get-FileHash -LiteralPath $fixture).Hash
$baseline = (Resolve-Path -LiteralPath $BaselineMsi).Path
$unpacked = (Resolve-Path -LiteralPath $UnpackedApp).Path
$installer = [IO.Path]::GetFullPath($UpdateExe, (Get-Location).Path)
if ((Get-ItemProperty $key -ErrorAction SilentlyContinue).InstallFolder -or
    (Get-ItemProperty $machine -ErrorAction SilentlyContinue).InstallFolder -or
    (Get-Process -Name 'Media Downloader' -ErrorAction SilentlyContinue)) {
    throw 'Refusing to alter any existing Media Downloader installation or running app.'
}
$msiexec = Join-Path $env:SystemRoot 'System32/msiexec.exe'
try {
    $old = Start-Process -FilePath $msiexec -ArgumentList @('/i',"`"$baseline`"",'/qn','ALLUSERS=2','MSIINSTALLPERUSER=1', "INSTALLFOLDER=`"$target`"") -PassThru -Wait -WindowStyle Hidden
    if ($old.ExitCode -ne 0) { throw "Baseline setup failed: $($old.ExitCode)" }
    if ((Get-ItemProperty $key).InstallFolder.TrimEnd('\') -ne $target -or (Get-ItemProperty $key).Version -ne $BaselineVersion) {
        throw 'Baseline did not use the isolated test folder.'
    }
    $deadline = [DateTime]::UtcNow.AddMinutes(8)
    while (!(Test-Path -LiteralPath $installer)) {
        if ([DateTime]::UtcNow -gt $deadline) { throw 'Timed out waiting for the build artifact.' }
        Start-Sleep -Seconds 3
    }
    $installer = (Resolve-Path -LiteralPath $installer).Path
    $log = Join-Path $work 'update.log'
    $update = Start-Process -FilePath $installer -ArgumentList @('-passive','-norestart','MDUpdateParent=2147483647','-log',"`"$log`"") -PassThru
    if (!$update.WaitForExit(180000)) { throw 'The update installer did not exit.' }
    $expectedExit = if ($ExpectRollback) {1603} else {0}
    if ($update.ExitCode -ne $expectedExit) { throw "Unexpected update exit code: $($update.ExitCode)" }
    $result = if ($ExpectRollback) {'failed'} else {'success'}
    $settings = Get-ItemProperty $key
    if ($settings.Version -ne $ExpectedVersion -or $settings.InstallFolder.TrimEnd('\') -ne $target) { throw 'The installed path or version is incorrect.' }
    if ((Get-FileHash (Join-Path $target 'resources/app.asar')).Hash -ne (Get-FileHash (Join-Path $unpacked 'resources/app.asar')).Hash) {
        throw 'Updated application bytes do not match the packaged release.'
    }
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    do {
        $child = Get-CimInstance -ClassName Win32_Process -Filter "Name='Media Downloader.exe'" |
            Where-Object { $_.ExecutablePath -eq $exe -and $_.CommandLine -like "*--md-update-result=$result*" } | Select-Object -First 1
        if (!$child) { Start-Sleep -Milliseconds 300 }
    } until ($child -or [DateTime]::UtcNow -gt $deadline)
    if (!$child) { throw 'Updated application did not relaunch.' }
    $after = if (Test-Path -LiteralPath $profile) { (Get-FileHash -LiteralPath $profile).Hash } else { $null }
    if ($settingsHash -ne $after -or $fixtureHash -ne (Get-FileHash -LiteralPath $fixture).Hash) { throw 'User data was modified.' }
    Write-Output "$BaselineVersion MSI -> WPF/Burn $result ($expectedExit): version $ExpectedVersion, packaged app relaunched, and settings/history and media hashes retained."
} finally {
    $current = Get-ItemProperty $key -ErrorAction SilentlyContinue
    if ($current -and $current.InstallFolder.TrimEnd('\') -eq $target) {
        Get-Process -Name 'Media Downloader' -ErrorAction SilentlyContinue | Where-Object Path -eq $exe |
            ForEach-Object { if (!$_.HasExited) { $_.Kill($true); $null = $_.WaitForExit(10000) } }
        if (!$ExpectRollback -and $current.Version -eq $ExpectedVersion) {
            $cleanup = Start-Process -FilePath $installer -ArgumentList @('-uninstall','-quiet','-norestart') -PassThru -Wait -WindowStyle Hidden
        } else {
            $cleanup = Start-Process -FilePath $msiexec -ArgumentList @('/x',"`"$baseline`"",'/qn') -PassThru -Wait -WindowStyle Hidden
        }
        if ($cleanup.ExitCode -ne 0 -or (Get-ItemProperty $key -ErrorAction SilentlyContinue).InstallFolder -or
            (Test-Path -LiteralPath $exe)) { throw 'The isolated test installation was not fully removed.' }
    }
}
