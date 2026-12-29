param([Parameter(Mandatory)][int]$RootId,[Parameter(Mandatory)][string]$OutputFile,[int]$Seconds=50)
$ErrorActionPreference='Stop'
$watch=[Diagnostics.Stopwatch]::StartNew()
$previous=@{}
$lastTime=0.0
$samples=[Collections.Generic.List[object]]::new()
while($watch.Elapsed.TotalSeconds -lt $Seconds){
    $all=Get-CimInstance Win32_Process
    $byId=@{}
    foreach($entry in $all){$byId[[int]$entry.ProcessId]=$entry}
    if(!$byId.ContainsKey($RootId)){break}
    $ids=[Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($RootId)
    do {
        $count=$ids.Count
        foreach($p in $all){if($ids.Contains([int]$p.ParentProcessId) -and $p.CreationDate -ge $byId[[int]$p.ParentProcessId].CreationDate){[void]$ids.Add([int]$p.ProcessId)}}
    }while($ids.Count -gt $count)
    $members=@($all | Where-Object {$ids.Contains([int]$_.ProcessId)})
    $media=@($members | Where-Object Name -Match '^(yt-dlp|ffmpeg|ffprobe|deno)\.exe$')
    $phase=if($media | Where-Object {$_.Name -eq 'yt-dlp.exe' -and $_.CommandLine -like '*--progress-template*'}){'download'}elseif($media | Where-Object {$_.Name -eq 'yt-dlp.exe' -and $_.CommandLine -like '*--dump-single-json*'}){'analysis'}elseif($media | Where-Object Name -Match '^(ffmpeg|ffprobe)\.exe$'){'processing'}else{'idle'}
    $processes=$members
    if(!$processes){break}
    $mediaIds=@($media | ForEach-Object {[int]$_.ProcessId})
    $now=$watch.Elapsed.TotalSeconds
    $cpu=0.0
    $mediaCpu=0.0
    $current=@{}
    foreach($member in $members){
        $processId=[int]$member.ProcessId
        $total=([double]$member.KernelModeTime+[double]$member.UserModeTime)/10000000.0
        $current[$processId]=$total
        if($previous.ContainsKey($processId)){
            $delta=[math]::Max(0.0,([double]$total-[double]$previous[$processId]));$cpu+=$delta
            if($processId -in $mediaIds){$mediaCpu+=$delta}
        }
    }
    $previous=$current
    $working=($processes | Measure-Object WorkingSetSize -Sum).Sum/1MB
    $mediaWorking=($processes | Where-Object ProcessId -In $mediaIds | Measure-Object WorkingSetSize -Sum).Sum/1MB
    $interval=[math]::Max(0.01,$now-$lastTime)
    $samples.Add([pscustomobject]@{Seconds=[math]::Round($now,2);Phase=$phase;WorkingMiB=[math]::Round($working,2);MediaMiB=[math]::Round($mediaWorking,2);AppMiB=[math]::Round($byId[$RootId].WorkingSetSize/1MB,2);Processes=@($members | Select-Object ProcessId,ParentProcessId,Name,CreationDate,WorkingSetSize,PrivatePageCount);CpuPercent=[math]::Round($cpu/$interval/[Environment]::ProcessorCount*100,3);MediaCpuPercent=[math]::Round($mediaCpu/$interval/[Environment]::ProcessorCount*100,3)})
    $lastTime=$now
    Start-Sleep -Milliseconds 350
}
$samples | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputFile -Encoding utf8
$samples | Group-Object Phase | ForEach-Object {[pscustomobject]@{Phase=$_.Name;Samples=$_.Count;WorkingMiB=[math]::Round(($_.Group.WorkingMiB|Measure-Object -Average).Average,2);CpuPercent=[math]::Round(($_.Group.CpuPercent|Measure-Object -Average).Average,3)}} | Format-Table
