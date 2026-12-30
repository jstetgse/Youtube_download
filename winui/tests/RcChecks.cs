using MediaDownloader.Setup;
using MediaDownloader;
using System.Net;

static class RcChecks
{
    public static async Task Run(string root,bool updates)
    {
        if(Environment.GetEnvironmentVariable("MD_WINUI_TEST_PROFILE")!="1")throw new Exception("isolated profile required");
        Directory.CreateDirectory(root);
        if(updates)
        {
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Media Downloader");
            if(Installation.DefaultFolder()!=folder) throw new Exception("Default folder");
            var user=new Installation(folder,new Version(2,0,30002),false,false);
            Installation.EnsureUserScope(null,false);
            Installation.EnsureUserScope(user,false);
            foreach(var (existing,requested) in new[]{(user with { Machine=true },false),(user,true)})
            {
                try { Installation.EnsureUserScope(existing,requested); throw new Exception("Machine scope accepted"); }
                catch(InvalidOperationException) { }
            }
            Console.WriteLine("PASS user default, upgrade scope and machine guards");
            var handler=new Fixture(Path.GetFullPath(Environment.GetEnvironmentVariable("MD_TEST_ASSETS") ?? "artifacts/stable"));
            using var http=new HttpClient(handler);
            var client=new ReleaseClient(http);
            var versions=new[]{"2.0.0-alpha09","2.0.0-alpha10","2.0.0-beta01","2.0.0-rc01","2.0.0","2.0.1-alpha01"};
            if(!versions.Select(ReleaseClient.Rank).SequenceEqual(versions.Select(ReleaseClient.Rank).Order()))throw new Exception("Order");
            var zip=await client.Check(false,false,default);
            if(zip?.version!="2.0.0" || !zip.asset.name.EndsWith(".zip"))throw new Exception("Channel");
            var zipPath=await client.Download(zip,root,new InlineProgressInt(),default);
            if(!File.Exists(zipPath))throw new Exception("Missing portable");
            Console.WriteLine("PASS release order, stable channel and verified ZIP download");
            handler.Mode="signature";
            try{await client.Check(true,true,default);throw new Exception("signature accepted");}
            catch(InvalidDataException ex){Console.WriteLine("PASS "+ex.Message);}
            handler.Mode="";
            var update=await client.Check(false,true,default)??throw new Exception("Stable missing");
            Console.WriteLine($"PASS signed update {update.version}, {update.asset.bytes}");
            var progress=new InlineProgressInt();
            handler.Mode="corrupt";
            try{await client.Download(update,root,progress,default);throw new Exception("digest accepted");}
            catch(InvalidDataException ex){Console.WriteLine("PASS "+ex.Message);}
            handler.Mode="";
            using var cancel=new CancellationTokenSource();
            try{await client.Download(update,root,new InlineProgressInt(cancel),cancel.Token);throw new Exception("cancel");}
            catch(OperationCanceledException){Console.WriteLine("PASS cancelled");}
            var path=await client.Download(update,root,progress,default);
            if(!File.Exists(path)||progress.Last!=100||Directory.EnumerateFiles(root,"*.part").Any())throw new Exception("Incomplete");
            Console.WriteLine("PASS verified installer download "+path);
            return;
        }
        var profile=Directory.CreateDirectory(Path.Combine(root,Guid.NewGuid().ToString("N"))).FullName;
        var settings=Path.Combine(profile,"settings.json");
        File.WriteAllText(settings,"old");
        try{CommitGuard.Import(profile,()=>{File.WriteAllText(settings,"changed");File.WriteAllText(Path.Combine(profile,"pending.json"),"[]");throw new IOException();});}
        catch(IOException){}
        if(File.ReadAllText(settings)!="old"||File.Exists(Path.Combine(profile,"pending.json")))throw new Exception("import recovery");
        Console.WriteLine("PASS failed migration restored previous JSON");
        var job=new DownloadJob(new VideoInfo("0N8yvxCsrBk","Earthrise","NASA",55,[]),"MP4",360,profile);
        var original=Path.Combine(profile,"local.tmp");
        var target=Path.Combine(profile,"saved.mp4");
        File.Copy("artifacts/beta01/copy/4k.mp4",original);
        var state=StateStore.DirectoryPath;
        Directory.CreateDirectory(state);
        using(var store=new PendingStore(profile)){store.Load();store.Save([job]);}
        await CommitGuard.Move(original,target,job.Id,default);
        File.Move(CommitGuard.ReceiptPath(state,job.Id),CommitGuard.ReceiptPath(profile,job.Id));
        using(var restored=new PendingStore(profile))
        {
            if(restored.Load().Length!=0||new HistoryStore(profile).Load().Count!=1)throw new Exception("duplicate");
        }
        Console.WriteLine("PASS final move before queue commit recovered once");
    }
    sealed class InlineProgressInt(CancellationTokenSource? cancel=null):IProgress<int>
    {
        public int Last;
        public void Report(int value){Last=value;if(value>=1)cancel?.Cancel();}
    }
    sealed class Fixture(string dir):HttpMessageHandler
    {
        public string Mode="";
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token)
        {
            var uri=request.RequestUri!;
            HttpContent response;
            if(uri.Host=="api.github.com")response=new StringContent("""[{"tag_name":"v2.0.1","draft":true,"prerelease":false},{"tag_name":"v2.0.0","draft":false,"prerelease":false}]""");
            else
            {
                var file=Path.Combine(dir,Path.GetFileName(uri.AbsolutePath));
                if(file.EndsWith(".exe") || file.EndsWith(".zip"))response=Mode=="corrupt"?new ByteArrayContent([0]):new StreamContent(File.OpenRead(file));
                else
                {
                    var data=File.ReadAllBytes(file);
                    if(Mode=="signature"&&file.EndsWith(".sig"))data[0]^=1;
                    response=new ByteArrayContent(data);
                }
            }
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){Content=response});
        }
    }
}