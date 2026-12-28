using System.Diagnostics;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.ApplicationModel.DataTransfer;

namespace MediaDownloader;

public sealed partial class MainWindow
{
    private record BatchRow(VideoInfo Info, CheckBox Check, ComboBox Quality);
    private readonly List<BatchRow> batch = [];
    private readonly HistoryStore history = new(StateStore.DirectoryPath);
    private List<SavedDownload> records = [];

    private void ModeChanged(object sender, RoutedEventArgs e)
    {
        if (initializing) return;
        UrlBox.Text = "";
        UrlBox.AcceptsReturn = Multiple.IsOn;
        UrlBox.MinHeight = Multiple.IsOn ? 72 : 32;
        UrlBox.PlaceholderText = Multiple.IsOn ? "한 줄에 링크 하나씩 입력하세요" : "YouTube 링크를 입력하세요";
        SelectAllButton.Visibility = Multiple.IsOn ? Visibility.Visible : Visibility.Collapsed;
        UpdateQualities();
    }
    private void ClearBatch()
    {
        batch.Clear();
        BatchRows.Children.Clear();
        BatchScroll.Visibility = Visibility.Collapsed;
    }
    private void SelectAllRows(object sender, RoutedEventArgs e)
    {
        foreach (var row in batch) row.Check.IsChecked = true;
    }
    private int[] Choices(VideoInfo info) => preferences.Format == "MP3" ? [128,192,256,320] : [0, ..info.Heights];
    private static string Description(VideoInfo info, int height)
    {
        try
        {
            var t = MediaService.SelectTracks(info, height)[0];
            return $"{t.Height}p · {t.Fps:0.##} fps · {t.Range} · {t.Video.Split('.')[0]}";
        }
        catch (IOException ex) { return ex.Message; }
    }
    private void ShowTrack()
    {
        if (video == null || QualityBox.SelectedItem is not ComboBoxItem { Tag: int height }) return;
        AudioDetails.Text = preferences.Format == "MP3" ? "원본 오디오 · " + video.AudioQuality : Description(video, height);
    }
    private void FillChoices(BatchRow row)
    {
        var values = Choices(row.Info);
        bool audio = preferences.Format == "MP3";
        row.Quality.ItemsSource = values.Select(q => audio ? $"{q} kbps" : (q == 0 ? "최고 · " : "") + Description(row.Info, q)).ToArray();
        int common = QualityBox.SelectedItem is ComboBoxItem { Tag: int q } ? q : 0;
        row.Quality.SelectedIndex = Math.Max(0, Array.IndexOf(values, common));
    }
    private async Task AnalyzeBatch(CancellationToken token)
    {
        var seen = new HashSet<string>();
        BatchScroll.Visibility = Visibility.Visible;
        foreach (var line in UrlBox.Text.Split(['\r','\n'], StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            token.ThrowIfCancellationRequested();
            var status = new TextBlock { Text = "분석 중 · " + line, TextTrimming = TextTrimming.CharacterEllipsis };
            BatchRows.Children.Add(status);
            try
            {
                var id = MediaService.CanonicalId(line);
                if (!seen.Add(id)) { status.Text = "중복 · " + id; continue; }
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                timeout.CancelAfter(TimeSpan.FromSeconds(45));
                var info = await media.InspectAsync(line, timeout.Token);
                token.ThrowIfCancellationRequested();
                var check = new CheckBox { IsChecked = true, Content = new TextBlock { Text = info.Title, TextTrimming = TextTrimming.CharacterEllipsis } };
                var choice = new ComboBox { HorizontalAlignment = HorizontalAlignment.Stretch };
                Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(choice, info.Title + " 품질");
                var grid = new Grid { ColumnSpacing = 6 };
                grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3, GridUnitType.Star) });
                grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
                Grid.SetColumn(choice, 1);
                grid.Children.Add(check);
                grid.Children.Add(choice);
                BatchRows.Children.Remove(status);
                BatchRows.Children.Add(grid);
                var row = new BatchRow(info, check, choice);
                batch.Add(row);
                FillChoices(row);
            }
            catch (Exception ex)
            {
                status.Text = token.IsCancellationRequested ? "분석 취소" : $"실패 · {line} · {ex.Message}";
                if (token.IsCancellationRequested) break;
            }
        }
        UpdateQualities();
        AddButton.IsEnabled = DownloadButton.IsEnabled = batch.Count > 0;
    }
    private void CompatibilityChanged(object sender, RoutedEventArgs e)
    {
        QualityHelp.Text = Compatible.IsChecked == true ? "호환성 변환에는 시간이 걸릴 수 있습니다." : "원본 영상 스트림을 복사합니다.";
    }
    private void ParallelChanged(object sender, SelectionChangedEventArgs e)
    {
        if (initializing || ParallelBox.SelectedIndex < 0) return;
        preferences.Parallelism = ParallelBox.SelectedIndex + 1;
        Save();
        Pump();
    }
    private void ReadHistory()
    {
        try { records = history.Load(); FilterHistory(); }
        catch (Exception ex) { StatusBar.Text = "기록 읽기 실패 · " + ex.Message; }
    }
    private void EditHistory(Action<List<SavedDownload>> change)
    {
        try { records = history.Change(change); FilterHistory(); }
        catch (Exception ex) { StatusBar.Text = "기록 저장 실패 · " + ex.Message; }
    }
    private void SearchChanged(object sender, TextChangedEventArgs e) => FilterHistory();
    private void FilterHistory()
    {
        if (HistoryList == null || HistoryPage.Visibility != Visibility.Visible) return;
        HistoryList.ItemsSource = records.Where(r => $"{r.Title} {r.Url} {r.FilePath}".Contains(Search.Text.Trim(), StringComparison.OrdinalIgnoreCase)).ToArray();
    }
    private async void ClearHistory(object sender, RoutedEventArgs e)
    {
        var dialog = new ContentDialog { XamlRoot = Root.XamlRoot, Title = "모든 기록을 지울까요?", Content = "저장된 파일은 유지됩니다.", PrimaryButtonText = "기록 삭제", CloseButtonText = "취소" };
        if (await dialog.ShowAsync() == ContentDialogResult.Primary) EditHistory(rows => rows.Clear());
    }
    private void DeleteRecord(object sender, RoutedEventArgs e) => EditHistory(rows => rows.Remove((SavedDownload)((Button)sender).Tag));
    private void CopyUrl(object sender, RoutedEventArgs e)
    {
        var data = new DataPackage();
        data.SetText(((SavedDownload)((Button)sender).Tag).Url);
        Clipboard.SetContent(data);
    }
    private void OpenDirectory(object sender, RoutedEventArgs e) => OpenRecord(sender, true);
    private void OpenSaved(object sender, RoutedEventArgs e) => OpenRecord(sender, false);
    private void OpenRecord(object sender, bool folder)
    {
        var path = ((SavedDownload)((Button)sender).Tag).FilePath;
        try
        {
            if (!Path.IsPathFullyQualified(path) || Path.GetExtension(path) is not (".mp3" or ".mp4")) throw new IOException("잘못된 파일 경로");
            if (folder) path = Path.GetDirectoryName(path)!;
            if (folder ? !Directory.Exists(path) : !File.Exists(path)) throw new IOException("파일 또는 폴더를 찾을 수 없습니다.");
            Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
        }
        catch (Exception ex) { StatusBar.Text = ex.Message; FilterHistory(); }
    }
}
