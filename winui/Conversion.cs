using System.Globalization;
using System.Text.Json;

namespace MediaDownloader;

public record ConvertOptions(string Folder, bool Mp3, int Quality, int Fps, string Encoder, int Crf, bool Fallback);
public record LocalMedia(string Path, long Bytes, double Seconds, string Codec, string Audio, int Width, int Height,
    string Rate, string Pixels, string Transfer, string Primaries, string Space, bool Dolby)
{
    public bool Hdr => Transfer is "smpte2084" or "arib-std-b67";
    public string Description => $"{Bytes / 1048576d:N2} MiB · {TimeSpan.FromSeconds(Seconds):g} · " +
        (Height > 0 ? $"{Width}×{Height} · {Rate} fps · {Codec} {(Hdr ? "HDR" : "")} · " : "") + Audio;
}

public sealed class Conversion(MediaService media)
{
    public static readonly string[] Extensions = [".mp4",".m4v",".mov",".mkv",".webm",".avi",".ts",".mpeg",".mpg",".flv",".ogg",".opus",".mp3",".wav",".aac",".m4a",".flac",".wmv",".wma"];
    private static readonly string[] Safe = ["-protocol_whitelist","file","-format_whitelist","mov,matroska,webm,avi,mpegts,mpeg,flv,ogg,mp3,wav,aac,flac,asf"];
    public static readonly Dictionary<string,string> Hardware = new()
    {
        ["h264_nvenc"]="NVIDIA NVENC", ["h264_qsv"]="Intel Quick Sync", ["h264_amf"]="AMD AMF"
    };
    public async Task<LocalMedia> Probe(string path, CancellationToken ct)
    {
        if (!Extensions.Contains(Path.GetExtension(path),StringComparer.OrdinalIgnoreCase)) throw new IOException("지원하지 않는 파일 형식입니다.");
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        var output = await media.RunAsync("ffprobe",["-v","error",..Safe,"-show_streams","-show_format","-of","json",path],timeout.Token);
        using var doc = JsonDocument.Parse(output);
        var streams = doc.RootElement.GetProperty("streams").EnumerateArray();
        static string Field(JsonElement e,string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name,out var v) ? v.ToString() : "";
        var v = streams.FirstOrDefault(s => Field(s,"codec_type") == "video" && Field(s.GetProperty("disposition"),"attached_pic") != "1");
        var a = streams.FirstOrDefault(s => Field(s,"codec_type") == "audio");
        if (!double.TryParse(Field(doc.RootElement.GetProperty("format"),"duration"), CultureInfo.InvariantCulture,out var seconds) ||
            !double.IsFinite(seconds) || seconds <= 0 || seconds > TimeSpan.MaxValue.TotalSeconds ||
            v.ValueKind == JsonValueKind.Undefined && a.ValueKind == JsonValueKind.Undefined) throw new IOException("재생 가능한 미디어를 확인할 수 없습니다.");
        int.TryParse(Field(v,"width"),out var w);
        int.TryParse(Field(v,"height"),out var h);
        var side = Field(v,"side_data_list");
        return new(path,new FileInfo(path).Length,seconds,Field(v,"codec_name"),Field(a,"codec_name"),w,h,
            Field(v,"avg_frame_rate"),Field(v,"pix_fmt"),Field(v,"color_transfer"),Field(v,"color_primaries"),Field(v,"color_space"),
            side.Contains("DOVI",StringComparison.OrdinalIgnoreCase) || side.Contains("Dolby Vision",StringComparison.OrdinalIgnoreCase));
    }

