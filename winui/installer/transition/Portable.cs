using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using MediaDownloader;
using MediaDownloader.Setup;

internal class Portable
{
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern int MessageBox(IntPtr owner,string text,string title,uint style);
    [STAThread]
    static int Main()
    {
        try
        {
            using var mutex=new Mutex(true,@"Local\MediaDownloader.Transfer.2",out var first);
            if(!first)return 1;
            using var zip=new ZipArchive(typeof(Portable).Assembly.GetManifestResourceStream("Payload.zip")!);
            var parent=Path.GetDirectoryName(Environment.ProcessPath!)!;
            var dir=Path.Combine(parent,"Media Downloader 2.0.0 (Portable)");
            if(!Directory.Exists(dir)){
                var tmp=Directory.CreateDirectory(Path.Combine(parent,".md-"+Guid.NewGuid().ToString("N"))).FullName;
                zip.ExtractToDirectory(tmp);
                Directory.Move(tmp,dir);
            }
            var info=new DirectoryInfo(dir);
            if(info.Attributes.HasFlag(FileAttributes.ReparsePoint))throw new IOException();
            var options=new EnumerationOptions{RecurseSubdirectories=true,AttributesToSkip=0,IgnoreInaccessible=false};
            int count=0;
            foreach(var item in info.EnumerateFileSystemInfos("*",options)){
                if(item.Attributes.HasFlag(FileAttributes.ReparsePoint))throw new IOException();
                if(item is FileInfo)count++;
            }
            int files=0;
            foreach(var entry in zip.Entries.Where(x=>x.Name.Length>0)){
                using var input=entry.Open();
                if(Convert.ToHexString(SHA256.HashData(input))!=Transfer.Digest(Path.Combine(dir,entry.FullName)))throw new IOException();
                files++;
            }
            if(count!=files)throw new IOException();
            var marker=Path.Combine(StateStore.DirectoryPath,"portable-2.imported");
            if(!File.Exists(marker) && File.Exists(Path.Combine(Transfer.Source,"settings.json")) &&
                MessageBox(0,"이 PC의 Electron 설정과 기록 및 지원되는 대기 작업을 가져올까요? 기존 파일은 그대로 유지됩니다.","Media Downloader",0x24)==6){
                if(Transfer.Import(Transfer.Source,StateStore.DirectoryPath)>0)
                    MessageBox(0,"일부 대기 작업은 기존 앱에서만 사용할 수 있습니다.","Media Downloader",0x30);
                File.WriteAllText(marker,"2.0.0");
            }
            return Transfer.Open(Path.Combine(dir,"MediaDownloader.WinUI.exe"))?0:1;
        }
        catch{
            MessageBox(0,"빈 폴더에 전환용 EXE를 저장하고 기존 앱을 닫은 뒤 다시 실행하세요. 기존 데이터는 삭제하지 않습니다.","Media Downloader",0x30);
            return 1;
        }
    }
}
