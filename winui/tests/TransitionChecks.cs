using MediaDownloader;
using MediaDownloader.Setup;
using System.Text.Json;

static class TransitionChecks
{
    public static void Run(string root)
    {
        var test=Directory.CreateDirectory(Path.Combine(root,Guid.NewGuid().ToString("N"))).FullName;
        var old=Path.Combine(test,"old");
        Directory.CreateDirectory(old);
        var dest=Path.Combine(test,"new");
        var file=Path.Combine(old,"media.mp4");
        File.WriteAllText(file,"preserve");
        var settings=new {settings=new {folder=old,theme="dark",checkAppUpdates=false,musicTagging=true,musicConsent=true},
            history=new[]{new{path=file,at=DateTimeOffset.Now,format="mp4"}}};
        File.WriteAllText(Path.Combine(old,"settings.json"),JsonSerializer.Serialize(settings));
        var queue=Path.Combine(old,"download-queue.json");
        File.WriteAllText(queue,"invalid");
        var row=new {videoId="0N8yvxCsrBk",status="waiting",folder=old,format="mp4",quality="1080",options=new {name="sample",format="mp4",mode="original",quality="1080"}};
        File.WriteAllText(queue+".bak", JsonSerializer.Serialize(new{schema=1,revision=1,rows=new[]{row}}));
        Check(old,dest);
        var actual=Path.Combine(root,"electron-profile");
        if(Directory.Exists(actual))Check(actual,Path.Combine(test,"actual"));
        File.WriteAllText(queue+".bak","broken");
        var previous=Transfer.Digest(Path.Combine(dest,"pending.json"));
        try{Transfer.Import(old,dest);throw new Exception("Bad queue accepted");}
        catch(InvalidDataException){}
        if(previous!=Transfer.Digest(Path.Combine(dest,"pending.json")))throw new Exception("Queue lost");
        Console.WriteLine("PASS damaged source leaves destination intact");
    }
    static void Check(string old,string dest)
    {
        string Original()=>string.Join(";",Directory.EnumerateFiles(old).Where(p=>p.EndsWith(".mp4")||p.Contains(".json")).Order().Select(Transfer.Digest));
        var before=Original();
        if(Transfer.Import(old,dest)!=0 || Transfer.Import(old,dest)!=0)throw new Exception("unexpected job");
        var prefs=JsonSerializer.Deserialize<Preferences>(File.ReadAllBytes(Path.Combine(dest,"settings.json")))!;
        using var queue=new PendingStore(dest);
        var job=queue.Load().Single();
        if(!job.Waiting||job.Quality!=1080||prefs.Theme!=2||!prefs.AutoTags||prefs.CheckUpdates||
            prefs.Folder!=old||new HistoryStore(dest).Load().Count!=1||before!=Original())throw new Exception("migration mismatch");
        Console.WriteLine("PASS "+Path.GetFileName(old)+" settings, history, queue, dedup and source hashes");
    }
}
