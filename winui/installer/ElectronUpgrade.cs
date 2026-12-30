#if ELECTRON_BRIDGE
using Microsoft.Win32;
using System.Diagnostics;
using System.Security.Principal;
using System.Runtime.InteropServices;
using System.IO;

namespace MediaDownloader.Setup;

internal sealed class ElectronUpgrade(Installation old)
{
    const string Bundle="{A09F4293-1A2C-40A2-A47D-895612B03FC3}";
    const string Engine="FEE6DF74CB54D1DFA40782771194BF0CF752EC56F9717DA9005609CFB5FFD9BF";
    const string AppHash="9ADA80D419B6083762A60C789E40202AE9031B306DA178D3324A2B8E64C17A2E";
    const string AsarHash="A8C1A4415E14A905473E9D64A8362F47424F299F6A1B658F414B584E850C2E40";
    string AppPath=>Path.Combine(old.FolderPath,"Media Downloader.exe");
    string Cache=>Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Package Cache",Bundle,"Media-Downloader-WPF-Setup.exe");
    internal bool Desktop=>old.DesktopShortcut;
    bool verified;
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern int MessageBox(IntPtr owner,string text,string title,uint style);
    static void Notice(string message)=>MessageBox(0,message,"Media Downloader",0x30);

    void CheckOriginal()
    {
        if(old.Machine||old.Version!=new Version(1,2,1)||
           new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator)||
           Installation.Find(true)!=old||Transfer.Digest(AppPath)!=AppHash||
           Transfer.Digest(Path.Combine(old.FolderPath,"resources","app.asar"))!=AsarHash)
            throw new InvalidOperationException("기존 설치 확인 실패");
    }
    internal async Task Prepare(int pid,string source)
    {
        // Only an update staged by the installed Electron application qualifies.
        var staging=Path.Combine(Transfer.Source,"app-updates");
        var parent=Path.GetDirectoryName(source);
        if(parent==null||!string.Equals(Path.GetDirectoryName(parent),staging,StringComparison.OrdinalIgnoreCase)
            ||!System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(parent),@"^\.app-[a-zA-Z0-9]{6}$")
            ||Path.GetFileName(source)!="Media-Downloader-WPF-Setup.exe")throw new InvalidOperationException();
        await Task.Run(CheckOriginal);
        Process? process=null;
        try{process=Process.GetProcessById(pid);}catch(ArgumentException){}
        if(process!=null)using(process)
        {
            try{
                if(!string.Equals(process.MainModule?.FileName,AppPath,StringComparison.OrdinalIgnoreCase))throw new IOException();
                using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(20));
                await process.WaitForExitAsync(deadline.Token);
            }catch(InvalidOperationException)when(process.HasExited){}
        }
        if(Running())throw new IOException();
        verified=true;
    }
    static bool Running()
    {
        var list=Process.GetProcessesByName("Media Downloader");
        foreach(var p in list)p.Dispose();
        return list.Length!=0;
    }
    internal void Finish(int result,string folder)
    {
        if(!verified||result!=0)
        {
            if(verified && result!=3010)try{
                CheckOriginal();
                if(!Running())Transfer.Open(AppPath);
            }catch{}
            if(result!=1602)Notice("전환이 끝나지 않아 기존 앱을 유지했습니다. 현재 사용자용 1.2.1 설치와 저장 공간을 확인하세요.");
            return;
        }
        try
        {
            var installed=Installation.Find(false);
            if(installed==null||installed.Machine||installed.Version!=new Version(2,0,30003)||
                !Path.TrimEndingDirectorySeparator(installed.FolderPath).Equals(folder,StringComparison.OrdinalIgnoreCase)
                ||Running())throw new IOException();
            var exe=Path.Combine(folder,Installation.AppExe);
            if(Transfer.Digest(exe)!=PayloadHashes.Exe || Transfer.Digest(Path.ChangeExtension(exe,"dll"))!=PayloadHashes.Dll)throw new IOException();
            var skipped=Transfer.Import(Transfer.Source,StateStore.DirectoryPath);
            if(!Transfer.Open(exe))throw new IOException();
            if(skipped!=0){
                Notice("새 앱을 실행했습니다. 별도 음악 편집이나 복구가 필요한 작업이 있어 기존 앱과 원본 대기열도 유지했습니다.");
                return;
            }
            CheckOriginal();
            if(Running())throw new IOException();
            using var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\"+Bundle);
            if(!string.Equals(key?.GetValue("BundleCachePath") as string,Cache,StringComparison.OrdinalIgnoreCase))throw new IOException();
            using var held=File.Open(Cache,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete);
            if(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(held))!=Engine)throw new IOException();
            using var uninstall=Process.Start(new ProcessStartInfo(Cache,"-uninstall -quiet -norestart"){
                UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(Cache)!});
            if(uninstall==null||!uninstall.WaitForExit(120000)||uninstall.ExitCode!=0||Installation.Find(true)!=null)
                throw new IOException();
        }
        catch
        {
            Notice("전환 결과를 확인해야 합니다. 기존 설정과 내려받은 파일은 보존됩니다. 새 앱과 기존 앱의 설치 상태를 확인하세요.");
        }
    }
}
#endif
