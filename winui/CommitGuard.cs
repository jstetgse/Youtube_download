using System.Security.Cryptography;
using System.Text.Json;

namespace MediaDownloader;

internal static class CommitGuard
{
    static readonly string[] Files=["settings.json","history.json","pending.json","pending.json.bak"];
    static void Write(string path,byte[] data)
    {
        var temp=path+"."+Guid.NewGuid().ToString("N")+".new";
        using(var output=File.Open(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
        { output.Write(data); output.Flush(true); }
        File.Move(temp,path,true);
    }
    public static void Import(string dir,Action commit)
    {
        var name="backup-"+Guid.NewGuid().ToString("N");
        var backup=Directory.CreateDirectory(Path.Combine(dir,name)).FullName;
        var marker=Path.Combine(dir,"import.lock");
        if(File.Exists(marker))throw new IOException("이전 가져오기 복구가 필요합니다.");
        foreach(var file in Files)
        {
            var original=Path.Combine(dir,file);
            if(File.Exists(original)) File.Copy(original,Path.Combine(backup,file));
            else File.WriteAllText(Path.Combine(backup,file+".absent"),"");
        }
        Write(marker,JsonSerializer.SerializeToUtf8Bytes(name));
        try { commit(); File.Delete(marker); }
        catch { Recover(dir); throw; }
    }
    public static void Recover(string dir)
    {
        var marker=Path.Combine(dir,"import.lock");
        if(!File.Exists(marker))return;
        var name=JsonSerializer.Deserialize<string>(File.ReadAllBytes(marker))??"";
        if(!name.StartsWith("backup-") || !Guid.TryParseExact(name[7..],"N",out _))throw new IOException("백업 경로 오류");
        var backup=Path.Combine(dir,name);
        if(File.GetAttributes(backup).HasFlag(FileAttributes.ReparsePoint))throw new IOException("연결된 백업 폴더입니다.");
        foreach(var file in Files)
        {
            var original=Path.Combine(dir,file);
            var copy=Path.Combine(backup,file);
            if(File.Exists(copy))Write(original,File.ReadAllBytes(copy));
            else if(File.Exists(copy+".absent"))File.Delete(original);
            else throw new IOException("가져오기 백업이 불완전합니다.");
        }
        File.Delete(marker);
    }

    internal record Receipt(string Target,long Bytes,string Digest);
    internal static string ReceiptPath(string dir,Guid id)=>Path.Combine(dir,$"commit-{id:N}.json");
    public static async Task Move(string source,string target,Guid id,CancellationToken token)
    {
        using var input=File.Open(source,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete);
        var receipt=new Receipt(target,input.Length,Convert.ToHexString(await SHA256.HashDataAsync(input,token)));
        var marker=ReceiptPath(StateStore.DirectoryPath,id);
        Write(marker,JsonSerializer.SerializeToUtf8Bytes(receipt));
        try { token.ThrowIfCancellationRequested(); File.Move(source,target); }
        catch { File.Delete(marker); throw; }
    }
    public static bool Completed(string dir,DownloadJob job)
    {
        var marker=ReceiptPath(dir,job.Id);
        if(!File.Exists(marker))return false;
        var r=JsonSerializer.Deserialize<Receipt>(File.ReadAllBytes(marker));
        if(r==null || !Path.TrimEndingDirectorySeparator(job.Folder).Equals(Path.GetDirectoryName(r.Target),StringComparison.OrdinalIgnoreCase)
            || !Path.GetExtension(r.Target).Equals("."+job.Format,StringComparison.OrdinalIgnoreCase)
            || !File.Exists(r.Target) || new FileInfo(r.Target).Length!=r.Bytes)return false;
        using var input=File.OpenRead(r.Target);
        if(Convert.ToHexString(SHA256.HashData(input))!=r.Digest)return false;
        new HistoryStore(dir).Change(list=>{
            if(!list.Any(x=>x.FilePath.Equals(r.Target,StringComparison.OrdinalIgnoreCase)))
                list.Insert(0,new(job.Title,job.Video.Id,job.Format,job.Quality,File.GetLastWriteTimeUtc(r.Target),r.Bytes,r.Target));
        });
        return true;
    }
}