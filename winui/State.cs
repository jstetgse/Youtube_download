using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Text.Json;

namespace MediaDownloader;

public sealed class Preferences
{
    public string Folder { get; set; } = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
    public string Format { get; set; } = "MP4";
    public int VideoQuality { get; set; }
    public int AudioQuality { get; set; } = 192;
    public int Parallelism { get; set; } = 1;
    public bool AutoTags { get; set; }
    public int Artwork { get; set; }
    public bool CheckUpdates { get; set; } = true;
    public bool Preview { get; set; }
    public int Theme { get; set; }
}

public static class StateStore
{
    public static readonly string DirectoryPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Environment.GetEnvironmentVariable("MD_WINUI_TEST_PROFILE") == "1" ? "MediaDownloader.WinUI.Experimental.TestsRC01" : "MediaDownloader.WinUI.Experimental");
    private static readonly string SettingsPath = Path.Combine(DirectoryPath, "settings.json");
    public static Preferences Load()
    {
        try { return JsonSerializer.Deserialize<Preferences>(File.ReadAllText(SettingsPath)) ?? new(); }
        catch (IOException) { return new(); } catch (JsonException) { return new(); }
    }
    public static void Save(Preferences settings)
    {
        Directory.CreateDirectory(DirectoryPath);
        var temp = SettingsPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try { File.WriteAllText(temp, JsonSerializer.Serialize(settings)); File.Move(temp, SettingsPath, true); }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }
}

public sealed class DownloadJob(VideoInfo video, string format, int quality, string folder) : INotifyPropertyChanged
{
    public Guid Id { get; init; }=Guid.NewGuid();
    public VideoInfo Video { get; } = video;
    public string Format { get; } = format;
    public int Quality { get; } = quality;
    public string Folder { get; } = folder;
    public string CustomName { get; init; } = "";
    public bool AutoTags { get; init; }
    public int Artwork { get; init; }
    public bool Compatible { get; init; }
    public bool Waiting => Phase == "대기 중";
    public bool Retryable => Phase is "실패" or "취소됨";
    public string Title => Video.Title;
    public Uri ThumbnailUri => new(Video.Thumbnail);
    public string Detail => $"{Format} · {(Format == "MP3" ? Quality + " kbps" : Quality == 0 ? "최고 가용" : Quality + "p")} · {Video.Channel}";
    public string Phase { get; private set; } = "대기 중";
    public string Status { get; private set; } = "대기 중";
    public double Percent { get; private set; }
    public bool Indeterminate { get; private set; }
    public string? Output { get; private set; }
    public bool CanCancel => Phase is not ("완료" or "실패" or "취소됨" or "취소 중");
    public bool CanReveal => Output != null;
    public bool IsCompleted => Phase == "완료";
    public bool IsInProgress => Phase is not ("대기 중" or "완료" or "실패" or "취소됨");
    public string ProgressLabel => IsCompleted ? "100%" : IsInProgress && !Indeterminate ? $"{Percent:F1}%" : "";
    public event PropertyChangedEventHandler? PropertyChanged;
    public void Report(MediaProgress value)
    {
        Phase = value.Phase;
        Status = string.Join(" · ", new[] { value.Phase, value.Speed, value.Eta.Length > 0 ? value.Eta + " 남음" : "" }.Where(s => s.Length > 0));
        if (value.Percent.HasValue) Percent = Math.Clamp(value.Percent.Value, 0, 100);
        Indeterminate = !value.Percent.HasValue;
        Notify();
    }
    public void Finish(string phase, string? detail = null, string? output = null)
    {
        Phase = phase; Status = detail == null ? phase : phase + " · " + detail; Output = output; Indeterminate = false;
        if (phase == "완료") Percent = 100;
        Notify();
    }
    public void RequestCancel()
    {
        Phase = Status = "취소 중";
        Indeterminate = true;
        Notify();
    }
    private void Notify() => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(null));
}

