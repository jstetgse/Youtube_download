using System.Text.Json;
using System.Text.RegularExpressions;

namespace MediaDownloader;

// Electron record IDs identify jobs, not YouTube videos.
public sealed class LegacyImport
{
    public string? Folder;
    public int? Theme;
    public bool? Tags;
    public bool? CheckUpdates;
    public int UnsupportedActive;
    public int Skipped;
    public List<SavedDownload> Records = [];
    public List<DownloadJob> Queue = [];

    static string Text(JsonElement row,string key) =>
        row.ValueKind == JsonValueKind.Object && row.TryGetProperty(key,out var data) && data.ValueKind == JsonValueKind.String ? data.GetString()! : "";
    static bool Yes(JsonElement row,string key) => row.TryGetProperty(key,out var data) && data.ValueKind == JsonValueKind.True;
    static JsonDocument Read(string path)
    {
        using var file = File.OpenRead(path);
        if (file.Length > 8*1024*1024 || File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("일반 JSON 파일(8 MiB 이하)만 선택하세요.");
        return JsonDocument.Parse(file);
    }
    static bool Local(string path)
    {
        if (!Regex.IsMatch(path,@"^[a-zA-Z]:\\") || path.AsSpan(3).Contains(':') || path.IndexOfAny(Path.GetInvalidPathChars()) >= 0) return false;
        return string.Equals(Path.GetFullPath(path),path,StringComparison.OrdinalIgnoreCase) &&
            new DriveInfo(path[..3]).DriveType == DriveType.Fixed;
    }
    static string Key(DownloadJob job) => JsonSerializer.Serialize(new {job.Video.Id,job.Format,job.Quality,job.CustomName,job.Compatible,job.Folder});
    public static LegacyImport Preview(string directory,IEnumerable<SavedDownload> records,IEnumerable<DownloadJob> jobs,string? selectedQueue=null)
    {
        var plan = new LegacyImport();
        using var doc = Read(Path.Combine(directory,"settings.json"));
        var root = doc.RootElement;
        if (!root.TryGetProperty("settings",out var settings) || settings.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Electron 설정 파일을 확인하세요.");
        var folder = Text(settings,"folder");
        if (Local(folder) && Directory.Exists(folder)) plan.Folder = folder;
        plan.Theme = Text(settings,"theme") switch { "system"=>0,"light"=>1,"dark"=>2,_=>null };
        if (Yes(settings,"musicConsent")) plan.Tags = Yes(settings,"musicTagging");
        if (settings.TryGetProperty("checkAppUpdates", out var check) && check.ValueKind is JsonValueKind.True or JsonValueKind.False)
            plan.CheckUpdates=check.GetBoolean();
        var seen = records.Select(r=>r.FilePath).ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (root.TryGetProperty("history",out var rows))
        foreach(var row in rows.EnumerateArray())
        {
            var path = Text(row,"path");
            var format = Text(row,"format");
            if (format is not ("mp3" or "mp4") || !Local(path) || !Path.GetExtension(path).Equals("."+format,StringComparison.OrdinalIgnoreCase)
                || !DateTimeOffset.TryParse(Text(row,"at"),out var date) || !seen.Add(path))
            { plan.Skipped++; continue; }
            var info = new FileInfo(path);
            plan.Records.Add(new(info.Name,"",format.ToUpperInvariant(),0,date,info.Exists ? info.Length : 0,path));
        }
        var pathQueue = selectedQueue ?? Path.Combine(directory,"download-queue.json");
        if (!File.Exists(pathQueue)) return plan;
        using var queue = Read(pathQueue);
        if (queue.RootElement.GetProperty("schema").GetInt32()!=1) throw new InvalidDataException("지원하지 않는 대기열입니다.");
        var keys = jobs.Select(Key).ToHashSet();
        foreach(var row in queue.RootElement.GetProperty("rows").EnumerateArray())
        {
            if(Text(row,"status") is not ("waiting" or "interrupted" or "running")){plan.Skipped++;continue;}
            var id = Text(row,"videoId");
            var dest = Text(row,"folder");
            var format = Text(row,"format");
            var raw = Text(row,"quality");
            if (!Regex.IsMatch(id,@"^[A-Za-z0-9_-]{11}\z")
                || Yes(row,"staging") || row.TryGetProperty("receipt",out _) || !Local(dest) || !Directory.Exists(dest)
                || !row.TryGetProperty("options",out var opt) || Text(opt,"format")!=format || Text(opt,"quality")!=raw
                || opt.TryGetProperty("music",out _) || Text(opt,"name").Length>180 || Text(opt,"mode") is not ("" or "original" or "compatible")
                || !(format=="mp3" && raw is "128" or "192" or "256" or "320" ||
                     format=="mp4" && raw is "best" or "360" or "480" or "720" or "1080" or "1440" or "2160"))
            { plan.UnsupportedActive++; plan.Skipped++; continue; }
            var title = Text(row,"title");
            var job = new DownloadJob(new(id,title.Length>0 ? title : id,"Electron",0,[]),format.ToUpperInvariant(),raw=="best"?0:int.Parse(raw),dest)
                { CustomName=Text(opt,"name"),Compatible=Text(opt,"mode")=="compatible" };
            if (keys.Add(Key(job))) plan.Queue.Add(job); else plan.Skipped++;
        }
        return plan;
    }
    public void Merge(List<SavedDownload> rows)
    {
        var paths = rows.Select(r=>r.FilePath).ToHashSet(StringComparer.OrdinalIgnoreCase);
        rows.AddRange(Records.Where(r=>paths.Add(r.FilePath)));
        rows.Sort((a,b)=>b.Date.CompareTo(a.Date));
    }
}
