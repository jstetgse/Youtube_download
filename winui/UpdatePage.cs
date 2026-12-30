using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Win32;
using System.Diagnostics;
using System.Security.Cryptography;

namespace MediaDownloader;

public sealed partial class MainWindow
{
    readonly ReleaseClient releases=new();
    CancellationTokenSource? checking;
    ReleaseInfo? available;
    bool BusyForUpdate=>shuttingDown || Converting || active.Count!=0 || analysisToken!=null || running || exitDialog;
    bool InstalledHere()
    {
        foreach(var root in new[]{Registry.CurrentUser,Registry.LocalMachine})
        using(var key=root.OpenSubKey(@"Software\MediaDownloader\WinUIInstaller"))
            if(key?.GetValue("InstallFolder") is string folder &&
                Path.TrimEndingDirectorySeparator(folder).Equals(Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory),StringComparison.OrdinalIgnoreCase))
                return true;
        return false;
    }
    void InitUpdates()
    {
        Channel.SelectedIndex=preferences.Preview?1:0;
        AutoCheck.IsOn=preferences.CheckUpdates;
        Closed+=(_,_)=>checking?.Cancel();
        if(AutoCheck.IsOn && Environment.GetEnvironmentVariable("MD_WINUI_TEST_PROFILE")!="1") _=FindUpdate();
    }
    void UpdateChange(object sender,RoutedEventArgs e)
    {
        if(initializing)return;
        preferences.CheckUpdates=AutoCheck.IsOn;
        preferences.Preview=Channel.SelectedIndex==1;
        available=null;
        ApplyButton.Visibility=Visibility.Collapsed;
        UpdateText.Text="업데이트를 확인하세요.";
        Save();
    }
    void UpdateChannel(object sender,SelectionChangedEventArgs e)=>UpdateChange(sender,e);
    async void OnCheck(object sender,RoutedEventArgs e)=>await FindUpdate();
    void CancelUpdate(object sender,RoutedEventArgs e)=>checking?.Cancel();
    void CheckState(CancellationTokenSource? token)
    {
        checking=token;
        Channel.IsEnabled=AutoCheck.IsEnabled=CheckButton.IsEnabled=ApplyButton.IsEnabled=token==null;
        CancelButton.Visibility=UpdateBar.Visibility=token==null?Visibility.Collapsed:Visibility.Visible;
    }
    async Task FindUpdate()
    {
        if(checking!=null)return;
        using var token=new CancellationTokenSource();
        CheckState(token);UpdateBar.IsIndeterminate=true;
        UpdateText.Text="GitHub Releases 확인 중…";
        ApplyButton.Visibility=Visibility.Collapsed;
        try
        {
            var installed=InstalledHere();
            available=await releases.Check(preferences.Preview,installed,token.Token);
            if(available==null){UpdateText.Text="선택한 채널에 새 버전이 없습니다.";return;}
            UpdateText.Text=$"{available.version} · {available.asset.bytes/1048576d:N1} MiB\n{available.notes}";
            ApplyButton.Content=installed?"다운로드 및 설치":"포터블 ZIP 받기";
            ApplyButton.Visibility=Visibility.Visible;
            StatusBar.Text="새 버전이 있습니다. 설정에서 업데이트를 확인하세요.";
        }
        catch(Exception ex){UpdateText.Text=token.IsCancellationRequested?"확인을 취소했습니다.":"확인 실패 · "+ex.Message;}
        finally{CheckState(null);}
    }
    async void ApplyUpdate(object sender,RoutedEventArgs e)
    {
        if(checking!=null || available is not {} info)return;
        if(BusyForUpdate){UpdateText.Text="작업을 마친 후 다시 시도하세요.";return;}
        using var token=new CancellationTokenSource();
        CheckState(token);
        UpdateBar.IsIndeterminate=false;UpdateBar.Value=0;
        try
        {
            bool setup=info.asset.name.EndsWith(".exe");
            var folder=Path.Combine(StateStore.DirectoryPath,"updates",info.version);
            var file=await releases.Download(info,folder,new Progress<int>(p=>{
                if(checking==token){UpdateBar.Value=p;UpdateText.Text=$"다운로드 중 · {p}%";}
            }),token.Token);
            token.Token.ThrowIfCancellationRequested();
            if(!setup)
            {
                UpdateText.Text="ZIP 검증 완료 · 새 폴더에 압축을 풀어 실행하세요.";
                Process.Start(new ProcessStartInfo(folder){UseShellExecute=true});return;
            }
            if(BusyForUpdate || !InstalledHere())throw new IOException("작업을 마친 뒤 설치된 앱에서 다시 시도하세요.");
            using var locked=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read);
            UpdateText.Text="설치 파일을 검증하고 있습니다.";
            var hash=await SHA256.HashDataAsync(locked,token.Token);
            if(Convert.ToHexStringLower(hash)!=info.asset.sha256)throw new InvalidDataException("설치 파일 변경 감지");
            token.Token.ThrowIfCancellationRequested();
            if(BusyForUpdate)throw new IOException("진행 중인 작업이 있습니다.");
            var start=new ProcessStartInfo(file){UseShellExecute=false};
            start.ArgumentList.Add("-passive");
            start.ArgumentList.Add("MDUpdateParent="+Environment.ProcessId);
            using var child=Process.Start(start)??throw new IOException("설치기 실행 실패");
            shuttingDown=true;
            Close();
        }
        catch(Exception ex){UpdateText.Text=token.IsCancellationRequested?"다운로드 취소됨":"업데이트 중단 · "+ex.Message;}
        finally{CheckState(null);}
    }
}