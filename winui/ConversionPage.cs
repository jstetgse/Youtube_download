using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Diagnostics;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;
using Windows.Storage.Pickers;

namespace MediaDownloader;

public sealed class ConversionRow(string path) : INotifyPropertyChanged
{
    public string Path => path;
    public string Title => System.IO.Path.GetFileName(path);
    public LocalMedia? Input;
    public string Detail => Input?.Description ?? Path;
    public string? Output;
    public bool Done => Output != null;
    public bool Failed, Running;
    public string Action => Running ? "취소" : Failed ? "재시도" : "제거";
    public string Status { get; private set; } = "파일 확인 중";
    public double Percent { get; private set; }
    public bool Busy { get; private set; } = true;
    public event PropertyChangedEventHandler? PropertyChanged;
    public void Update(string status, double? percent = 0)
    {
        Status = status; Percent = percent ?? 0; Busy = percent == null;
        PropertyChanged?.Invoke(this,new(""));
    }
}

public sealed partial class MainWindow
{
    readonly CancellationTokenSource conversionLifetime = new();
    readonly ObservableCollection<ConversionRow> conversions = [];
    readonly List<string> encoders = ["libx264"];
    CancellationTokenSource? conversionBatch, currentConversion;
    Conversion? converter;
    bool scanningGpu;
    int probing;
    bool Converting => conversionBatch != null || probing > 0 || scanningGpu;
    bool Transcoding => TargetBox.SelectedIndex == 0 && EncodingBox.SelectedIndex == 1;

    void ShowConverter(bool show)
    {
        if (show && converter == null)
        {
            ConvertPage.SizeChanged += (_, e) => ConvertScroll.MaxHeight = Math.Clamp(e.NewSize.Height - 230, 145, 470);
            ConvertPage.AddHandler(UIElement.DragOverEvent, new DragEventHandler(ConvertOver), true);
            ConvertPage.AddHandler(UIElement.DropEvent, new DragEventHandler(ConvertDrop), true);
            ConvertList.ItemsSource = conversions;
            Destination.Text = preferences.Folder;
            BitrateBox.ItemsSource = new[]{"128 kbps","192 kbps","256 kbps","320 kbps"};
            HeightBox.ItemsSource = new[]{"원본","2160p","1440p","1080p","720p","480p","360p"};
            FrameBox.ItemsSource = new[]{"원본","24 fps","25 fps","30 fps","50 fps","60 fps"};
            CrfBox.ItemsSource = new[]{"높음 · 18","표준 · 23","작게 · 28"};
            EncoderBox.Items.Add("CPU · x264");
            TargetBox.SelectedIndex = EncodingBox.SelectedIndex = EncoderBox.SelectedIndex = HeightBox.SelectedIndex = FrameBox.SelectedIndex = 0;
            BitrateBox.SelectedIndex = CrfBox.SelectedIndex = 1;
            converter = new(media);
            RefreshConversion();
        }
        if (converter != null) ConvertPage.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
    }

    void RefreshConversion()
    {
        bool audio = TargetBox.SelectedIndex == 1;
        EncodingBox.Visibility = audio ? Visibility.Collapsed : Visibility.Visible;
        BitrateBox.Visibility = audio ? Visibility.Visible : Visibility.Collapsed;
        ConversionSettings.Visibility = Transcoding ? Visibility.Visible : Visibility.Collapsed;
        FallbackBox.IsEnabled = EncoderBox.SelectedIndex > 0;
        DropHint.Visibility = conversions.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        ConvertScroll.IsEnabled = conversionBatch == null;
        int ready = conversions.Count(Ready);
        StartConversions.IsEnabled = conversionBatch == null && ready > 0 && probing == 0;
        StopConversions.IsEnabled = conversionBatch != null;
        ConvertSummary.Text = $"전체 {conversions.Count}   대기 {ready}   완료 {conversions.Count(x=>x.Done)}   실패·취소 {conversions.Count(x=>x.Failed)}";
    }
    static bool Ready(ConversionRow r) => r.Input != null && !r.Done && !r.Running && !r.Failed;
    async void ConvertChanged(object sender,SelectionChangedEventArgs e)
    {
        if (converter == null) return;
        RefreshConversion();
        if (!Transcoding || scanningGpu || !string.IsNullOrEmpty(GpuStatus.Text)) return;
        scanningGpu = true;
        GpuStatus.Text = "하드웨어 인코딩 검사 중…";
        List<string> results = [];
        try
        {
            foreach (var (key,name) in Conversion.Hardware)
            {
                try
                {
                    await converter.CheckEncoder(key,conversionLifetime.Token);
                    encoders.Add(key); EncoderBox.Items.Add(name);
                    results.Add(name+" 사용 가능");
                }
                catch (Exception ex)
                {
                    if (conversionLifetime.IsCancellationRequested) return;
                    results.Add(name+" 사용 불가");
                    ToolTipService.SetToolTip(EncoderBox,ex.Message);
                }
            }
            GpuStatus.Text = string.Join(" · ",results);
        }
        finally { scanningGpu = false; }
    }
    void RevealOptions(Expander sender,ExpanderExpandingEventArgs e) =>
        DispatcherQueue.TryEnqueue(Microsoft.UI.Dispatching.DispatcherQueuePriority.Low,()=>GpuStatus.StartBringIntoView(new BringIntoViewOptions { VerticalAlignmentRatio = 0.72 }));

