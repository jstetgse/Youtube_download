using MediaDownloader;
using System.Text.Json;
using System.Security.Cryptography;

static class BetaChecks
{
    public static async Task Run(string root,MediaService service)
    {
        if(Environment.GetEnvironmentVariable("MD_WINUI_TEST_PROFILE")!="1") throw new Exception("Test profile required");
        var folder=Directory.CreateDirectory(Path.Combine(root,"legacy-copy")).FullName;
        var source=Directory.GetFiles(root,"*.mkv")[0];
        var settings=Path.Combine(folder,"settings.json");
        var listing=Path.Combine(folder,"download-queue.json");
        var path=Path.Combine(folder,"달 🌙.mp3");
        File.Copy(Path.Combine(root,"audio","한글 🌎.mp3"),path);
        var record=new { id=Guid.NewGuid(), path, name="달 🌙",at=DateTimeOffset.Now,format="mp3" };
        File.WriteAllText(settings,JsonSerializer.Serialize(new { settings=new {folder,theme="light",musicTagging=true,musicConsent=true}, history=new[]{record,record,record with { path="bad.exe" }} }));
        var item=new { videoId="0N8yvxCsrBk", title="Earthrise",status="waiting",folder,format="mp4",quality="360",options=new {name="지구",format="mp4",quality="360",mode="original"} };
        File.WriteAllText(listing,JsonSerializer.Serialize(new {schema=1,rows=new[]{item,item,item with {status="done"},item with {videoId="bad"}}}));
        string Digest() => string.Join("",new[]{settings,listing,path}.Select(p=>Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(p)))));
        var digest=Digest();
        var plan=LegacyImport.Preview(folder,[],[]);
        var rows=new List<SavedDownload>();
        plan.Merge(rows);
        var second=LegacyImport.Preview(folder,rows,plan.Queue);
        if(plan.Folder!=folder || plan.Tags!=true || plan.Theme!=1 || plan.Skipped!=5 || rows.Count!=1 || rows[0].HasVideoLink || plan.Queue.Count!=1 ||
            !plan.Queue[0].Waiting || second.Records.Count+second.Queue.Count!=0 || digest!=Digest()) throw new Exception("Migration mismatch");
        Console.WriteLine("PASS legacy preview, dedup, invalid, source integrity");
        var engine=new Conversion(service);
        var info=await engine.Probe(source,CancellationToken.None);
        var output=Directory.CreateDirectory(Path.Combine(root,new string('l',110),new string('m',110))).FullName;
        var duplicate=Path.Combine(output,Path.GetFileNameWithoutExtension(source)+".mp4");
        File.WriteAllText(duplicate,"original");
        var result=await engine.Run(info,new(output,false,0,0,"copy",23,false),new Progress<MediaProgress>(),CancellationToken.None);
        if(result.Length<=260 || File.ReadAllText(duplicate)!="original") throw new Exception("Long path collision failed");
        Console.WriteLine($"PASS long path {result.Length} with collision");
        try { await engine.Run(info,new(duplicate,false,0,0,"copy",23,false),new Progress<MediaProgress>(),CancellationToken.None); throw new Exception("Invalid output accepted"); }
        catch(IOException) {Console.WriteLine("PASS invalid destination");}
        try { await engine.Run(info,new(folder,false,720,0,"copy",23,false),new Progress<MediaProgress>(),CancellationToken.None); throw new Exception("Invalid copy accepted"); }
        catch(IOException) {Console.WriteLine("PASS incompatible copy rejected");}
    }
}
