using MediaDownloader;
using System.Diagnostics;

if (args.Length < 2) throw new ArgumentException("Usage: MediaChecks <tools directory> <output directory> [authorized URL]");
var service = new MediaService(Path.GetFullPath(args[0]));
var folder = Path.GetFullPath(args[1]);
if(args.Contains("--transfer")) { TransitionChecks.Run(folder); return; }
if (args.Contains("--recovery") || args.Contains("--updates")) { await RcChecks.Run(folder,args.Contains("--updates")); return; }
if (args.Contains("--tone-only")) { await ConversionChecks.Run(service,folder,true); return; }
if (args.Length == 6 && args[2] == "automatic")
{
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(35));
    var matches = await Music.Search(args[3],args[4],double.Parse(args[5]),true,timeout.Token);
    Console.WriteLine($"Automatic candidates {matches.Count}");
    if (matches.Count == 1)
    {
        Console.WriteLine(matches[0].Song);
        if(matches[0].Id.Length>0) Console.WriteLine($"Cover bytes {(await Music.Archive(matches[0].Id,timeout.Token)).Length}");
    }
    return;
}
bool networkOnly = args.Contains("--network-once");
Directory.CreateDirectory(folder);
if (!networkOnly)
{
    var display = new DownloadJob(new VideoInfo("0N8yvxCsrBk", "Queue display test", "NASA", 55, []), "MP4", 1080, folder);
    if (!display.CanCancel || display.IsInProgress || display.ProgressLabel.Length != 0) throw new Exception("Invalid waiting state");
    display.Report(new MediaProgress("다운로드 중", 45.25, "2 MiB/s", "4초"));
    if (display.Percent != 45.25 || display.ProgressLabel != $"{display.Percent:F1}%" || !display.IsInProgress || !display.Status.Contains("2 MiB/s")) throw new Exception("Progress display mismatch");
    display.Report(new MediaProgress("영상 및 음원 병합 중"));
    if (!display.Indeterminate || display.ProgressLabel.Length != 0) throw new Exception("Indeterminate progress displayed a stale percent");
    display.Finish("완료", "test.mp4", Path.Combine(folder,"test.mp4"));
    if (!display.IsCompleted || display.Percent != 100 || display.ProgressLabel != "100%" || display.CanCancel || !display.CanReveal) throw new Exception("Invalid completion state");
    var cancelled = new DownloadJob(display.Video, "MP3", 192, folder);
    cancelled.RequestCancel();
    if (cancelled.CanCancel || !cancelled.IsInProgress || !cancelled.Indeterminate) throw new Exception("Invalid cancellation request state");
    cancelled.Finish("취소됨");
    if (cancelled.IsInProgress || cancelled.CanReveal || cancelled.CanCancel) throw new Exception("Invalid cancelled state");
    Console.WriteLine("PASS queue display state and progress consistency");
    foreach (var input in new[] { "https://evil.example/watch?v=0N8yvxCsrBk", "https://youtube.com@evil.example/watch?v=0N8yvxCsrBk", "https://youtube.com/playlist?list=123", "file:///C:/test" })
    {
        try { MediaService.CanonicalId(input); throw new Exception("Invalid URL accepted: " + input); }
        catch (ArgumentException) { Console.WriteLine("PASS rejected " + input); }
    }
    if (MediaService.CanonicalId("https://youtu.be/0N8yvxCsrBk") != "0N8yvxCsrBk") throw new Exception("Short link rejected");
    Console.WriteLine("PASS URL validation");
    foreach (var tool in new[] { "yt-dlp", "ffmpeg", "ffprobe", "deno" })
    {
        var version = await service.RunAsync(tool, [tool is "ffmpeg" or "ffprobe" ? "-version" : "--version"], CancellationToken.None);
        Console.WriteLine(version.Split('\n')[0]);
    }
    using (var timeout = new CancellationTokenSource(TimeSpan.FromMilliseconds(300)))
    {
        try { await service.RunAsync("deno", ["eval", "setInterval(() => {}, 1000)"], timeout.Token); throw new Exception("Process did not cancel"); }
        catch (OperationCanceledException) { Console.WriteLine("PASS process cancellation"); }
    }
    try { MediaService.CheckSpace(1024, 0); throw new Exception("Space check failed"); }
    catch (IOException) { Console.WriteLine("PASS low disk"); }
    var pendingFolder = Path.Combine(folder, Guid.NewGuid().ToString());
    using (var queue = new PendingStore(pendingFolder))
    {
        queue.Load();
        queue.Save([new DownloadJob(display.Video, "MP3", 320, folder), display]);
        File.WriteAllText(Path.Combine(pendingFolder,"pending.json"), "{");
    }
    using (var recovered = new PendingStore(pendingFolder))
    {
        var restored = recovered.Load();
        if (restored.Length != 2 || restored[0].Quality != 320 || !restored.All(x => x.Waiting)) throw new Exception("Queue");
        Console.WriteLine("PASS damaged pending recovery and order");
    }
}
if (args.Length < 3) return;
if (args[2] == "convert")
{
    await ConversionChecks.Run(service,folder);
    if (args.Contains("--beta")) await BetaChecks.Run(folder,service);
    return;
}
if (args[2] == "compare-cover")
{
    var actual = Music.Read(args[3]).Cover ?? throw new Exception("Missing cover");
    var sourceBytes = await File.ReadAllBytesAsync(args[4]);
    var center = await Cover.Render(sourceBytes, 3, 1.5, .5, .5);
    if (!actual.SequenceEqual(center.Bytes)) throw new Exception("175% crop mismatch");
    Console.WriteLine($"PASS 175% native crop at {center.X},{center.Y} {center.Width}×{center.Height} {Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(actual))}");
    return;
}
if (args[2] == "metadata")
{
    using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(40));
    var editions = await Music.Search(args[3],args[4],0,false,limit.Token);
    Console.WriteLine($"MusicBrainz results {editions.Count}");
    if (editions.Count > 0) Console.WriteLine(await Music.Details(editions[0],limit.Token));
    return;
}
using var deadline = new CancellationTokenSource(TimeSpan.FromMinutes(5));
var watch = Stopwatch.StartNew();
var video = await service.InspectAsync(args[2], deadline.Token);
Console.WriteLine($"PASS analysis {watch.Elapsed.TotalSeconds:F2}s {video.Title} / {string.Join(',', video.Heights)}");
var progress = new Progress<MediaProgress>(p => Console.WriteLine($"{p.Phase} {p.Percent:F1} {p.Speed} {p.Eta}"));
var source = await Music.Youtube(video.Id,deadline.Token);
File.WriteAllBytes(Path.Combine(folder,"source.jpg"),source);
var preview = await Cover.Render(source,3,1.5,.25,.75);
File.WriteAllBytes(Path.Combine(folder,"preview.jpg"),preview.Bytes);
Console.WriteLine($"Cover {preview.Width}×{preview.Height} at {preview.X},{preview.Y}");
async Task<string> AudioHash(string file) => (await service.RunAsync("ffmpeg",["-v","error","-i",file,"-map","0:a:0","-c","copy","-f","hash","-hash","sha256","-"],deadline.Token)).Trim();
foreach (var rate in networkOnly ? new[] { 192,360 } : new[] { 128,192,256,320,360 })
{
    var format = rate == 360 ? "MP4" : "MP3";
    var path = await service.DownloadAsync(video,format,rate,folder,progress,deadline.Token,"달 Moon 月 "+rate, false,true,2, (actual,note) => Console.WriteLine($"{actual} {note}"));
    Console.WriteLine($"PASS saved {path}");
    if (rate != 192) continue;
    var original = await AudioHash(path);
    var tags = new Song("지구 月 Earth", "테스트", "Lune", "作者", 2026, "Speech", 3, 2, "작곡가");
    if (Music.Read(path).Cover == null) throw new Exception("Thumbnail missing");
    Music.Save(path,tags,null,true,deadline.Token);
    if (Music.Read(path).Cover != null) throw new Exception("Remove cover");
    Music.Save(path,tags,preview.Bytes,true,deadline.Token);
    var result = Music.Read(path);
    File.WriteAllBytes(Path.Combine(folder,"embedded.jpg"),result.Cover!);
    var after = await AudioHash(path);
    if (original != after || result.Tags != tags || !result.Cover!.SequenceEqual(preview.Bytes)) throw new Exception("MP3 mismatch");
    Console.WriteLine($"PASS tags and APIC {original} -> {after}");
}
using (var cancel = CancellationTokenSource.CreateLinkedTokenSource(deadline.Token))
{
    var cancelProgress = new InlineProgress(p => { if (p.Phase.EndsWith("다운로드 중") && p.Percent is > 0 and < 100) cancel.Cancel(); });
    try { await service.DownloadAsync(video, "MP4", 360, folder, cancelProgress, cancel.Token); throw new Exception("Download did not cancel"); }
    catch (OperationCanceledException) when (cancel.IsCancellationRequested)
    {
        if (Directory.EnumerateDirectories(folder, ".md-winui-*").Any()) throw new Exception("Temporary files remain");
        Console.WriteLine("PASS active download cancellation and temporary directory cleanup");
    }
}
try
{
    await service.RunAsync("yt-dlp", ["--ignore-config", "--proxy", "http://127.0.0.1:1", "--socket-timeout", "2", "--retries", "0", "--extractor-retries", "0", "--skip-download", "--dump-single-json", "--", video.Url], deadline.Token);
    throw new Exception("Expected network failure");
}
catch (IOException) { Console.WriteLine("PASS network failure surfaced"); }

