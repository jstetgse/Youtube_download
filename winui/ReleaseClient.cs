using System.Text.Json;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using NSec.Cryptography;

namespace MediaDownloader;

internal sealed record Asset(string name,long bytes,string sha256);
internal sealed record ReleaseInfo(string version,string notes,Asset asset);

internal sealed class ReleaseClient
{
    public const string VersionName="2.0.0-rc01";
    const string Repo="jstetgse/Media-Downloader-Releases";
    const string Public="MCowBQYDK2VwAyEASv+YTfr2e+hFrGuPsuUZ7aV+wi3PiRdTZqbqFB8F2o8=";
    static readonly HttpClient Client=new(new HttpClientHandler{AllowAutoRedirect=false}){Timeout=Timeout.InfiniteTimeSpan};
    readonly HttpClient http;
    internal ReleaseClient(HttpClient? transport=null) => http=transport??Client;
    public static Version Rank(string value)
    {
        var m=Regex.Match(value,@"^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,4})(?:-(alpha|beta|rc)([0-9]{1,4}))?\z",RegexOptions.CultureInvariant);
        if(!m.Success) throw new InvalidDataException("버전 형식 오류");
        int stage=m.Groups[4].Value switch{"alpha"=>0,"beta"=>10000,"rc"=>20000,_=>30000};
        return new(int.Parse(m.Groups[1].Value),int.Parse(m.Groups[2].Value),int.Parse(m.Groups[3].Value),
            stage+(stage==30000?0:int.Parse(m.Groups[5].Value)));
    }
    static string Url(string v,string file)=>$"https://github.com/{Repo}/releases/download/v{v}/{file}";
    async Task<HttpResponseMessage> Open(string url,CancellationToken ct)
    {
        var uri=new Uri(url);
        for(int i=0;i<5;i++)
        {
            if(uri.Scheme!="https" || !uri.IsDefaultPort || uri.UserInfo!="" ||
               uri.Host is not ("api.github.com" or "github.com" or "release-assets.githubusercontent.com" or "objects.githubusercontent.com"))
                throw new InvalidDataException("배포 출처 확인 실패");
            using var req=new HttpRequestMessage(HttpMethod.Get,uri);
            req.Headers.UserAgent.ParseAdd("MediaDownloader-WinUI/"+VersionName);
            var response=await http.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct);
            if(response.StatusCode==System.Net.HttpStatusCode.OK) return response;
            using(response)
            {
                if((int)response.StatusCode is >=300 and <400 && response.Headers.Location is Uri target)
                    uri=new Uri(uri,target);
                else throw new HttpRequestException($"업데이트 서버 HTTP {(int)response.StatusCode}");
            }
        }
        throw new IOException("리디렉션 한도 초과");
    }
    async Task<byte[]> Small(string url,int limit,CancellationToken ct)
    {
        using var response=await Open(url,ct);
        await response.Content.LoadIntoBufferAsync(limit,ct);
        return await response.Content.ReadAsByteArrayAsync(ct);
    }
    public async Task<ReleaseInfo?> Check(bool preview,bool installed,CancellationToken token)
    {
        using var time=CancellationTokenSource.CreateLinkedTokenSource(token);
        time.CancelAfter(TimeSpan.FromSeconds(15));
        var ct=time.Token;
        using var feed=JsonDocument.Parse(await Small($"https://api.github.com/repos/{Repo}/releases?per_page=30",4*1024*1024,ct));
        var best=Rank(VersionName);
        string? next=null;
        foreach(var item in feed.RootElement.EnumerateArray())
        {
            if(item.GetProperty("draft").GetBoolean() || !preview && item.GetProperty("prerelease").GetBoolean()) continue;
            var tag=item.GetProperty("tag_name").GetString();
            if(tag==null || !tag.StartsWith('v') || !preview && tag.Contains('-')) continue;
            Version rank;
            try { rank=Rank(tag[1..]); } catch(InvalidDataException){continue;}
            if(rank<=best) continue;
            next=tag[1..];best=rank;
        }
        if(next==null)return null;
        var data=await Small(Url(next,"winui-update.json"),65536,ct);
        var sig=await Small(Url(next,"winui-update.json.sig"),64,ct);
        var alg=SignatureAlgorithm.Ed25519;
        var key=PublicKey.Import(alg,Convert.FromBase64String(Public)[12..],KeyBlobFormat.RawPublicKey);
        if(sig.Length!=64 || !alg.Verify(key,data,sig)) throw new InvalidDataException("배포 서명 검증 실패");
        using var manifest=JsonDocument.Parse(data);
        var root=manifest.RootElement;
        var asset=root.GetProperty("assets").GetProperty(installed?"installed":"portable").Deserialize<Asset>();
        string expected=installed?$"Media-Downloader-Setup-{next}-x64.exe":$"Media-Downloader-WinUI-{next}-x64.zip";
        if(root.GetProperty("schema").GetInt32()!=2 || root.GetProperty("version").GetString()!=next ||
            asset==null || asset.name!=expected || asset.bytes is <1 or >1_000_000_000 || !Regex.IsMatch(asset.sha256,@"^[a-f0-9]{64}\z"))
            throw new InvalidDataException("릴리스 정보 불일치");
        return new(next,root.GetProperty("notes").GetString()??"",asset);
    }
    public async Task<string> Download(ReleaseInfo info,string directory,IProgress<int> progress,CancellationToken ct)
    {
        Directory.CreateDirectory(directory);
        var path=Path.Combine(directory,info.asset.name);
        var partial=path+"."+Guid.NewGuid().ToString("N")+".part";
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(45));
        try
        {
            using var response=await Open(Url(info.version,info.asset.name),timeout.Token);
            await using var stream=await response.Content.ReadAsStreamAsync(timeout.Token);
            using var hash=System.Security.Cryptography.IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            var buffer=new byte[131072];long bytes=0;int last=-1;
            await using(var output=new FileStream(partial,FileMode.CreateNew,FileAccess.Write,FileShare.None,131072,true))
            {
                int count;
                while((count=await stream.ReadAsync(buffer,timeout.Token))>0)
                {
                    timeout.CancelAfter(TimeSpan.FromSeconds(45));
                    bytes+=count;
                    if(bytes>info.asset.bytes)throw new InvalidDataException("파일 크기 초과");
                    await output.WriteAsync(buffer.AsMemory(0,count),ct);
                    hash.AppendData(buffer,0,count);
                    int pct=(int)(bytes*100/info.asset.bytes);
                    if(pct!=last)progress.Report(last=pct);
                }
            }
            ct.ThrowIfCancellationRequested();
            if(bytes!=info.asset.bytes || Convert.ToHexStringLower(hash.GetHashAndReset())!=info.asset.sha256)
                throw new InvalidDataException("업데이트 파일 SHA-256 또는 크기 불일치");
            File.Move(partial,path,true);
            return path;
        }
        finally { if(File.Exists(partial)) File.Delete(partial); }
    }
}