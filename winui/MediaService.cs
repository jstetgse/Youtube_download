using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MediaDownloader;

public record Track(string Id, int Height, double Fps, string Range, string Ext, string Video, string Audio, double Abr)
{
    public bool HasVideo => Video.Length > 0 && Video != "none";
    public bool HasAudio => Audio.Length > 0 && Audio != "none";
    public bool Mp4Video => Regex.IsMatch(Video, @"^(avc[13]|h264|hev1|hvc1|hevc|av01|av1|vp09|vp9)(\.|$)");
}
public record VideoInfo(string Id, string Title, string Channel, double Duration, Track[] Tracks)
{
    public string[] SquareImages { get; init; } = [];
    public Song? Source { get; init; }
    public string Url => "https://www.youtube.com/watch?v=" + Id;
    public string Thumbnail => "https://i.ytimg.com/vi/" + Id + "/hqdefault.jpg";
    public int[] Heights => Tracks.Where(t => t.HasVideo && t.Height > 0 && t.Height <= 2160).Select(t => t.Height).Distinct().OrderDescending().ToArray();
    public string AudioQuality => string.Join(", ", Tracks.Where(t => t.HasAudio && t.Abr > 0).Select(t => (int)Math.Round(t.Abr)).Distinct().OrderDescending().Select(n => n + " kbps"));
}
public record MediaProgress(string Phase, double? Percent = null, string Speed = "", string Eta = "");