    async void PickInputs(object sender,RoutedEventArgs e)
    {
        try
        {
            var picker = new FileOpenPicker();
            WinRT.Interop.InitializeWithWindow.Initialize(picker,WinRT.Interop.WindowNative.GetWindowHandle(this));
            foreach (var ext in Conversion.Extensions) picker.FileTypeFilter.Add(ext);
            await AddInputs(await picker.PickMultipleFilesAsync());
        }
        catch(Exception ex) { Error(ex.Message); }
    }
    void ConvertOver(object sender,DragEventArgs e)
    {
        if (e.DataView.Contains(StandardDataFormats.StorageItems))
        {
            e.AcceptedOperation = DataPackageOperation.Copy;
            e.Handled = true;
        }
    }
    async void ConvertDrop(object sender,DragEventArgs e)
    {
        if (!e.DataView.Contains(StandardDataFormats.StorageItems)) return;
        e.Handled = true;
        e.AcceptedOperation = DataPackageOperation.Copy;
        var deferral = e.GetDeferral();
        IReadOnlyList<IStorageItem> items;
        try { items = await e.DataView.GetStorageItemsAsync(); }
        catch(Exception ex) { Error(ex.Message); return; }
        finally { deferral.Complete(); }
        await AddInputs(items.OfType<StorageFile>());
    }
    async Task AddInputs(IEnumerable<StorageFile> files)
    {
        probing++;
        try
        {
            foreach(var file in files)
            {
                if (conversionLifetime.IsCancellationRequested) break;
                var row = new ConversionRow(file.Path);
                conversions.Add(row); RefreshConversion();
                try { row.Input = await converter!.Probe(file.Path,conversionLifetime.Token); row.Update("대기 중"); }
                catch(Exception ex) { row.Update(ex.Message); }
            }
        }
        finally { probing--; RefreshConversion(); }
    }
    async void PickDestination(object sender,RoutedEventArgs e)
    {
        try
        {
            var picker = new FolderPicker(); picker.FileTypeFilter.Add("*");
            WinRT.Interop.InitializeWithWindow.Initialize(picker,WinRT.Interop.WindowNative.GetWindowHandle(this));
            if (await picker.PickSingleFolderAsync() is {} folder) Destination.Text = folder.Path;
        }
        catch(Exception ex) { Error(ex.Message); }
    }
    ConvertOptions Options()
    {
        bool mp3 = TargetBox.SelectedIndex == 1;
        return new(Destination.Text,mp3,
            mp3 ? new[]{128,192,256,320}[BitrateBox.SelectedIndex] : Transcoding ? new[]{0,2160,1440,1080,720,480,360}[HeightBox.SelectedIndex] : 0,
            Transcoding ? new[]{0,24,25,30,50,60}[FrameBox.SelectedIndex] : 0,
            Transcoding ? encoders[EncoderBox.SelectedIndex] : "copy",
            new[]{18,23,28}[CrfBox.SelectedIndex],FallbackBox.IsChecked == true);
    }
    async void BeginConversions(object sender,RoutedEventArgs e)
    {
        if (conversionBatch != null || shuttingDown) return;
        var options = Options();
        using var group = CancellationTokenSource.CreateLinkedTokenSource(conversionLifetime.Token);
        conversionBatch = group;
        try
        {
            foreach(var row in conversions.Where(Ready).ToArray())
            {
                if (group.IsCancellationRequested) break;
                if (!conversions.Contains(row)) continue;
                using var job = CancellationTokenSource.CreateLinkedTokenSource(group.Token);
                currentConversion = job;
                row.Running = true; row.Update("준비 중",null); RefreshConversion();
                string warning = "";
                var progress = new Progress<MediaProgress>(p=>{
                    if (job != currentConversion) return;
                    if (p.Phase.StartsWith("CPU 대체")) warning = "GPU 실패 후 CPU 사용 · ";
                    row.Update($"{p.Phase}   {p.Percent:0.#}%   {p.Speed}   {p.Eta}",p.Percent);
                });
                try
                {
                    row.Output = await converter!.Run(row.Input!,options,progress,job.Token);
                }
                catch(Exception ex)
                {
                    row.Failed = true;
                    warning = job.IsCancellationRequested ? "취소됨" : "실패 · " + ex.Message;
                }
                finally
                {
                    currentConversion = null;
                    row.Running = false;
                    row.Update(row.Done ? warning+"완료 · "+row.Output : warning,row.Done ? 100 : 0);
                }
            }
        }
        finally { conversionBatch = null; RefreshConversion(); }
    }
    void CancelConversions(object sender,RoutedEventArgs e) => conversionBatch?.Cancel();
    void ConversionAction(object sender,RoutedEventArgs e)
    {
        if (sender is not Button { Tag: ConversionRow row }) return;
        if (row.Running) currentConversion?.Cancel();
        else if (row.Failed) { row.Failed = false; row.Update("대기 중 · 변환 시작을 누르세요"); }
        else conversions.Remove(row);
        RefreshConversion();
    }
    static void LaunchResult(object sender,bool folder)
    {
        if (sender is not Button { Tag: ConversionRow { Output: string path } }) return;
        Process.Start(new ProcessStartInfo(folder ? Path.GetDirectoryName(path)! : path){ UseShellExecute=true });
    }
    void OpenOutput(object sender,RoutedEventArgs e) { try { LaunchResult(sender,false); } catch(Exception ex) { Error(ex.Message); } }
    void OutputFolder(object sender,RoutedEventArgs e) { try { LaunchResult(sender,true); } catch(Exception ex) { Error(ex.Message); } }
}
