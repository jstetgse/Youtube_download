using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.Storage.Pickers;
using System.Diagnostics;
using System.Security.Principal;

namespace MediaDownloader.Setup;

public sealed partial class WizardWindow : Window
{
    internal event Action<string,bool,bool,bool,bool>? Start;
    internal event Action? Cancel;
    Installation? current;
    bool busy,done,remove,repair,options,launch;
    string path="";
    const long Required=600L*1024*1024;
    static Visibility Show(bool value)=>value?Visibility.Visible:Visibility.Collapsed;
    public WizardWindow()
    {
        InitializeComponent();
        SystemBackdrop=new MicaBackdrop();
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory,"icon.ico"));
        WindowDpi.SetInitialSize(this,620,518);
        Root.ActualThemeChanged+=(_,_)=>ApplyColors();
        Theme.SelectedIndex=0;
        AppWindow.Closing+=(_,e)=>{if(busy){e.Cancel=true; Abort(this,new RoutedEventArgs());}};
        Closed+=(_,_)=>Application.Current.Exit();
    }
    int step;
    bool hasLegacy;
    void ShowStep(int index)
    {
        step=index;
        var labels=new[] { StepStart, StepOptions, StepInstall, StepDone };
        for(int i=0;i<labels.Length;i++)
        {
            var label=labels[i];
            label.FontWeight=i==index?Microsoft.UI.Text.FontWeights.SemiBold:Microsoft.UI.Text.FontWeights.Normal;
            if(i==index) label.Foreground=Next.Background;
            else label.ClearValue(TextBlock.ForegroundProperty);
            label.Opacity=i==index?1:0.72;
        }
    }
    void ThemeChanged(object sender,SelectionChangedEventArgs e)
    {
        Root.RequestedTheme=Theme.SelectedIndex switch {1=>ElementTheme.Light,2=>ElementTheme.Dark,_=>ElementTheme.Default};
        ApplyColors();
    }
    void ApplyColors()
    {
        bool dark=Root.ActualTheme==ElementTheme.Dark;
        AppWindow.TitleBar.ButtonForegroundColor=dark?Microsoft.UI.Colors.White:Microsoft.UI.Colors.Black;
        AppWindow.TitleBar.BackgroundColor=dark?Windows.UI.Color.FromArgb(255,31,33,38):Windows.UI.Color.FromArgb(255,244,246,250);
        AppWindow.TitleBar.ForegroundColor=AppWindow.TitleBar.ButtonForegroundColor;
        AppWindow.TitleBar.ButtonBackgroundColor=AppWindow.TitleBar.BackgroundColor;
        ShowStep(step);
    }
    void Welcome()
    {
        ShowStep(0);
        Heading.Text=current==null?"설치 시작":repair?"설치된 앱 관리":"새 버전으로 업데이트";
        Description.Text=current==null?"동영상과 음악을 PC에서 관리하세요. 필요한 도구가 모두 포함되어 있습니다.":current.FolderPath;
        Features.Visibility=Visibility.Visible;
        Status.Text=hasLegacy?"기존 Electron 앱은 그대로 유지됩니다.":"";
        Status.Visibility=Show(hasLegacy);
    }
    void SpaceChanged(object sender,TextChangedEventArgs e)
    {
        try { Space.Text=$"필요 공간 {Required/1048576} MiB  ·  사용 가능 {Free(Target.Text)/1073741824d:N1} GiB"; }
        catch { Space.Text="설치할 로컬 드라이브를 확인하세요."; }
    }
    static long Free(string folder)=>new DriveInfo(Path.GetPathRoot(folder)!).AvailableFreeSpace;
    async void Pick(object sender,RoutedEventArgs e)
    {
        try
        {
            var picker=new FolderPicker();
            picker.FileTypeFilter.Add("*");
            WinRT.Interop.InitializeWithWindow.Initialize(picker,WinRT.Interop.WindowNative.GetWindowHandle(this));
            if(await picker.PickSingleFolderAsync() is {} folder) Target.Text=folder.Path;
        }
        catch(Exception ex){ValidationError(ex.Message);}
    }
    internal void Ready(Installation? installed,Installation? legacy,bool uninstall,string version)
    {
        current=installed;
        repair=current!=null && current.Version==Version.Parse(version);
        hasLegacy=legacy!=null;
        Target.Text=current?.FolderPath ?? Installation.DefaultFolder();
        Target.IsReadOnly=current!=null;
        Browse.IsEnabled=current==null;
        Steps.Visibility=Show(current==null && !uninstall);
        Desktop.IsChecked=current?.DesktopShortcut??false;
        Menu.IsChecked=current?.Menu??true;
        Desktop.IsEnabled=Menu.IsEnabled=current==null;
        Launch.IsEnabled=!Elevated();
        Launch.IsChecked=Launch.IsEnabled;
        Bar.Visibility=Visibility.Collapsed;
        Next.IsEnabled=true;
        if(uninstall){Uninstall(this,new RoutedEventArgs());return;}
        Welcome();
        Remove.Visibility=Show(repair);
    }
    static bool Elevated()=>new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
    void Previous(object sender,RoutedEventArgs e)
    {
        options=false;
        Back.Visibility=Options.Visibility=Visibility.Collapsed;
        Welcome();
        Next.Content="다음";
    }
    void Uninstall(object sender,RoutedEventArgs e)
    {
        remove=true;
        Heading.Text="앱을 제거할까요?";
        Description.Text="다운로드한 동영상과 음악 파일은 그대로 유지됩니다.";
        Features.Visibility=Remove.Visibility=Back.Visibility=Options.Visibility=Visibility.Collapsed;
        Erase.Visibility=Visibility.Visible;
        Status.Visibility=Visibility.Visible;
        Status.Text="기본적으로 설정과 기록을 보존합니다.";
        Next.Content="제거";
    }
    void Continue(object sender,RoutedEventArgs e)
    {
        if(done)
        {
            if(launch) try { Run(Path.Combine(path,Installation.AppExe)); } catch(Exception ex){launch=false;ValidationError(ex.Message);return;}
            Close(); return;
        }
        if(!remove && !options)
        {
            options=true;
            ShowStep(1);
            Status.Visibility=Visibility.Collapsed;
            Features.Visibility=Remove.Visibility=Visibility.Collapsed;
            Options.Visibility=Visibility.Visible;
            Back.Visibility=Show(current==null);
            Heading.Text=repair?"설치 파일 복구":"설치 옵션";
            Description.Text=current==null?"현재 Windows 계정에만 설치합니다.":"현재 설치 위치와 바로가기를 유지합니다.";
            Next.Content=repair?"복구":current!=null?"업데이트":"설치";
            return;
        }
        try
        {
            if(!remove && Free(Target.Text)<Required)throw new IOException("설치 공간이 부족합니다.");
            Start?.Invoke(Target.Text,Desktop.IsChecked==true,Menu.IsChecked==true,remove,repair);
        }
        catch(Exception ex){ValidationError(ex.Message);}
    }
    void Abort(object sender,RoutedEventArgs e)
    {
        if(!busy){Close();return;}
        Stop.IsEnabled=false;
        Cancel?.Invoke();
        Status.Text="취소 요청을 처리하고 있습니다.";
    }
    internal void ValidationError(string message){Status.Visibility=Visibility.Visible;Status.Text=message;}
    internal void Working(string message,int? percent=null)
    {
        if(!busy) ShowStep(2);
        busy=true;
        Heading.Text=remove?"앱 제거 중":repair?"앱 복구 중":current!=null?"업데이트 중":"앱 설치 중";
        Description.Text=message;
        Next.Visibility=Back.Visibility=Features.Visibility=Options.Visibility=Erase.Visibility=Remove.Visibility=Visibility.Collapsed;
        Bar.Visibility=Status.Visibility=Visibility.Visible;
        Bar.IsIndeterminate=!percent.HasValue;
        if(percent.HasValue)Bar.Value=percent.Value;
        Status.Text=percent.HasValue?$"{percent}%":"작업을 준비하고 있습니다.";
    }
    void End(string heading,string message)
    {
        busy=false;done=true;
        Heading.Text=heading; Description.Text=message;
        Stop.Visibility=Bar.Visibility=Status.Visibility=Features.Visibility=Options.Visibility=Erase.Visibility=Remove.Visibility=Back.Visibility=Visibility.Collapsed;
        Next.Content="마침"; Next.IsEnabled=true; Next.Visibility=Visibility.Visible;
    }
    internal void Failed(string message,string? log)
    {
        Steps.Visibility=Visibility.Collapsed;
        End("작업을 완료하지 못했습니다",message);
        if(log!=null)ValidationError("진단 로그 · "+log);
    }
    internal void Finished(string folder,bool removed,bool restart)
    {
        path=folder;
        ShowStep(3);
        End(removed?"제거 완료":repair?"복구 완료":"설치 완료",restart?"Windows를 다시 시작해 주세요.":removed?"Media Downloader WinUI를 제거했습니다.":"Media Downloader 2.0.0-rc01을 사용할 수 있습니다.");
        if(removed && Erase.IsChecked==true)
        {
            try
            {
                var profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MediaDownloader.WinUI.Experimental");
                if(Directory.Exists(profile) && !File.GetAttributes(profile).HasFlag(FileAttributes.ReparsePoint))
                foreach(var file in new[]{"settings.json","history.json","pending.json","pending.json.bak"})
                    File.Delete(Path.Combine(profile,file));
            }
            catch(Exception ex){ValidationError("일부 설정을 보존했습니다. "+ex.Message);}
        }
        if(!removed)
        {
            Open.Visibility=Visibility.Visible;
            launch=!restart && Launch.IsChecked==true && !Elevated();
            ValidationError(folder);
            if(launch)Next.Content="실행하고 마침";
        }
        else if(Status.Visibility==Visibility.Collapsed) Card.Visibility=Visibility.Collapsed;
    }
    void OpenFolder(object sender,RoutedEventArgs e){try{Run(path);}catch(Exception ex){ValidationError(ex.Message);}}
    static void Run(string target)=>Process.Start(new ProcessStartInfo(target){UseShellExecute=true});
}