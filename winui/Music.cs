using System.Text.Json;
using System.Text.RegularExpressions;

namespace MediaDownloader;

public record Song(string Title = "", string Artist = "", string Album = "", string AlbumArtist = "",
    uint Year = 0, string Genre = "", uint Track = 0, uint Disc = 0, string Composer = "");
public record Edition(string Id, Song Song, string Recording = "")
{
    public override string ToString() => $"{Song.Artist} · {Song.Title} — {Song.Album} {Song.Year}";
}

public static class Music
{
    public static (Song Tags, byte[]? Cover) Read(string path)
    {
        using var file = TagLib.File.Create(path);
        var t = file.Tag;
        var picture = t.Pictures.FirstOrDefault(p => p.Type == TagLib.PictureType.FrontCover) ?? t.Pictures.FirstOrDefault();
        return (new(t.Title ?? "", t.JoinedPerformers ?? "", t.Album ?? "", t.JoinedAlbumArtists ?? "", t.Year,
            t.JoinedGenres ?? "", t.Track, t.Disc, t.JoinedComposers ?? ""), picture?.Data.Data);
    }

    public static void Save(string path, Song tags, byte[]? cover, bool changeCover, CancellationToken token)
    {
        if (!File.Exists(path) || !path.EndsWith(".mp3", StringComparison.OrdinalIgnoreCase)) throw new IOException("MP3 파일을 확인하세요.");
        var stamp = File.GetLastWriteTimeUtc(path);
        var temp = Path.Combine(Path.GetDirectoryName(path)!, $".md-{Guid.NewGuid():N}.mp3");
        try
        {
            File.Copy(path, temp);
            using (var file = TagLib.File.Create(temp))
            {
                var t = file.Tag;
                if ((t.Title ?? "") != tags.Title) t.Title = tags.Title;
                if (t.JoinedPerformers != tags.Artist) t.Performers = [tags.Artist];
                if ((t.Album ?? "") != tags.Album) t.Album = tags.Album;
                if (t.JoinedAlbumArtists != tags.AlbumArtist) t.AlbumArtists = [tags.AlbumArtist];
                if (t.JoinedGenres != tags.Genre) t.Genres = [tags.Genre];
                if (t.JoinedComposers != tags.Composer) t.Composers = [tags.Composer];
                t.Year = tags.Year;
                t.Track = tags.Track;
                t.Disc = tags.Disc;
                if (changeCover)
                {
                    var other = t.Pictures.Where(p => p.Type != TagLib.PictureType.FrontCover).ToList();
                    if (!t.Pictures.Any(p => p.Type == TagLib.PictureType.FrontCover) && other.Count > 0) other.RemoveAt(0);
                    if (cover != null) other.Insert(0, new TagLib.Picture(new TagLib.ByteVector(cover))
                        { Type = TagLib.PictureType.FrontCover, MimeType = "image/jpeg", Description = "Cover" });
                    t.Pictures = other.ToArray();
                }
                file.Save();
            }
            var saved = Read(temp);
            if (saved.Tags != tags || changeCover && cover != null && !(saved.Cover ?? []).SequenceEqual(cover))
                throw new IOException("저장한 태그 또는 커버를 검증하지 못했습니다.");
            token.ThrowIfCancellationRequested();
            if (File.GetLastWriteTimeUtc(path) != stamp) throw new IOException("외부에서 파일이 변경됐습니다.");
            File.Replace(temp, path, null);
        }
        finally { File.Delete(temp); }
    }

    private static readonly HttpClient Client = new(new HttpClientHandler { AllowAutoRedirect = false })
        { Timeout = TimeSpan.FromSeconds(12), MaxResponseContentBufferSize = 8 * 1024 * 1024 };
    private static readonly SemaphoreSlim Gate = new(1);
    private static long next;
    private static async Task<byte[]> Fetch(string address, CancellationToken token)
    {
        var uri = new Uri(address);
        for (int i = 0; i < 5; i++)
        {
            if (uri.Scheme != "https" || !uri.IsDefaultPort || uri.UserInfo.Length > 0 ||
                !(uri.Host is "musicbrainz.org" or "coverartarchive.org" or "archive.org" or "i.ytimg.com" ||
                  uri.Host.EndsWith(".archive.org", StringComparison.Ordinal))) throw new IOException("지원하지 않는 이미지 주소");
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            request.Headers.UserAgent.ParseAdd("MediaDownloader/2.0.0-alpha05 (https://github.com/jstetgse/Media-Downloader-Releases)");
            using var response = await Client.SendAsync(request, token);
            if (response.Headers.Location is { } location && (int)response.StatusCode is >= 300 and < 400)
            {
                uri = new Uri(uri, location);
                continue;
            }
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadAsByteArrayAsync(token);
        }
        throw new IOException("리디렉션 제한 초과");
    }

