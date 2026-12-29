using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.Storage.Pickers;
using Windows.Storage.Streams;

namespace MediaDownloader;

public sealed partial class MainWindow
{
    private async void PickMusic(object sender, RoutedEventArgs args)
    {
        var picker = new FileOpenPicker();
        picker.FileTypeFilter.Add(".mp3");
        WinRT.Interop.InitializeWithWindow.Initialize(picker, WinRT.Interop.WindowNative.GetWindowHandle(this));
        if (await picker.PickSingleFileAsync() is { } file) await OpenMusic(file.Path,null);
    }
    private async void EditMusic(object sender, RoutedEventArgs args)
    {
        if (sender is Button { Tag: SavedDownload item }) await OpenMusic(item.FilePath,item);
    }
    private async Task OpenMusic(string path, SavedDownload? item)
    {
        try
        {
            if (!path.EndsWith(".mp3",StringComparison.OrdinalIgnoreCase)) return;
            var stamp = File.GetLastWriteTimeUtc(path);
            var initial = await Task.Run(() => Music.Read(path));
            using var editor = new MusicEditor(this, initial.Tags, initial.Cover, item?.Id);
            if (await editor.ShowAsync() != ContentDialogResult.Primary) return;
            if (File.GetLastWriteTimeUtc(path) != stamp) throw new IOException("편집 중 파일이 변경됐습니다.");
            var tags = editor.Tags;
            var bytes = editor.Result;
            await Task.Run(() => Music.Save(path,tags,bytes,editor.Changed,default));
            if (item != null) EditHistory(rows =>
            {
                int i = rows.IndexOf(item);
                if (i >= 0) rows[i] = item with { Bytes = new FileInfo(path).Length };
            });
            StatusBar.Text = "음악 정보 저장 완료";
        }
        catch (Exception ex) { StatusBar.Text = "음악 편집 오류 · " + ex.Message; }
    }
}