public sealed class MediaService
{
    private readonly string tools;
    public MediaService(string tools) => this.tools = tools;
    public string Tool(string name) => Path.Combine(tools, name + ".exe");
    public static string CanonicalId(string input)
    {
        if (!Uri.TryCreate(input.Trim(), UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http") || !uri.IsDefaultPort || uri.UserInfo.Length > 0)
            throw new ArgumentException("올바른 YouTube 링크를 입력하세요.");
        string? id = null;
        if (uri.Host == "youtu.be") id = Regex.Match(uri.AbsolutePath, @"^/([\w-]{11})/?$").Groups[1].Value;
        else if (uri.Host is "youtube.com" or "www.youtube.com" or "m.youtube.com" or "music.youtube.com")
        {
            if (uri.AbsolutePath == "/watch") id = uri.Query.TrimStart('?').Split('&').Select(s => s.Split('=', 2)).FirstOrDefault(s => s.Length == 2 && s[0] == "v")?[1];
            else if (uri.Host != "music.youtube.com") id = Regex.Match(uri.AbsolutePath, @"^/shorts/([\w-]{11})/?$").Groups[1].Value;
        }
        if (id == null || !Regex.IsMatch(id, @"^[A-Za-z0-9_-]{11}$")) throw new ArgumentException("단일 YouTube 영상 링크를 입력하세요.");
        return id;
    }
    private string[] YoutubeArgs() => ["--ignore-config", "--no-playlist", "--no-cache-dir", "--no-remote-components", "--js-runtimes", "deno:" + Tool("deno"), "--socket-timeout", "12", "--retries", "1", "--extractor-retries", "1"];

    public async Task<string> RunAsync(string name, IEnumerable<string> args, CancellationToken token, Action<string>? progress = null, string? directory = null)
    {
        token.ThrowIfCancellationRequested();
        var start = new ProcessStartInfo(Tool(name)) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        if (directory != null) start.WorkingDirectory = directory;
        foreach (var arg in args) start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new IOException("도구를 시작할 수 없습니다.");
        ChildLifetime.Attach(process);
        using var registration = token.Register(() => { try { if (!process.HasExited) process.Kill(true); } catch (InvalidOperationException) { } catch (System.ComponentModel.Win32Exception) { } });
        var stderr = new StringBuilder();
        var stdout = new StringBuilder();
        async Task Read(StreamReader reader, StringBuilder buffer)
        {
            while (await reader.ReadLineAsync().ConfigureAwait(false) is { } line)
            {
                if (progress != null && (line.StartsWith("MDPROGRESS|") || name == "ffmpeg" && reader == process.StandardOutput)) progress(line);
                else if (buffer.Length < 32_000_000) buffer.AppendLine(line);
            }
        }
        await Task.WhenAll(Read(process.StandardOutput, stdout), Read(process.StandardError, stderr), process.WaitForExitAsync()).ConfigureAwait(false);
        token.ThrowIfCancellationRequested();
        if (process.ExitCode != 0) throw new IOException($"{name} 실행 실패 ({process.ExitCode}): {stderr.ToString().Trim()[..Math.Min(2400, stderr.ToString().Trim().Length)]}");
        return stdout.ToString();
    }
    private readonly Dictionary<string,(long Until,VideoInfo Value)> cache = [];
    public async Task<VideoInfo> AnalyzeAsync(string input, CancellationToken token)
    {
        string id = CanonicalId(input);
        if (cache.TryGetValue(id,out var entry) && Environment.TickCount64 < entry.Until) return entry.Value;
        var info = await InspectAsync(input,token);
        if (cache.Count >= 32) cache.Remove(cache.MinBy(p => p.Value.Until).Key);
        cache[id] = (Environment.TickCount64 + 300000,info);
        return info;
    }
    public async Task<VideoInfo> InspectAsync(string input, CancellationToken token)
    {
        var id = CanonicalId(input);
        var json = await RunAsync("yt-dlp", [..YoutubeArgs(), "--skip-download", "--dump-single-json", "--", "https://www.youtube.com/watch?v=" + id], token);
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        if (Get(root, "id") != id || Number(root, "duration") <= 0 || Get(root, "live_status") is "is_live" or "is_upcoming") throw new IOException("재생 시간이 확인되는 단일 영상만 지원합니다.");
        var tracks = root.GetProperty("formats").EnumerateArray().Select(t => new Track(Get(t, "format_id"), (int)Number(t, "height"), Number(t, "fps"), Get(t, "dynamic_range"), Get(t, "ext"), Get(t, "vcodec"), Get(t, "acodec"), Number(t, "abr"))).Where(t => Regex.IsMatch(t.Id, @"^[A-Za-z0-9_-]{1,64}$")).ToArray();
        return new(id, Get(root, "title"), Get(root, "channel"), Number(root, "duration"), tracks)
        {
            SquareImages = root.TryGetProperty("thumbnails", out var images) && images.ValueKind == JsonValueKind.Array
                ? images.EnumerateArray().Where(t => Number(t,"width") >= 500 && Number(t,"width") == Number(t,"height"))
                    .OrderByDescending(t => Number(t,"height")).Select(t => Get(t,"url"))
                    .Where(u => Regex.IsMatch(u, @"^https://i\.ytimg\.com/vi/" + Regex.Escape(id) + @"/[\w.-]+$")).Take(2).ToArray() : [],
            Source = Get(root,"track").Length > 0 && Get(root,"artist").Length > 0 ? new Song(Get(root,"track"),Get(root,"artist"),Get(root,"album")) : null };
    }
    private static string Get(JsonElement e, string key) => e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
    private static double NumberString(JsonElement e, string key) => double.TryParse(Get(e,key), out var value) ? value : 0;
    private static double Number(JsonElement e, string key) => e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n) ? n : 0;
    public static Track[] SelectTracks(VideoInfo info, int height)
    {
        if (height == 0) height = info.Heights.FirstOrDefault();
        var videos = info.Tracks.Where(t => t.HasVideo && t.Height == height).ToArray();
        var best = videos.LastOrDefault() ?? throw new IOException("선택한 화질을 사용할 수 없습니다.");
        var peers = videos.Where(t => t.Fps == best.Fps && t.Range == best.Range).ToArray();
        var video = peers.LastOrDefault(t => t.Mp4Video && t.Ext == "mp4") ?? peers.LastOrDefault(t => t.Mp4Video) ?? throw new IOException("원본 영상 코덱을 MP4에 저장할 수 없습니다.");
        if (video.HasAudio) return [video];
        var audio = info.Tracks.LastOrDefault(t => !t.HasVideo && t.HasAudio && t.Ext == "m4a") ?? info.Tracks.LastOrDefault(t => !t.HasVideo && t.HasAudio);
        return audio != null ? [video, audio] : throw new IOException("오디오 스트림을 찾을 수 없습니다.");
    }
    public static void CheckSpace(long available, long needed)
    {
        if (available - 256L * 1024 * 1024 < needed) throw new IOException("저장 공간이 부족합니다. 256 MiB 이상의 여유 공간이 필요합니다.");
    }
    public async Task<string> DownloadAsync(VideoInfo info, string format, int quality, string folder, IProgress<MediaProgress> progress, CancellationToken token, string customName = "", bool compatible = false, bool autoTags = false, int artwork = 0, Action<string,string>? details = null, Guid? commitId = null)
    {
        Directory.CreateDirectory(folder);
        var drive = new DriveInfo(Path.GetPathRoot(folder)!);
        CheckSpace(drive.AvailableFreeSpace, format == "MP3" ? (long)(info.Duration * quality * 125) : 0);
        var work = Path.Combine(folder, ".md-winui-" + Guid.NewGuid().ToString("N"));
        using var lease = new TemporaryLease(work);
        Directory.CreateDirectory(work);
        try
        {
            // Resolve the currently available formats again, without storing media URLs.
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromHours(2));
            var ct = timeout.Token;
            progress.Report(new("스트림 확인 중"));
            var current = await InspectAsync(info.Url, ct);
            var tracks = format == "MP4" ? SelectTracks(current, quality) : [current.Tracks.LastOrDefault(t => !t.HasVideo && t.HasAudio) ?? current.Tracks.LastOrDefault(t => t.HasAudio) ?? throw new IOException("오디오가 없습니다.")];
            var ids = tracks.Select(t => t.Id).ToArray();
            progress.Report(new("다운로드 중"));
            var progressClock = Stopwatch.StartNew();
            var lastPercent = 0d;
            var progressLock = new object();
            await RunAsync("yt-dlp", [..YoutubeArgs(), "--ffmpeg-location", Tool("ffmpeg"), "--fixup", "never", "--progress", "--newline", "--progress-template", "download:MDPROGRESS|%(info.format_id)s|%(progress._percent_str)s|%(progress._speed_str)s|%(progress.eta)s|%(progress.fragment_index)s|%(progress.fragment_count)s", "-f", string.Join(',', ids), "-o", "track-%(format_id)s.%(ext)s", "--", current.Url], ct, line =>
            {
                var parts = line.Split('|');
                if (parts.Length != 7) return;
                var index = Array.IndexOf(ids, parts[1]);
                if (index < 0) return;
                var hasPercent = double.TryParse(parts[2].Trim().TrimEnd('%'), CultureInfo.InvariantCulture, out var p);
                if (int.TryParse(parts[5], out var fragment) && int.TryParse(parts[6], out var count) && count > 0)
                { p = 100d * Math.Clamp(fragment, 0, count) / count; hasPercent = true; }
                lock (progressLock)
                {
                    double? percent = hasPercent ? Math.Max(lastPercent, (index * 100 + Math.Clamp(p, 0, 100)) / ids.Length) : null;
                    if (percent.HasValue) lastPercent = percent.Value;
                    if (progressClock.ElapsedMilliseconds < 150 && percent != 100) return;
                    progressClock.Restart();
                    progress.Report(new(tracks[index].HasVideo ? "영상 다운로드 중" : "음원 다운로드 중", percent, parts[3].Trim().Replace("Unknown B/s", ""), index == ids.Length - 1 && int.TryParse(parts[4], out _) ? parts[4] + "초" : ""));
                }
            }, work);
            var inputs = ids.Select(id => Directory.GetFiles(work, "track-" + id + ".*").Single(f => Regex.IsMatch(Path.GetExtension(f), @"^\.(mp4|m4a|mkv|webm|opus|aac|mp3|ts|ogg|mov|flac)$"))).ToArray();
            CheckSpace(drive.AvailableFreeSpace, inputs.Sum(input => new FileInfo(input).Length));
            var output = Path.Combine(work, "result." + format.ToLowerInvariant());
            var args = new List<string> { "-hide_banner", "-nostdin", "-y" };
            foreach (var input in inputs) { args.Add("-i"); args.Add(input); }
            if (format == "MP4")
            {
                progress.Report(new("영상 및 음원 병합 중"));
                bool encode = false;
                bool copyAudio = tracks.Last().Audio.StartsWith("mp4a") || tracks.Last().Audio is "aac" or "mp3" or "opus";
                if (compatible)
                {
                    using var source = JsonDocument.Parse(await RunAsync("ffprobe", ["-v","error","-show_streams","-of","json",inputs[0]], ct));
                    var stream = source.RootElement.GetProperty("streams").EnumerateArray().First(x => Get(x,"codec_type") == "video");
                    bool hdr = Get(stream,"color_transfer") is "smpte2084" or "arib-std-b67";
                    encode = hdr || Get(stream,"codec_name") != "h264" || Get(stream,"pix_fmt") != "yuv420p";
                    copyAudio = tracks.Last().Audio.StartsWith("mp4a") || tracks.Last().Audio == "aac";
                    if (encode)
                    {
                        progress.Report(new(hdr ? "HDR → SDR 변환 중" : "영상 변환 중"));
                        args.AddRange(["-preset","veryfast","-threads:v","2","-pix_fmt","yuv420p","-fps_mode","passthrough"]);
                        if (hdr) args.AddRange(["-vf","zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"]);
                    }
                }
                args.AddRange(["-map", "0:v:0", "-map", inputs.Length == 2 ? "1:a:0" : "0:a:0", "-c:v", encode ? "libx264" : "copy", "-c:a", copyAudio ? "copy" : "aac"]);
                if (!copyAudio) args.AddRange(["-b:a", "320k"]);
            }
            else
            {
                progress.Report(new("음원 변환 중"));
                args.AddRange(["-map", "0:a:0", "-vn", "-c:a", "libmp3lame", "-b:a", quality + "k"]);
            }
            args.Add(output);
            await RunAsync("ffmpeg", args, ct);
            using var probe = JsonDocument.Parse(await RunAsync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", output], ct));
            var streams = probe.RootElement.GetProperty("streams").EnumerateArray().ToArray();
            if (!streams.Any(s => Get(s, "codec_type") == "audio") || format == "MP4" && !streams.Any(s => Get(s, "codec_type") == "video" && Number(s, "height") == tracks[0].Height)) throw new IOException("출력 파일의 스트림 검증에 실패했습니다.");
            var audioStream = streams.First(s => Get(s,"codec_type") == "audio");
            var actual = $"{Get(audioStream,"codec_name")} {Math.Round(NumberString(audioStream,"bit_rate")/1000)} kbps";
            var note = "";
            if (format == "MP4")
            {
                var v = streams.First(s => Get(s,"codec_type") == "video");
                actual = $"{Number(v,"width")}×{Number(v,"height")} {Get(v,"codec_name")} · " + actual;
            }
            else if (autoTags || artwork > 0)
            {
                progress.Report(new("음악 정보 및 커버 처리 중"));
                try { note = await Music.Annotate(output,current,autoTags,artwork,ct); }
                catch (Exception) when (!ct.IsCancellationRequested) { note = "태깅 실패 · 원본 음원 저장"; }
            }
            details?.Invoke(actual,note);
            ct.ThrowIfCancellationRequested();
            var stem = string.Concat((string.IsNullOrWhiteSpace(customName) ? current.Title : customName).Select(c => Path.GetInvalidFileNameChars().Contains(c) || char.IsControl(c) ? '_' : c)).Trim(' ', '.');
            if (stem.Length > 100) stem = stem[..100];
            stem = stem.TrimEnd(' ', '.');
            if (stem.Length > 0 && char.IsHighSurrogate(stem[^1])) stem = stem[..^1];
            if (Regex.IsMatch(stem, @"^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)", RegexOptions.IgnoreCase)) stem = "_" + stem;
            if (stem.Length == 0) stem = info.Id;
            var extension = "." + format.ToLowerInvariant();
            for (int i = 0; ; i++)
            {
                var path = Path.Combine(folder, stem + (i == 0 ? "" : $" ({i})") + extension);
                try { if(commitId is Guid id) await CommitGuard.Move(output,path,id,ct); else File.Move(output, path); return path; } catch (IOException) when (File.Exists(path)) { }
            }
        }
        finally { try { Directory.Delete(work, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
    }
}
