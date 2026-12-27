using MediaDownloader;
using System.Diagnostics;

if (args.Length < 2) throw new ArgumentException("Usage: MediaChecks <tools directory> <output directory> [authorized URL]");
var service = new MediaService(Path.GetFullPath(args[0]));
var folder = Path.GetFullPath(args[1]);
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
if (args.Length < 3) return;
using var deadline = new CancellationTokenSource(TimeSpan.FromMinutes(5));
var watch = Stopwatch.StartNew();
var video = await service.InspectAsync(args[2], deadline.Token);
Console.WriteLine($"PASS analysis {watch.Elapsed.TotalSeconds:F2}s {video.Title} / {string.Join(',', video.Heights)}");
var progress = new Progress<MediaProgress>(p => Console.WriteLine($"{p.Phase} {p.Percent:F1} {p.Speed} {p.Eta}"));
foreach (var format in new[] { "MP4", "MP3" })
{
    watch.Restart();
    var path = await service.DownloadAsync(video with {Title = "한글 검증 " + video.Title}, format, format == "MP4" ? video.Heights.Contains(360) ? 360 : video.Heights.Last() : 192, folder, progress, deadline.Token);
    Console.WriteLine($"PASS saved {path} {new FileInfo(path).Length} bytes in {watch.Elapsed.TotalSeconds:F2}s");
}
using (var cancel = CancellationTokenSource.CreateLinkedTokenSource(deadline.Token))
{
    var cancelProgress = new InlineProgress(p => { if (p.Phase == "다운로드 중" && p.Percent is > 0 and < 100) cancel.Cancel(); });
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

sealed class InlineProgress(Action<MediaProgress> report) : IProgress<MediaProgress>
{
    public void Report(MediaProgress value) => report(value);
}