internal sealed class MusicEditor : ContentDialog, IDisposable
{
    private readonly MainWindow owner;
    private readonly CancellationTokenSource lifetime = new();
    private readonly TextBox[] fields = new[] { "곡 제목", "아티스트", "앨범", "앨범 아티스트", "발매 연도", "장르", "트랙 번호", "디스크 번호", "작곡가" }
        .Select(label => new TextBox { Header = label, MaxLength = 256 }).ToArray();
    private readonly Image original = new() { Height = 155 };
    private readonly Image preview = new() { Height = 155 };
    private readonly ComboBox mode = new() { Name = "CropMode", ItemsSource = new[] { "원본 유지", "자동 여백 제거", "중앙 정사각형", "수동 크롭" }, SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
    private readonly Slider zoom = new() { Name = "Zoom", Header = "확대", Minimum = 1, Maximum = 6, Value = 1, StepFrequency = .05 };
    private readonly Slider x = Position("가로 위치");
    private readonly Slider y = Position("세로 위치");
    private readonly TextBlock status = new() { TextWrapping = TextWrapping.Wrap, FontSize = 12 };
    private readonly TextBlock size = new() { FontSize = 12 };
    private readonly ComboBox results = new() { HorizontalAlignment = HorizontalAlignment.Stretch, Visibility = Visibility.Collapsed };
    private byte[]? source;
    private int revision;
    private bool busy;
    private bool rendering;
    public bool Changed { get; private set; }
    public byte[]? Result { get; private set; }
    private static Slider Position(string label) => new() { Header = label, Minimum = 0, Maximum = 1, Value = .5, StepFrequency = .005 };
    private static StackPanel Column(params UIElement[] elements)
    {
        var panel = new StackPanel { Spacing = 8 };
        foreach (var element in elements) panel.Children.Add(element);
        return panel;
    }
    private static Grid Pair(FrameworkElement left, FrameworkElement right)
    {
        var grid = new Grid { ColumnSpacing = 12 };
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        Grid.SetColumn(right,1);
        grid.Children.Add(left);
        grid.Children.Add(right);
        return grid;
    }
    private Button ActionButton(string text, Func<Task> action)
    {
        var button = new Button { Content = text, HorizontalAlignment = HorizontalAlignment.Stretch };
        button.Click += async (_,_) => await Execute(action);
        return button;
    }
    private async Task Execute(Func<Task> action)
    {
        if (busy) return;
        busy = true;
        IsPrimaryButtonEnabled = false;
        results.IsEnabled = false;
        status.Text = "불러오는 중…";
        try { await action(); }
        catch (Exception ex) { status.Text = ex.Message; }
        finally { results.IsEnabled = true; busy = false; IsPrimaryButtonEnabled = !rendering && (!Changed || source == null || Result != null); }
    }
    private void Fill(Song t)
    {
        string[] values = [t.Title,t.Artist,t.Album,t.AlbumArtist,t.Year.ToString(),t.Genre,t.Track.ToString(),t.Disc.ToString(),t.Composer];
        for (int i=0;i<fields.Length;i++) fields[i].Text = values[i] == "0" && i is 4 or 6 or 7 ? "" : values[i];
    }
    private uint Number(int index) => fields[index].Text.Trim() == "" ? 0 : uint.Parse(fields[index].Text.Trim());
    public Song Tags => new(fields[0].Text,fields[1].Text,fields[2].Text,fields[3].Text,Number(4),fields[5].Text,Number(6),Number(7),fields[8].Text);

    public MusicEditor(MainWindow parent, Song tags, byte[]? cover, string? id)
    {
        owner = parent;
        XamlRoot = parent.Content.XamlRoot;
        RequestedTheme = ((FrameworkElement)parent.Content).ActualTheme;
        Title = "음악 편집";
        PrimaryButtonText = "저장";
        CloseButtonText = "취소";
        Fill(tags);
        var metadata = Column(Pair(fields[0],fields[1]),ActionButton("MusicBrainz 검색", Search),results,
            Pair(fields[2],fields[3]),Pair(fields[4],fields[5]),Pair(fields[6],fields[7]),fields[8]);
        results.SelectionChanged += async (_,_) =>
        {
            if (results.SelectedItem is not Edition edition) return;
            await Execute(async () =>
            {
                var selected = await Music.Details(edition,lifetime.Token);
                Fill(selected with { Genre = selected.Genre == "" ? fields[5].Text : selected.Genre,
                    Composer = selected.Composer == "" ? fields[8].Text : selected.Composer });
                try { await SetSource(await Music.Archive(edition.Id,lifetime.Token),0); }
                catch (HttpRequestException) { status.Text = "앨범 커버를 찾지 못했습니다. 기존 커버를 확인하세요."; }
            });
        };
        var youtube = ActionButton("YouTube 썸네일", async () => await SetSource(await Music.Youtube(id!,lifetime.Token),1));
        youtube.IsEnabled = id != null;
        var controls = Pair(zoom,Pair(x,y));
        controls.Visibility = Visibility.Collapsed;
        var art = Column(Pair(Column(new TextBlock { Text="원본" },original),Column(new TextBlock { Text="저장할 커버" },preview)),
            size, Pair(ActionButton("이미지 열기",PickImage),youtube), Pair(mode,ActionButton("커버 제거",() => SetSource(null,0))),controls);
        art.Visibility = Visibility.Collapsed;
        var tabs = new ComboBox { Name = "EditorTab", ItemsSource = new[] { "음악 정보", "앨범 커버" }, SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
        tabs.SelectionChanged += (_,_) =>
        {
            metadata.Visibility = tabs.SelectedIndex == 0 ? Visibility.Visible : Visibility.Collapsed;
            art.Visibility = tabs.SelectedIndex == 1 ? Visibility.Visible : Visibility.Collapsed;
        };
        Content = Column(tabs,status,new ScrollViewer { Content=Column(metadata,art), MaxHeight=Math.Max(160,Math.Min(435,XamlRoot.Size.Height-245)), HorizontalContentAlignment=HorizontalAlignment.Stretch });
        mode.SelectionChanged += (_,_) =>
        {
            controls.Visibility = mode.SelectedIndex == 3 ? Visibility.Visible : Visibility.Collapsed;
            if (!busy) Render();
        };
        foreach (var slider in new[] { x,y,zoom }) slider.ValueChanged += (_,_) => Render();
        Loaded += async (_,_) =>
        {
            if (cover != null) await Execute(async () => { await SetSource(cover,0); Changed = false; });
            else status.Text = "커버 없음";
        };
        PrimaryButtonClick += (sender,e) =>
        {
            try { _ = Tags; }
            catch (Exception) { e.Cancel = true; status.Text = "연도와 번호는 양의 정수로 입력하세요."; }
        };
    }
    private async Task Search()
    {
        if (fields[0].Text.Length == 0 || fields[1].Text.Length == 0) throw new IOException("곡 제목과 아티스트를 입력하세요.");
        var list = await Music.Search(fields[0].Text, fields[1].Text,0,false,lifetime.Token);
        results.ItemsSource = list;
        results.Visibility = list.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        status.Text = list.Count > 0 ? "앨범을 선택하면 정보와 커버를 불러옵니다." : "검색 결과가 없습니다.";
    }
    private async Task PickImage()
    {
        var picker = new FileOpenPicker();
        foreach (var ext in new[] { ".jpg",".jpeg",".png" }) picker.FileTypeFilter.Add(ext);
        WinRT.Interop.InitializeWithWindow.Initialize(picker,WinRT.Interop.WindowNative.GetWindowHandle(owner));
        var file = await picker.PickSingleFileAsync();
        if (file == null) { status.Text = ""; return; }
        if (new FileInfo(file.Path).Length > 8388608) throw new IOException("최대 8 MB까지 가능합니다.");
        await SetSource(await File.ReadAllBytesAsync(file.Path,lifetime.Token),0);
    }
    private static async Task<BitmapImage> Decode(byte[] bytes)
    {
        using var stream = new InMemoryRandomAccessStream();
        await stream.AsStreamForWrite().WriteAsync(bytes);
        stream.Seek(0);
        var image = new BitmapImage { DecodePixelWidth = 480 };
        await image.SetSourceAsync(stream);
        return image;
    }
    private string dimensions = "";
    private async Task SetSource(byte[]? bytes, int index)
    {
        if (bytes != null)
        {
            var dimensionsInPixels = await Cover.Dimensions(bytes);
            dimensions = $"{dimensionsInPixels.Width} × {dimensionsInPixels.Height}";
            original.Source = await Decode(bytes);
        }
        else original.Source = null;
        mode.SelectedIndex = index;
        source = bytes;
        Render();
    }
    private async void Render()
    {
        int current = ++revision;
        Changed = true;
        Result = null;
        IsPrimaryButtonEnabled = false;
        rendering = true;
        try
        {
            if (source == null)
            {
                preview.Source = null;
                size.Text = "";
                status.Text = "커버 없음";
                return;
            }
            var bytes = source;
            int index = mode.SelectedIndex;
            double scale = zoom.Value, left = x.Value, top = y.Value;
            await Task.Delay(90,lifetime.Token);
            if (current != revision) return;
            var result = await Task.Run(() => Cover.Render(bytes,index,scale,left,top));
            var bitmap = await Decode(result.Bytes);
            if (current != revision) return;
            preview.Source = bitmap;
            Result = result.Bytes;
            size.Text = $"{dimensions}  →  {result.Width} × {result.Height} px";
            status.Text = "커버 미리보기";
        }
        catch (Exception ex) { if (current == revision) status.Text = ex.Message; }
        finally
        {
            if (current == revision)
            {
                rendering = false;
                IsPrimaryButtonEnabled = !busy && (source == null || Result != null);
            }
        }
    }
    public void Dispose()
    {
        revision++;
        lifetime.Cancel();
        lifetime.Dispose();
        original.Source = preview.Source = null;
        source = Result = null;
        Content = null;
    }
}