public sealed record SavedDownload(string Title, string Id, string Format, int Quality, DateTimeOffset Date, long Bytes, string FilePath)
{
    public bool HasVideoLink => !string.IsNullOrEmpty(Id);
    public string Url => HasVideoLink ? "https://www.youtube.com/watch?v=" + Id : "";
    public Uri? ThumbnailUri => HasVideoLink ? new($"https://i.ytimg.com/vi/{Id}/hqdefault.jpg") : null;
    public bool Editable => Format == "MP3";
    public string Actual { get; init; } = "";
    public string Summary => $"{Date.LocalDateTime:g} · {Format} · {(!HasVideoLink ? "이전 기록" : Quality == 0 ? "최고 가용" : Quality + (Format == "MP3" ? " kbps" : "p"))} · {Bytes:N0} B · {Actual}";
    public string Location => File.Exists(FilePath) ? FilePath : "파일 없음 · " + FilePath;
}

public class HistoryStore(string directory)
{
    private readonly string path = Path.Combine(directory, "history.json");
    private static readonly JsonSerializerOptions Options = new() { IgnoreReadOnlyProperties = true };
    public List<SavedDownload> Load() => File.Exists(path)
        ? JsonSerializer.Deserialize<List<SavedDownload>>(File.ReadAllBytes(path), Options) ?? [] : [];

    public List<SavedDownload> Change(Action<List<SavedDownload>> edit)
    {
        Directory.CreateDirectory(directory);
        using var guard = File.Open(path + ".lock", FileMode.OpenOrCreate, FileAccess.Write, FileShare.None);
        var rows = Load();
        edit(rows);
        var temp = path + ".tmp";
        File.WriteAllBytes(temp, JsonSerializer.SerializeToUtf8Bytes(rows, Options));
        File.Move(temp, path, true);
        return rows;
    }
}

public record Pending(VideoInfo Video, string Format, int Quality, string Folder, string Name, bool Compatible, bool AutoTags, int Artwork)
{
    public Guid Id { get; init; }=Guid.NewGuid();
    public DownloadJob Restore()
    {
        if (Video == null || Video.Id == null || !System.Text.RegularExpressions.Regex.IsMatch(Video.Id, "^[a-zA-Z0-9_-]{11}$") ||
            Format is not ("MP4" or "MP3") || string.IsNullOrEmpty(Folder) || !Path.IsPathFullyQualified(Folder) ||
            Quality < 0 || Quality > 2160 || Name == null || Video.Tracks == null) throw new JsonException();
        return new(Video, Format, Quality, Folder) { Id = Id, CustomName = Name, Compatible = Compatible, AutoTags = AutoTags, Artwork = Artwork };
    }
}

public sealed class PendingStore(string directory) : IDisposable
{
    private readonly string path = Path.Combine(directory, "pending.json");
    private FileStream? lease;
    public DownloadJob[] Load()
    {
        Directory.CreateDirectory(directory);
        lease = File.Open(path + ".lock",FileMode.OpenOrCreate,FileAccess.Write,FileShare.None);
        CommitGuard.Recover(directory);
        foreach (var file in new[] { path, path + ".bak" })
        {
            if (!File.Exists(file)) continue;
            try
            {
                var saved = JsonSerializer.Deserialize<Pending[]>(File.ReadAllBytes(file)) ?? throw new JsonException();
                var jobs=saved.Select(row => row?.Restore() ?? throw new JsonException()).ToArray();
                var pending=jobs.Where(j=>!CommitGuard.Completed(directory,j)).ToArray();
                if(pending.Length!=jobs.Length) Save(pending);
                return pending;
            }
            catch (JsonException) { File.Move(file, file + ".bad-" + Guid.NewGuid().ToString("N")); }
        }
        return [];
    }
    public void Save(IEnumerable<DownloadJob> jobs)
    {
        if (lease == null) throw new IOException("다른 창에서 대기열을 사용 중입니다.");
        var rows = jobs.Select(j => new Pending(j.Video, j.Format, j.Quality, j.Folder, j.CustomName, j.Compatible, j.AutoTags, j.Artwork){Id=j.Id});
        var bytes = JsonSerializer.SerializeToUtf8Bytes(rows, new JsonSerializerOptions { IgnoreReadOnlyProperties = true });
        foreach (var target in new[] { path, path + ".bak" })
        {
            using (var stream = File.Create(target + ".tmp")) { stream.Write(bytes); stream.Flush(true); }
            File.Move(target + ".tmp",target,true);
        }
    }
    public void Dispose() => lease?.Dispose();
}