    public async Task CheckEncoder(string encoder,CancellationToken token)
    {
        if (!Hardware.ContainsKey(encoder)) throw new ArgumentException("인코더 오류");
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(12));
        await media.RunAsync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","color=s=1920x1080:r=60","-frames:v","6",
            "-c:v",encoder,"-pix_fmt","yuv420p","-f","null","-"],timeout.Token);
    }

    private static string[] Codecs(LocalMedia input, ConvertOptions options, string encoder)
    {
        if (options.Mp3)
        {
            if (input.Audio == "" || options.Quality is not (128 or 192 or 256 or 320)) throw new IOException("오디오 또는 비트레이트를 확인하세요.");
            return ["-map","0:a:0","-vn","-c:a","libmp3lame","-b:a",options.Quality+"k"];
        }
        if (input.Height <= 0) throw new IOException("영상 트랙이 없습니다.");
        var args = new List<string> { "-map","0:V:0","-map","0:a:0?" };
        var copy = encoder == "copy";
        if (copy)
        {
            if (options.Quality != 0 || options.Fps != 0) throw new IOException("해상도나 FPS를 변경하려면 H.264 변환을 선택하세요.");
            if (input.Codec is not ("h264" or "hevc" or "av1" or "vp9" or "mpeg4")) throw new IOException("MP4 복사 불가 · H.264 변환을 선택하세요.");
            args.AddRange(["-c:v","copy"]);
        }
        else
        {
            if (!Hardware.ContainsKey(encoder) && encoder != "libx264") throw new IOException("지원하지 않는 인코더입니다.");
            if (input.Dolby && !input.Hdr || input.Hdr && (input.Space is "" or "unknown" or "reserved" || input.Primaries is "" or "unknown" or "reserved"))
                throw new IOException("HDR 색상 정보를 확인할 수 없습니다. 원본 복사를 선택하세요.");
            var filters = new List<string>();
            if (input.Hdr)
            {
                filters.Add("zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=2,zscale=t=bt709:m=bt709:r=limited,format=yuv420p,sidedata=delete:type=MASTERING_DISPLAY_METADATA,sidedata=delete:type=CONTENT_LIGHT_LEVEL,sidedata=delete:type=DYNAMIC_HDR_PLUS,sidedata=delete:type=DYNAMIC_HDR_VIVID");
                args.AddRange(["-color_primaries","bt709","-color_trc","bt709","-colorspace","bt709","-color_range","tv"]);
            }
            filters.Add(options.Quality == 0 ? "pad=ceil(iw/2)*2:ceil(ih/2)*2" : $"scale=-2:'max(2,trunc(min(ih,{options.Quality})/2)*2)'");
            if (options.Fps > 0) filters.Add("fps="+options.Fps);
            args.AddRange(["-vf",string.Join(",",filters),"-c:v",encoder,"-pix_fmt","yuv420p","-fps_mode","passthrough"]);
            if (encoder == "libx264") args.AddRange(["-preset","veryfast","-threads:v","2","-crf",options.Crf.ToString()]);
        }
        bool preserveAudio = input.Audio == "aac" || copy && input.Audio is "mp3" or "opus" or "alac" or "ac3";
        args.AddRange(preserveAudio ? ["-c:a","copy"] : ["-c:a","aac","-b:a","256k"]);
        return args.ToArray();
    }

    public async Task<string> Run(LocalMedia input, ConvertOptions options, IProgress<MediaProgress> progress, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        Directory.CreateDirectory(options.Folder);
        MediaService.CheckSpace(new DriveInfo(Path.GetPathRoot(options.Folder)!).AvailableFreeSpace,
            options.Mp3 ? (long)(input.Seconds*options.Quality*125) : input.Bytes);
        var ext = options.Mp3 ? ".mp3" : ".mp4";
        var temp = Path.Combine(options.Folder,$".md-convert-{Guid.NewGuid():N}{ext}");
        using var lease = new TemporaryLease(temp);
        async Task Encode(string encoder,string stage)
        {
            double seconds = 0, speed = 0;
            progress.Report(new(stage));
            await media.RunAsync("ffmpeg",["-nostdin","-v","error","-n","-filter_threads","1","-threads","2",..Safe,"-i",input.Path,
                ..Codecs(input,options,encoder),"-map_metadata","-1","-map_chapters","-1","-progress","pipe:1","-nostats",temp],ct,line =>
            {
                var parts = line.Split('=',2);
                if (parts.Length != 2) return;
                if (parts[0] == "out_time_us" && long.TryParse(parts[1],out var us)) seconds = us/1000000d;
                if (parts[0] == "speed") double.TryParse(parts[1].TrimEnd('x'),CultureInfo.InvariantCulture,out speed);
                if (parts[0] == "progress")
                {
                    var left = speed > 0 ? $"{Math.Ceiling(Math.Max(0,input.Seconds-seconds)/speed)}초 남음" : "";
                    progress.Report(new(stage,Math.Clamp(100*seconds/input.Seconds,0,99.9),speed > 0 ? $"{speed:0.##}×" : "",left));
                }
            });
        }
        try
        {
            var stage = options.Mp3 ? "MP3 변환" : options.Encoder == "copy" ? "영상 복사" : Hardware.GetValueOrDefault(options.Encoder,"CPU") + (input.Hdr ? " · HDR → SDR" : " · H.264");
            try { await Encode(options.Encoder,stage); }
            catch (IOException ex) when (!options.Mp3 && Hardware.ContainsKey(options.Encoder) && options.Fallback && !ct.IsCancellationRequested)
            {
                File.Delete(temp);
                await Encode("libx264","CPU 대체 · " + ex.Message);
            }
            var result = await Probe(temp,ct);
            if (options.Mp3 ? result.Audio != "mp3" : result.Height == 0 || input.Audio != "" && result.Audio == "")
                throw new IOException("출력 스트림 검사 실패");
            if (!options.Mp3 && options.Encoder == "copy" &&
                (input.Codec != result.Codec || input.Width != result.Width || input.Height != result.Height ||
                input.Pixels != result.Pixels || input.Hdr && (input.Transfer != result.Transfer || input.Space != result.Space ||
                input.Primaries != result.Primaries) || input.Dolby && !result.Dolby))
                throw new IOException("영상 또는 색상 정보 보존에 실패했습니다.");
            var stem = Path.GetFileNameWithoutExtension(input.Path);
            for (int i=0; i<10000; i++)
            {
                ct.ThrowIfCancellationRequested();
                var output = Path.Combine(options.Folder,stem+(i==0 ? "" : $" ({i})")+ext);
                try { File.Move(temp,output); return output; }
                catch (IOException) when (File.Exists(output)) { }
            }
            throw new IOException("파일명 충돌");
        }
        finally { File.Delete(temp); }
    }
}
