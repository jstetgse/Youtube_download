using System.Text.Json;
using System.Security.Cryptography;
using System.IO;
using System.Diagnostics;

namespace MediaDownloader.Setup;

internal static class Transfer
{
    internal static string Source => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"Media Downloader");
    internal static string Digest(string path)
    {
        using var stream=File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(stream));
    }

    // Never edit Electron's JSON, staging area, covers or downloaded media.
    internal static int Import(string source, string destination)
    {
        var settings=Path.Combine(source,"settings.json");
        var queue=Path.Combine(source,"download-queue.json");
        var backup=queue+".bak";
        if(!File.Exists(settings) && !File.Exists(queue) && !File.Exists(backup)) return 0;
        Directory.CreateDirectory(destination);
        if(new DirectoryInfo(destination).Attributes.HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("연결된 데이터 폴더입니다.");
        foreach(var item in new[]{"settings.json","history.json","pending.json","pending.json.bak","pending.json.lock","history.json.lock"})
        {
            var path=Path.Combine(destination,item);
            if(File.Exists(path) && File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)) throw new IOException("연결된 데이터 파일입니다.");
        }
        using var pending=new PendingStore(destination);
        var existing=pending.Load();
        var history=new HistoryStore(destination);
        var config=Path.Combine(destination,"settings.json");
        var prefs=File.Exists(config)?JsonSerializer.Deserialize<Preferences>(File.ReadAllBytes(config))??throw new JsonException():new Preferences();
        var snapshot=Directory.CreateDirectory(Path.Combine(destination,"electron-"+Guid.NewGuid().ToString("N"))).FullName;
        foreach(var file in new[]{settings,queue,backup})
        {
            if(!File.Exists(file))continue;
            if(File.GetAttributes(file).HasFlag(FileAttributes.ReparsePoint)||new FileInfo(file).Length>8*1024*1024)throw new IOException("원본 JSON 확인이 필요합니다.");
            File.Copy(file,Path.Combine(snapshot,Path.GetFileName(file)));
        }
        var input=Path.Combine(snapshot,"settings.json");
        if(!File.Exists(input))File.WriteAllText(input,"{\"settings\":{}}");
        string? selected=null;
        long revision=-1;
        foreach(var name in new[]{"download-queue.json","download-queue.json.bak"})
        {
            var path=Path.Combine(snapshot,name);
            if(!File.Exists(path))continue;
            try
            {
                using var json=JsonDocument.Parse(File.ReadAllBytes(path));
                var root=json.RootElement;
                if(root.GetProperty("schema").GetInt32()!=1 || root.GetProperty("rows").ValueKind!=JsonValueKind.Array)continue;
                var n=root.GetProperty("revision").GetInt64();
                if(n>revision){selected=path;revision=n;}
            }
            catch(Exception e) when(e is JsonException or InvalidOperationException or FormatException or KeyNotFoundException){}
        }
        if(selected==null && (File.Exists(queue)||File.Exists(backup)))throw new InvalidDataException("대기열 복구가 필요합니다.");
        var plan=LegacyImport.Preview(snapshot,history.Load(),existing,selected);
        var marker=Path.Combine(destination,"imported-"+Digest(input)+(selected==null?"":Digest(selected)));
        if(File.Exists(marker))return 0;
        prefs.Folder=plan.Folder??prefs.Folder;
        prefs.Theme=plan.Theme??prefs.Theme;
        prefs.AutoTags=plan.Tags??prefs.AutoTags;
        prefs.CheckUpdates=plan.CheckUpdates??prefs.CheckUpdates;
        CommitGuard.Import(destination,()=>{
            history.Change(plan.Merge);
            pending.Save(existing.Concat(plan.Queue));
            var tmp=config+"."+Guid.NewGuid().ToString("N")+".tmp";
            File.WriteAllBytes(tmp,JsonSerializer.SerializeToUtf8Bytes(prefs));
            File.Move(tmp,config,true);
        });
        File.WriteAllText(marker,Path.GetFileName(snapshot));
        return plan.UnsupportedActive;
    }

    internal static bool Open(string exe)
    {
        using var app=Process.Start(new ProcessStartInfo(exe){WorkingDirectory=Path.GetDirectoryName(exe)!,UseShellExecute=false});
        if(app==null)return false;
        for(int i=0;i<100;i++){
            if(app.WaitForExit(200))return false;
            app.Refresh();
            if(app.MainWindowHandle!=IntPtr.Zero)return !app.WaitForExit(800);
        }
        return false;
    }
}
