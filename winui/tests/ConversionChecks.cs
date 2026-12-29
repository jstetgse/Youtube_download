using System.Diagnostics;
using System.Security.Cryptography;
using MediaDownloader;

static class ConversionChecks
{
    public static async Task Run(MediaService media,string folder,bool toneOnly=false)
    {
        var engine = new Conversion(media);
        using var guard = new CancellationTokenSource(TimeSpan.FromMinutes(4));
        var ct = guard.Token;
        var inputs = Directory.GetFiles(folder,"*.mkv");
        var hashes = inputs.Select(p => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(p)))).ToArray();
        async Task<string> ConvertOne(string source, string target, string encoder, int height=0, int fps=0, bool audio=false)
        {
            var info = await engine.Probe(source,ct);
            var dest = Path.Combine(folder,target);
            var timer = Stopwatch.StartNew();
            var path = await engine.Run(info,new(dest,audio,height,fps,encoder,23,false),new Progress<MediaProgress>(p => Console.WriteLine($"{target} {p.Phase} {p.Percent:F1} {p.Speed} {p.Eta}")),ct);
            var result = await engine.Probe(path,ct);
            Console.WriteLine($"PASS {target} {timer.Elapsed.TotalSeconds:F2}s {result.Bytes} bytes {result.Description} {result.Pixels} {result.Transfer}");
            return path;
        }
        if (toneOnly)
        {
            var result = await ConvertOne(Path.Combine(folder,"hdr.mkv"),"tone-check","libx264",1080,30);
            var frames = await media.RunAsync("ffprobe",["-v","error","-select_streams","v:0","-show_frames","-of","json",result],ct);
            if (frames.Contains("Mastering display") || frames.Contains("Content light level") || !frames.Contains("bt709")) throw new Exception("SDR metadata mismatch");
            Console.WriteLine("PASS SDR metadata");
            return;
        }
        var sdr = inputs.Single(p => p.Contains("한글"));
        foreach (var source in inputs)
        {
            var output = await ConvertOne(source,"copy","copy");
            async Task<string> Hash(string path) => await media.RunAsync("ffmpeg",["-v","error","-i",path,"-map","0:v","-c","copy","-f","hash","-hash","sha256","-"],ct);
            var same = await Hash(source) == await Hash(output);
            if (!same) throw new Exception("Video stream changed");
            Console.WriteLine($"Video packet equality {source} {same}");
        }
        await ConvertOne(Path.Combine(folder,"hdr.mkv"),"tone","libx264",1080,30);
        await ConvertOne(sdr,"cpu","libx264");
        foreach (var encoder in Conversion.Hardware.Keys)
        {
            try
            {
                await engine.CheckEncoder(encoder,ct);
                await ConvertOne(sdr,encoder,encoder);
            }
            catch (Exception ex) { Console.WriteLine($"UNAVAILABLE {encoder} {ex.Message}"); }
        }
        var audio = await ConvertOne(sdr,"audio","libx264",192,0,true);
        await ConvertOne(audio,"audio","libx264",128,0,true);
        using var cancel = new CancellationTokenSource(400);
        try
        {
            await engine.Run(await engine.Probe(sdr,ct),new(folder,false,0,0,"libx264",23,false),new Progress<MediaProgress>(),cancel.Token);
            throw new Exception("Cancellation failed");
        }
        catch (OperationCanceledException) { Console.WriteLine("PASS cancelled"); }
        if (!hashes.SequenceEqual(inputs.Select(p => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(p))))) ||
            Directory.EnumerateFiles(folder,".md-convert-*",SearchOption.AllDirectories).Any()) throw new Exception("Input or temp mismatch");
        Console.WriteLine("PASS original hashes and temp cleanup");
    }
}