var sameName = "병렬 검증 🌙 " + Guid.NewGuid().ToString("N");
watch.Restart();
var outputs = await Task.WhenAll(new[] { false, true }.Select(compatible =>
    service.DownloadAsync(video, "MP4", 360, folder, progress, deadline.Token, sameName, compatible)));
if (outputs.Distinct().Count() != 2 || !outputs.All(File.Exists)) throw new Exception("Collision");
Console.WriteLine($"PASS parallel, compatibility and Unicode collision {watch.Elapsed.TotalSeconds:F2}s");
var store = new HistoryStore(Path.Combine(folder, sameName));
store.Change(rows => rows.AddRange(outputs.Select(p => new SavedDownload(video.Title, video.Id, "MP4", 360, DateTimeOffset.Now, new FileInfo(p).Length, p))));
if (store.Load().Count != 2) throw new Exception("History restore");
store.Change(rows => rows.RemoveAt(0));
if (store.Load().Count != 1) throw new Exception("Individual deletion");
store.Change(rows => rows.Clear());
if (store.Load().Count != 0 || !outputs.All(File.Exists)) throw new Exception("History deletion");
Console.WriteLine("PASS history restoration and file preservation");

sealed class InlineProgress(Action<MediaProgress> report) : IProgress<MediaProgress>
{
    public void Report(MediaProgress value) => report(value);
}
