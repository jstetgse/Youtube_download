using System.Text.RegularExpressions;

namespace MediaDownloader;

public record Song(string Title = "", string Artist = "", string Album = "", string AlbumArtist = "",
    uint Year = 0, string Genre = "", uint Track = 0, uint Disc = 0, string Composer = "");
public record Track(string Id, int Height, double Fps, string Range, string Ext, string Video, string Audio, double Abr)
{
    public bool HasVideo => Video.Length > 0 && Video != "none";
    public bool HasAudio => Audio.Length > 0 && Audio != "none";
    public bool Mp4Video => Regex.IsMatch(Video, @"^(avc[13]|h264|hev1|hvc1|hevc|av01|av1|vp09|vp9)(\.|$)");
}
public record VideoInfo(string Id, string Title, string Channel, double Duration, Track[] Tracks)
{
    public string[] SquareImages { get; init; } = [];
    public Song? Source { get; init; }
    public string Url => "https://www.youtube.com/watch?v=" + Id;
    public string Thumbnail => "https://i.ytimg.com/vi/" + Id + "/hqdefault.jpg";
    public int[] Heights => Tracks.Where(t => t.HasVideo && t.Height > 0 && t.Height <= 2160).Select(t => t.Height).Distinct().OrderDescending().ToArray();
    public string AudioQuality => string.Join(", ", Tracks.Where(t => t.HasAudio && t.Abr > 0).Select(t => (int)Math.Round(t.Abr)).Distinct().OrderDescending().Select(n => n + " kbps"));
}
public record MediaProgress(string Phase, double? Percent = null, string Speed = "", string Eta = "");
