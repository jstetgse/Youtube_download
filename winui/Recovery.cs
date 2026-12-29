using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace MediaDownloader;

internal static class ChildLifetime
{
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]
    static extern SafeFileHandle CreateJobObjectW(IntPtr attributes,string? name);
    [DllImport("kernel32.dll")]
    static extern bool SetInformationJobObject(SafeFileHandle job,int type,byte[] data,int size);
    [DllImport("kernel32.dll")]
    static extern bool AssignProcessToJobObject(SafeFileHandle job,SafeProcessHandle process);
    static readonly SafeFileHandle Group = Create();
    static SafeFileHandle Create()
    {
        var group=CreateJobObjectW(IntPtr.Zero,null);
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION for x64, LimitFlags at offset 16.
        var info=new byte[144];
        BitConverter.GetBytes(0x2000).CopyTo(info,16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (!group.IsInvalid && !SetInformationJobObject(group,9,info,info.Length)) group.Dispose();
        return group;
    }
    public static void Attach(Process child)
    {
        if (Group.IsClosed || Group.IsInvalid || !AssignProcessToJobObject(Group,child.SafeHandle))
        {
            if (child.HasExited) return;
            child.Kill(true);
            throw new IOException("하위 프로세스 종료 보호를 설정할 수 없습니다.");
        }
    }
}

// Recover only registered, per-job artifacts. Never scan the user's media directory.
internal sealed class TemporaryLease : IDisposable
{
    static string Journal => Path.Combine(StateStore.DirectoryPath,"work");
    readonly FileStream handle;
    readonly string record;
    public TemporaryLease(string path)
    {
        Directory.CreateDirectory(Journal);
        record=Path.Combine(Journal,Guid.NewGuid().ToString("N")+".lease");
        handle=File.Open(record,FileMode.CreateNew,FileAccess.Write,FileShare.None);
        try
        {
            handle.Write(System.Text.Encoding.UTF8.GetBytes(path));
            handle.Flush(true);
        }
        catch { handle.Dispose(); throw; }
    }
    public void Dispose()
    {
        handle.Dispose();
        try { File.Delete(record); } catch (IOException) {} catch (UnauthorizedAccessException) {}
    }
    public static void Recover()
    {
        if (!Directory.Exists(Journal)) return;
        foreach(var file in Directory.GetFiles(Journal,"*.lease"))
        {
            try
            {
                string path;
                using(var stream=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.None))
                {
                    if(stream.Length>65536) continue;
                    using var reader=new StreamReader(stream);
                    path=reader.ReadToEnd();
                }
                if (!Path.IsPathFullyQualified(path) || path.StartsWith(@"\\") || path.Contains("..") || path.AsSpan(2).Contains(':')) continue;
                var name=Path.GetFileName(path);
                if (!File.Exists(path) && !Directory.Exists(path)) { File.Delete(file); continue; }
                if (File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)) continue;
                if (System.Text.RegularExpressions.Regex.IsMatch(name,@"^\.md-winui-[0-9a-f]{32}\z"))
                {
                    var files=Directory.GetFileSystemEntries(path);
                    if(files.Any(p=>(File.GetAttributes(p)&(FileAttributes.ReparsePoint|FileAttributes.Directory))!=0 ||
                        !System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(p),@"^(track-[\w.-]+|result\.mp[34])\z"))) continue;
                    foreach(var item in files) File.Delete(item);
                    Directory.Delete(path);
                }
                else if(System.Text.RegularExpressions.Regex.IsMatch(name,@"^\.md-convert-[0-9a-f]{32}\.mp[34]\z")) File.Delete(path);
                else continue;
                File.Delete(file);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) {}
        }
    }
}
