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
    public int Theme { get; set; }
}

public static class StateStore
{
    public static readonly string DirectoryPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Environment.GetEnvironmentVariable("MD_WINUI_TEST_PROFILE") == "1" ? "MediaDownloader.WinUI.Experimental.Tests" : "MediaDownloader.WinUI.Experimental");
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
    public VideoInfo Video { get; } = video;
    public string Format { get; } = format;
    public int Quality { get; } = quality;
    public string Folder { get; } = folder;
    public string CustomName { get; init; } = "";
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
    public string Url => "https://www.youtube.com/watch?v=" + Id;
    public Uri ThumbnailUri => new($"https://i.ytimg.com/vi/{Id}/hqdefault.jpg");
    public string Summary => $"{Date.LocalDateTime:g} · {Format} · {(Quality == 0 ? "최고 가용" : Quality + (Format == "MP3" ? " kbps" : "p"))} · {Bytes:N0} B";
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