    private static async Task<JsonElement> Lookup(string query, CancellationToken token)
    {
        await Gate.WaitAsync(token);
        try
        {
            await Task.Delay((int)Math.Max(0, next - Environment.TickCount64), token);
            next = Environment.TickCount64 + 1100;
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    using var doc = JsonDocument.Parse(await Fetch("https://musicbrainz.org/ws/2/" + query + "&fmt=json", token));
                    return doc.RootElement.Clone();
                }
                catch (HttpRequestException ex) when (attempt < 1 && (int?)ex.StatusCode is 503 or 429)
                {
                    await Task.Delay(2100, token);
                    next = Environment.TickCount64 + 1100;
                }
            }
        }
        finally { Gate.Release(); }
    }
    private static string Field(JsonElement e, string key) => e.TryGetProperty(key, out var v) ? v.ToString() : "";
    private static JsonElement[] Items(JsonElement e, string key) =>
        e.TryGetProperty(key, out var list) && list.ValueKind == JsonValueKind.Array ? list.EnumerateArray().ToArray() : [];
    private static string Credits(JsonElement e) => string.Concat(Items(e,"artist-credit").Select(c => Field(c,"name") + Field(c,"joinphrase")));
    private static string Key(string text) => Regex.Replace(text.Normalize().ToLowerInvariant(), @"\s+", " ").Trim();
    private static string Variant(string title) => string.Join("|", Regex.Matches(Key(title),
        @"\b(?:live|remix(?:ed)?|mix|cover|remaster(?:ed)?|acoustic|instrumental|karaoke|demo|sped up|slowed|edit|deluxe|expanded|anniversary)\b|ライヴ|ライブ|リミックス|カバー|リマスター|라이브|리믹스|커버|리마스터")
        .Select(m => m.Value).Distinct().Order());

    public static async Task<Song> Details(Edition item, CancellationToken token)
    {
        var song = item.Song;
        if (!Guid.TryParse(item.Recording, out var recording)) return song;
        if (Guid.TryParse(item.Id, out var rid))
        {
            var release = await Lookup($"release/{rid}?inc=recordings+artist-credits+media", token);
            var tracks = (from disc in Items(release,"media") from track in Items(disc,"tracks")
                          where track.TryGetProperty("recording", out var rec) && Field(rec,"id") == recording.ToString()
                          select (disc,track)).ToArray();
            if (tracks.Length != 1) throw new IOException("앨범에서 곡을 확정할 수 없습니다.");
            uint.TryParse(Field(tracks[0].disc,"position"), out var discNumber);
            uint.TryParse(Field(tracks[0].track,"position"), out var trackNumber);
            song = song with { Disc = discNumber, Track = trackNumber, AlbumArtist = Credits(release) };
        }
        try
        {
            var info = await Lookup($"recording/{recording}?inc=genres+work-rels+work-level-rels+artist-rels",token);
            var genre = Items(info,"genres").OrderByDescending(g => int.TryParse(Field(g,"count"),out var count) ? count : 0)
                .Select(g => Field(g,"name")).FirstOrDefault() ?? "";
            var authors = from link in Items(info,"relations")
                          where Field(link,"type") == "performance" && link.TryGetProperty("work",out _)
                          from relation in Items(link.GetProperty("work"),"relations")
                          where Field(relation,"type") == "composer" && relation.TryGetProperty("artist",out _)
                          select Field(relation.GetProperty("artist"),"name");
            song = song with { Genre = genre, Composer = string.Join(", ",authors.Distinct()) };
        }
        catch (HttpRequestException) { }
        return song;
    }
    public static async Task<List<Edition>> Search(string title, string artist, double duration, bool automatic, CancellationToken token, string album = "")
    {
        var query = Uri.EscapeDataString($"recording:\"{title.Replace("\"","")}\" AND artist:\"{artist.Replace("\"","")}\"");
        var root = await Lookup($"recording/?query={query}&limit=25", token);
        var all = Items(root, "recordings");
        var matches = all.Where(r => Field(r,"video") != "True" && (!automatic ||
            Key(Field(r,"title")) == Key(title) && Key(Credits(r)) == Key(artist) &&
            double.TryParse(Field(r,"length"), out var ms) && Math.Abs(ms - duration * 1000) <= 5000 &&
            Field(r,"disambiguation") == "")).ToArray();
        if (automatic && (matches.Length != 1 || Field(root,"count") != all.Length.ToString())) return [];
        var results = new List<Edition>();
        foreach (var r in matches)
        {
            if (!Guid.TryParse(Field(r,"id"), out var id)) continue;
            var song = new Song(Field(r,"title"), Credits(r));
            var releases = Items(r,"releases");
            if (automatic)
            {
                var listing = await Lookup($"release?recording={id}&status=official&inc=artist-credits+media&limit=100", token);
                releases = Items(listing,"releases");
                var complete = Field(listing,"release-count") == releases.Length.ToString();
                releases = releases.Where(rel => (album == "" || Key(Field(rel,"title")) == Key(album)) &&
                    Variant(Field(rel,"title") + " " + Field(rel,"disambiguation")) == Variant(album)).ToArray();
                if (!complete || releases.Length != 1) return [new("", song, id.ToString())];
            }
            foreach (var release in releases.Where(x => Field(x,"status") == "Official"))
            {
                if (!Guid.TryParse(Field(release,"id"), out var rid)) continue;
                uint.TryParse(Field(release,"date").Split('-')[0], out uint year);
                var tags = song with { Album = Field(release,"title"), AlbumArtist = Credits(release), Year = year };
                results.Add(new(rid.ToString(), tags, id.ToString()));
                if (results.Count >= 60) return results;
            }
        }
        return results;
    }
    public static Task<byte[]> Archive(string id, CancellationToken token) =>
        Fetch($"https://coverartarchive.org/release/{Guid.Parse(id)}/front-500", token);
    public static async Task<byte[]> Youtube(string id, CancellationToken token)
    {
        foreach (var name in new[] { "maxresdefault", "hqdefault" })
        {
            try { return await Fetch($"https://i.ytimg.com/vi/{id}/{name}.jpg", token); }
            catch (HttpRequestException) when (name == "maxresdefault") { }
        }
        throw new IOException("썸네일 없음");
    }
    public static async Task<string> Annotate(string path, VideoInfo video, bool auto, int art, CancellationToken token)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(18));
        var ct = timeout.Token;
        var tags = new Song();
        string service = "";
        byte[]? image = null;
        try
        {
            var parts = Regex.Split(video.Title, @"\s+[-–—]\s+");
            var hint = video.Source ?? (parts.Length == 2 ? new Song(parts[1], parts[0]) : new Song());
            if (hint.Title.Length > 0 && hint.Artist.Length > 0 && Variant(video.Title) == Variant(hint.Title))
            {
                var found = await Search(hint.Title, hint.Artist, video.Duration, true, ct, hint.Album);
                if (found.Count == 1)
                {
                    var verified = await Details(found[0],ct);
                    if (auto) tags = verified;
                    if (art > 0 && found[0].Id != "") image = await Archive(found[0].Id, ct);
                }
            }
        }
        catch (HttpRequestException ex) { service = ex.StatusCode is {} code ? $"음악 서비스 오류 HTTP {(int)code} · " : "음악 서비스 연결 실패 · "; }
        catch (OperationCanceledException) when (!token.IsCancellationRequested) { service = "음악 조회 시간 초과 · "; }
        catch (Exception) when (!token.IsCancellationRequested) { service = "음악 정보 처리 오류 · "; }
        try
        {
            token.ThrowIfCancellationRequested();
            bool fallback = image == null && art == 2;
            if (fallback)
            {
                foreach (var link in video.SquareImages)
                {
                    try { image = await Fetch(link,ct); break; }
                    catch (HttpRequestException) { }
                }
                image ??= await Youtube(video.Id, ct);
            }
            if (image != null) image = (await Cover.Render(image, fallback ? 1 : 0, 1, .5, .5)).Bytes;
        }
        catch (Exception) when (!token.IsCancellationRequested) { image = null; }
        token.ThrowIfCancellationRequested();
        if (image != null || tags != new Song())
            await Task.Run(() => Save(path, tags == new Song() ? Read(path).Tags : tags, image, image != null, token), token);
        return service + (auto ? tags == new Song() ? (service.Length == 0 ? "일치하는 곡 미확정 " : "태그 생략 ") : "태그 적용 " : "") + (art > 0 ? image == null ? "커버 없음" : "커버 적용" : "");
    }
}
