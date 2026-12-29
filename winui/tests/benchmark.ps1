param([ValidateRange(1,100)][int]$Runs=5,[Parameter(Mandatory)][string]$WinUIExe,[string]$ElectronExe,[Parameter(Mandatory)][string]$OutputDirectory,[string]$Alpha01Exe,[string]$BaselineExe,[string]$BaselineName='Baseline',[string]$WinUIName='WinUI 3')
$ErrorActionPreference='Stop'
$OutputDirectory=[IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
if($ElectronExe){
    $profile=Join-Path $OutputDirectory ('electron-profile-'+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force $profile | Out-Null
    @{settings=@{folder=$OutputDirectory;theme='system';checkAppUpdates=$false;autoUpdateYt=$false};history=@()} | ConvertTo-Json | Set-Content (Join-Path $profile 'settings.json') -Encoding utf8
}
function Snapshot([int]$root) {
    $all=Get-CimInstance Win32_Process
    $byId=@{}
    foreach($entry in $all){$byId[[int]$entry.ProcessId]=$entry}
    $ids=[Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($root)
    do {
        $count=$ids.Count
        foreach($process in $all){if($ids.Contains([int]$process.ParentProcessId) -and $process.CreationDate -ge $byId[[int]$process.ParentProcessId].CreationDate){[void]$ids.Add([int]$process.ProcessId)}}
    } while($ids.Count -gt $count)
    $processes=$all | Where-Object {$ids.Contains([int]$_.ProcessId)}
    $rootProcess=$processes | Where-Object ProcessId -EQ $root
    [pscustomobject]@{WorkingMiB=[math]::Round(($processes | Measure-Object WorkingSetSize -Sum).Sum/1MB,2); PrivateMiB=[math]::Round(($processes | Measure-Object PrivatePageCount -Sum).Sum/1MB,2); RootMiB=[math]::Round($rootProcess.WorkingSetSize/1MB,2); CPU=(($processes | Measure-Object KernelModeTime -Sum).Sum + ($processes | Measure-Object UserModeTime -Sum).Sum)/1e7; Count=$processes.Count}
}
function Measure-App([string]$name,[string]$exe,[string]$arguments) {
    for($i=1;$i -le $Runs;$i++){
        $timer=[Diagnostics.Stopwatch]::StartNew()
        $process=if($arguments){Start-Process -FilePath $exe -ArgumentList $arguments -PassThru}else{Start-Process -FilePath $exe -PassThru}
        try {
            $elapsed=$null
            while($timer.ElapsedMilliseconds -lt 20000){
                $process.Refresh()
                if($process.HasExited){throw "$name exited before its main window appeared."}
                if($process.MainWindowHandle -ne 0 -and $process.MainWindowTitle -like 'Media Downloader*' -and $process.MainWindowTitle -notmatch '시작|Starting'){
                    $elapsed=$timer.Elapsed.TotalMilliseconds;break
                }
                Start-Sleep -Milliseconds 25
            }
            if($null -eq $elapsed){throw "$name main window timeout."}
            Start-Sleep -Milliseconds 2500
            $first=Snapshot $process.Id
            $sample=[Diagnostics.Stopwatch]::StartNew()
            Start-Sleep -Milliseconds 1200
            $last=Snapshot $process.Id
            $sample.Stop()
            [pscustomobject]@{App=$name;Run=$i;StartMs=[math]::Round($elapsed,1);WorkingMiB=$last.WorkingMiB;PrivateMiB=$last.PrivateMiB;RootMiB=$last.RootMiB;Processes=$last.Count;IdleCpuPercent=[math]::Round([math]::Max(0.0,([double]$last.CPU-[double]$first.CPU))/$sample.Elapsed.TotalSeconds/[Environment]::ProcessorCount*100,3)}
        } finally {
            if(!$process.HasExited){[void]$process.CloseMainWindow();if(!$process.WaitForExit(5000)){$process.Kill($true);$process.WaitForExit()}}
        }
    }
}
$results=@(
    if($Alpha01Exe){Measure-App 'WinUI alpha01' $Alpha01Exe ''}
    if($BaselineExe){Measure-App $BaselineName $BaselineExe ''}
    Measure-App $(if($Alpha01Exe -and $WinUIName -eq 'WinUI 3'){'WinUI alpha02'}else{$WinUIName}) $WinUIExe ''
    if($ElectronExe){Measure-App 'Electron' $ElectronExe ('--user-data-dir="'+$profile+'"')}
)
$results | ConvertTo-Json | Set-Content (Join-Path $OutputDirectory 'benchmark.json') -Encoding utf8
$results | Format-Table -AutoSize
