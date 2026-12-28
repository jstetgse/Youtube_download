using System.Collections.ObjectModel;
using System.Diagnostics;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.UI.Xaml.Media;
using Windows.Storage.Pickers;
using Windows.ApplicationModel.DataTransfer;

namespace MediaDownloader;

public sealed partial class MainWindow : Window
{
    private readonly MediaService media = new(Path.Combine(AppContext.BaseDirectory, "tools"));
    private readonly Preferences preferences = StateStore.Load();
    private readonly ObservableCollection<DownloadJob> jobs = [];
    private readonly ObservableCollection<DownloadJob> visibleJobs = [];
    private string queueFilter = "all";
    private bool syncingFilter;
    private VideoInfo? video;
    private DownloadJob? active;
    private CancellationTokenSource? jobToken;
    private CancellationTokenSource? analysisToken;
    private bool initializing = true;
    private bool shuttingDown;
    private bool running;
    private bool toolsReady;

    public MainWindow()
    {
        InitializeComponent();
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(TitleRegion);
        SystemBackdrop = new MicaBackdrop();
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "icon.ico"));
        WindowDpi.SetInitialSize(this, 1000, 720);
        WindowDpi.EnableDiagnostics(this, Root);
        AppWindow.Closing += (sender, e) =>
        {
            if (shuttingDown || active == null && analysisToken == null) return;
            e.Cancel = true;
            _ = ConfirmExit();
        };
        JobsList.ItemsSource = visibleJobs;
        ThemeBox.SelectedIndex = Math.Clamp(preferences.Theme, 0, 2);
        FormatBox.SelectedIndex = preferences.Format == "MP3" ? 1 : 0;
        UpdateQualities();
        ApplyTheme();
        Root.ActualThemeChanged += (_, _) => UpdateTitleBar();
        UpdateTitleBar();
        UpdateSettings();
        initializing = false;
        UpdateQueue();
        SetFilter("all");
        _ = CheckTools();
    }

    private async Task CheckTools()
    {
        try
        {
            var names = new[] { "yt-dlp", "ffmpeg", "ffprobe", "deno" };
            var results = await Task.WhenAll(names.Select(async name =>
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                var output = await media.RunAsync(name, [name is "ffmpeg" or "ffprobe" ? "-version" : "--version"], timeout.Token);
                return name + " · " + output.Split('\n')[0].Trim();
            }));
            ToolVersions.Text = string.Join("\n", results);
            toolsReady = true;
            StatusBar.Text = "모든 도구 정상";
            ToolStatusIcon.Glyph = "\uE73E";
        }
        catch (Exception ex) { ToolVersions.Text = ex.Message; StatusBar.Text = "미디어 도구 오류"; ToolStatusIcon.Glyph = "\uE783"; }
    }

    private void Navigate(NavigationView sender, NavigationViewSelectionChangedEventArgs args)
    {
        if (DownloadPage == null) return;
        string? tag = (args.SelectedItem as NavigationViewItem)?.Tag as string;
        DownloadPage.Visibility = tag == "download" ? Visibility.Visible : Visibility.Collapsed;
        SettingsPage.Visibility = tag == "settings" ? Visibility.Visible : Visibility.Collapsed;
        AboutPage.Visibility = tag == "about" ? Visibility.Visible : Visibility.Collapsed;
    }
    private void ContentSizeChanged(object sender, SizeChangedEventArgs e) => UpdateContentWidth();
    private void UpdateContentWidth()
    {
        if (DownloadPage == null || PageHost == null || CompactFilter == null || AboutContent == null || PageHost.ActualWidth <= 0) return;
        var width = Math.Max(0, PageHost.ActualWidth - 36);
        DownloadPage.Width = Math.Min(1320, width);
        SettingsContent.Width = AboutContent.Width = Math.Min(800, Math.Max(0, PageHost.ActualWidth - 40));
        ComposerScroll.MaxHeight = Math.Max(124, PageHost.ActualHeight - 200);

        var compact = width < 720;
        FormatColumn.Width = compact ? new GridLength(1, GridUnitType.Star) : new GridLength(140);
        QualityColumn.Width = compact ? new GridLength(1, GridUnitType.Star) : new GridLength(160);
        FolderColumn.Width = compact ? new GridLength(0) : new GridLength(1, GridUnitType.Star);
        Grid.SetRow(FolderGrid, compact ? 1 : 0);
        Grid.SetColumn(FolderGrid, compact ? 0 : 2);
        Grid.SetColumnSpan(FolderGrid, compact ? 2 : 1);
        FilterGrid.Visibility = width >= 550 ? Visibility.Visible : Visibility.Collapsed;
        CompactFilter.Visibility = width >= 550 ? Visibility.Collapsed : Visibility.Visible;
    }
    private async void Paste(object sender, RoutedEventArgs e)
    {
        var data = Clipboard.GetContent();
        if (data.Contains(StandardDataFormats.Text)) UrlBox.Text = await data.GetTextAsync();
    }
    private void UrlKeyDown(object sender, KeyRoutedEventArgs e) { if (e.Key == Windows.System.VirtualKey.Enter) Analyze(sender, new RoutedEventArgs()); }
    private void UrlChanged(object sender, TextChangedEventArgs e)
    {
        if (initializing) return;
        if (video != null)
        {
            try { if (MediaService.CanonicalId(UrlBox.Text) == video.Id) return; } catch (ArgumentException) { }
        }
        analysisToken?.Cancel();
        video = null;
        VideoPanel.Visibility = Visibility.Collapsed;
        AddButton.IsEnabled = DownloadButton.IsEnabled = false;
    }
    private async void Analyze(object sender, RoutedEventArgs e)
    {
        if (analysisToken != null) return;
        if (!toolsReady) { Error("미디어 도구를 확인하고 있습니다. 도구 오류가 발생했다면 프로그램 정보에서 확인하세요."); return; }
        video = null; AddButton.IsEnabled = DownloadButton.IsEnabled = false; VideoPanel.Visibility = Visibility.Collapsed;
        using var token = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        analysisToken = token; AnalysisProgress.Visibility = Visibility.Visible; AnalyzeButton.IsEnabled = false; Notice.IsOpen = false;
        try
        {
            video = await media.InspectAsync(UrlBox.Text, token.Token);
            VideoTitle.Text = video.Title;
            VideoDetails.Text = video.Channel + " · " + TimeSpan.FromSeconds(video.Duration).ToString(@"hh\:mm\:ss");
            AudioDetails.Text = "원본 오디오: " + (video.AudioQuality.Length == 0 ? "비트레이트 정보 없음" : video.AudioQuality);
            Thumbnail.Source = new BitmapImage(new Uri(video.Thumbnail));
            VideoPanel.Visibility = Visibility.Visible;
            UpdateQualities(); AddButton.IsEnabled = DownloadButton.IsEnabled = true;
        }
        catch (Exception ex) { Error(ex is OperationCanceledException ? "영상 조회 시간이 초과되었거나 취소되었습니다." : ex.Message); }
        finally { analysisToken = null; AnalysisProgress.Visibility = Visibility.Collapsed; AnalyzeButton.IsEnabled = true; }
    }
    private void Error(string message) { Notice.Severity = InfoBarSeverity.Error; Notice.Title = "오류"; Notice.Message = message; Notice.IsOpen = true; }
    private void UpdateQualities()
    {
        if (QualityBox == null || FormatBox == null) return;
        bool audio = FormatBox.SelectedIndex == 1;
        var values = audio ? new[] { 128, 192, 256, 320 } : new[] { 0 }.Concat(video?.Heights ?? []).ToArray();
        QualityBox.ItemsSource = values.Select(v => new ComboBoxItem { Content = audio ? v + " kbps" : v == 0 ? "최고 가용" : v + "p", Tag = v }).ToArray();
        var quality = audio ? preferences.AudioQuality : preferences.VideoQuality;
        QualityBox.SelectedIndex = Math.Max(0, Array.IndexOf(values, quality));
        QualityHelp.Text = audio ? "목표 인코딩 비트레이트입니다. 원본 음질이 향상되지는 않습니다." : "원본 영상 스트림을 복사하여 해상도, FPS, HDR을 유지합니다.";
    }
    private void FormatChanged(object sender, SelectionChangedEventArgs e)
    {
        if (initializing) return;
        preferences.Format = FormatBox.SelectedIndex == 1 ? "MP3" : "MP4";
        UpdateQualities(); Save();
    }
    private void QualityChanged(object sender, SelectionChangedEventArgs e)
    {
        if (initializing || QualityBox.SelectedItem is not ComboBoxItem item || item.Tag is not int quality) return;
        if (preferences.Format == "MP3") preferences.AudioQuality = quality;
        else if (video != null || quality != 0) preferences.VideoQuality = quality;
        Save();
    }
    private async void ChooseFolder(object sender, RoutedEventArgs e)
    {
        var picker = new FolderPicker(); picker.FileTypeFilter.Add("*");
        WinRT.Interop.InitializeWithWindow.Initialize(picker, WinRT.Interop.WindowNative.GetWindowHandle(this));
        var folder = await picker.PickSingleFolderAsync();
        if (folder != null) { preferences.Folder = folder.Path; Save(); }
    }
    private void ThemeChanged(object sender, SelectionChangedEventArgs e)
    {
        if (initializing) return;
        preferences.Theme = ThemeBox.SelectedIndex; ApplyTheme(); Save();
    }
    private void ApplyTheme() => Root.RequestedTheme = preferences.Theme switch { 1 => ElementTheme.Light, 2 => ElementTheme.Dark, _ => ElementTheme.Default };
    private void UpdateTitleBar()
    {
        var dark = Root.ActualTheme == ElementTheme.Dark;
        var bar = AppWindow.TitleBar;
        bar.ButtonForegroundColor = dark ? Microsoft.UI.Colors.White : Microsoft.UI.Colors.Black;
        bar.ButtonInactiveForegroundColor = dark ? Microsoft.UI.Colors.LightGray : Microsoft.UI.Colors.DimGray;
        bar.ButtonBackgroundColor = Microsoft.UI.Colors.Transparent;
        bar.ButtonInactiveBackgroundColor = Microsoft.UI.Colors.Transparent;
    }
    private void Save()
    {
        try { StateStore.Save(preferences); UpdateSettings(); }
        catch (Exception ex) { Error("설정 저장 실패: " + ex.Message); }
    }
    private void UpdateSettings()
    {
        FolderBox.Text = SettingsFolder.Text = preferences.Folder;
        DefaultText.Text = "기본 형식: " + preferences.Format + " · " + (preferences.Format == "MP3" ? preferences.AudioQuality + " kbps" : preferences.VideoQuality == 0 ? "최고 가용" : preferences.VideoQuality + "p");
    }
    private void Enqueue(object sender, RoutedEventArgs e)
    {
        if (video == null || QualityBox.SelectedItem is not ComboBoxItem item || item.Tag is not int quality) return;
        var job = new DownloadJob(video, preferences.Format, quality, preferences.Folder);
        jobs.Add(job);
        if (!MatchesFilter(job)) SetFilter("all");
        UpdateQueue();
        if (ReferenceEquals(sender, DownloadButton)) _ = ProcessQueue();
    }
    private void StartQueue(object sender, RoutedEventArgs e) => _ = ProcessQueue();
    private bool MatchesFilter(DownloadJob job) => queueFilter switch
    {
        "active" => ReferenceEquals(job, active),
        "waiting" => job != active && job.Phase == "대기 중",
        "completed" => job.IsCompleted,
        "failed" => job.Phase is "실패" or "취소됨",
        _ => true
    };
    private void RefreshVisibleJobs()
    {
        var matching = jobs.Where(MatchesFilter).ToArray();
        for (var index = visibleJobs.Count - 1; index >= 0; index--)
            if (!MatchesFilter(visibleJobs[index])) visibleJobs.RemoveAt(index);
        for (var index = 0; index < matching.Length; index++)
            if (index >= visibleJobs.Count || !ReferenceEquals(visibleJobs[index], matching[index]))
                visibleJobs.Insert(index, matching[index]);
        EmptyState.Visibility = visibleJobs.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        EmptyTitle.Text = jobs.Count == 0 ? "등록된 다운로드가 없습니다" : "해당 상태의 작업이 없습니다";
        EmptyMessage.Text = jobs.Count == 0 ? "YouTube 링크를 분석하고 다운로드를 추가하세요." : "다른 상태 필터를 선택하여 작업을 확인하세요.";
        JobsList.Visibility = visibleJobs.Count == 0 ? Visibility.Collapsed : Visibility.Visible;
    }
    private IEnumerable<Microsoft.UI.Xaml.Controls.Primitives.ToggleButton> FilterButtons =>
        [AllFilter, ActiveFilter, WaitingFilter, CompletedFilter, FailedFilter];
    private void SetFilter(string filter)
    {
        queueFilter = filter;
        syncingFilter = true;
        try
        {
            foreach (var button in FilterButtons) button.IsChecked = Equals(button.Tag, filter);
            CompactFilter.SelectedItem = CompactFilter.Items.OfType<ComboBoxItem>().First(item => Equals(item.Tag, filter));
        }
        finally { syncingFilter = false; }
        RefreshVisibleJobs();
    }
    private void FilterClicked(object sender, RoutedEventArgs e)
    {
        if (sender is Microsoft.UI.Xaml.Controls.Primitives.ToggleButton button && button.Tag is string filter) SetFilter(filter);
    }
    private void CompactFilterChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!initializing && !syncingFilter && CompactFilter.SelectedItem is ComboBoxItem item && item.Tag is string filter) SetFilter(filter);
    }
    private void UpdateQueue()
    {
        var waiting = jobs.Count(job => job != active && job.Phase == "대기 중");
        var completed = jobs.Count(job => job.IsCompleted);
        var failed = jobs.Count(job => job.Phase is "실패" or "취소됨");
        var labels = new[] { $"전체 {jobs.Count}", $"진행 중 {(active == null ? 0 : 1)}", $"대기 {waiting}", $"완료 {completed}", $"실패·취소 {failed}" };
        var index = 0;
        foreach (var button in FilterButtons) button.Content = labels[index++];
        index = 0;
        foreach (var item in CompactFilter.Items.OfType<ComboBoxItem>()) item.Content = labels[index++];
        StartQueueButton.IsEnabled = !running && waiting > 0;
        QueueStatus.Text = active != null ? "대기열 실행 중  ·  동시 작업 1개" : waiting > 0 ? $"대기 중 {waiting}개" : "대기열 준비";
        RefreshVisibleJobs();
    }
    private async Task ProcessQueue()
    {
        if (running || shuttingDown) return;
        running = true;
        try
        {
            while (!shuttingDown && jobs.FirstOrDefault(j => j.Phase == "대기 중") is { } job)
            {
                active = job; using var token = new CancellationTokenSource(); jobToken = token;
                job.Report(new MediaProgress("준비 중")); UpdateQueue();
                var progress = new Progress<MediaProgress>(value => { if (active == job && job.CanCancel) job.Report(value); });
                try { var path = await media.DownloadAsync(job.Video, job.Format, job.Quality, job.Folder, progress, token.Token); job.Finish("완료", Path.GetFileName(path), path); }
                catch (OperationCanceledException) { job.Finish(token.IsCancellationRequested ? "취소됨" : "실패", token.IsCancellationRequested ? null : "시간 제한 초과"); }
                catch (Exception ex) { job.Finish("실패", ex.Message); }
                finally { active = null; jobToken = null; UpdateQueue(); }
            }
        }
        finally { running = false; UpdateQueue(); }
    }
    private void CancelJob(object sender, RoutedEventArgs e)
    {
        if ((sender as Button)?.Tag is not DownloadJob job || !job.CanCancel) return;
        if (job == active) { job.RequestCancel(); jobToken?.Cancel(); } else job.Finish("취소됨");
        UpdateQueue();
    }
    private void RevealJob(object sender, RoutedEventArgs e)
    {
        if ((sender as Button)?.Tag is DownloadJob job && Directory.Exists(job.Folder)) Process.Start(new ProcessStartInfo(job.Folder) { UseShellExecute = true });
    }
    private async Task ConfirmExit()
    {
        if (shuttingDown) return;
        var dialog = new ContentDialog { Title = "작업을 취소하고 종료할까요?", Content = "진행 중인 작업의 임시 파일을 정리합니다.", PrimaryButtonText = "종료", CloseButtonText = "계속 작업", XamlRoot = Root.XamlRoot };
        if (await dialog.ShowAsync() != ContentDialogResult.Primary) return;
        shuttingDown = true;
        jobToken?.Cancel(); analysisToken?.Cancel();
        while (active != null || analysisToken != null) await Task.Delay(50);
        Close();
    }
}
