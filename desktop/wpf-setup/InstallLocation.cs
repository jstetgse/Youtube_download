using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace MediaDownloader.Setup;

internal record Installation(string FolderPath, Version Version, bool Machine, bool DesktopShortcut, string? LegacyUninstaller = null)
{
    internal const string AppExe = "Media Downloader.exe";
    private const string LegacyKey = @"Software\8f90aab5-afa2-57f3-9021-39c57505c7e3";
    private const string NewKey = @"Software\MediaDownloader\DesktopInstaller";

    internal static Installation? Find(bool legacy)
    {
        foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            using var root = RegistryKey.OpenBaseKey(hive, view);
            using var key = root.OpenSubKey(legacy ? LegacyKey : NewKey);
            if (!legacy && key?.GetValue("InstallFolder") is string folder)
            {
                var version = Version.TryParse(key.GetValue("Version") as string, out var parsed) ? parsed : new Version(0, 0);
                return new(folder, version, hive == RegistryHive.LocalMachine, (key.GetValue("DesktopShortcut") as string) == "1");
            }
            if (legacy && key?.GetValue("InstallLocation") is string previous && Path.IsPathFullyQualified(previous))
            {
                var uninstaller = Path.Combine(previous, "Uninstall Media Downloader.exe");
                if (File.Exists(uninstaller) && File.Exists(Path.Combine(previous, AppExe)))
                    return new(previous, new Version(0, 0), hive == RegistryHive.LocalMachine, false, uninstaller);
            }
        }
        return null;
    }

    internal static string DefaultFolder(bool machine) => Path.Combine(
        machine ? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"),
        "Media Downloader Desktop");

    internal static string Validate(string input, Installation? current, Installation? legacy)
    {
        if (string.IsNullOrWhiteSpace(input) || !Path.IsPathFullyQualified(input) || input.StartsWith(@"\\"))
            throw new InvalidOperationException("드라이브 문자로 시작하는 로컬 설치 경로를 선택하세요.");

        var path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(input));
        var root = Path.GetPathRoot(path) ?? "";
        if (root.TrimEnd('\\').Equals(path.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("드라이브의 최상위 폴더에는 설치할 수 없습니다.");
        var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        if (Overlaps(path, windows))
            throw new InvalidOperationException("Windows 시스템 폴더에는 설치할 수 없습니다.");
        if (legacy is not null && Overlaps(path, legacy.FolderPath))
            throw new InvalidOperationException("이전 버전은 별도 폴더에 남겨둡니다. 새 설치 위치를 선택하세요.");
        if (current is not null && !Equal(path, current.FolderPath))
            throw new InvalidOperationException("업데이트에는 기존 설치 위치를 사용합니다.");
        if (File.Exists(path) || (current is null && Directory.Exists(path) && Directory.EnumerateFileSystemEntries(path).Any()))
            throw new InvalidOperationException("비어 있는 폴더나 새 폴더를 선택하세요.");
        for (var item = new DirectoryInfo(path); item != null; item = item.Parent)
        {
            if (item.Exists && (item.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("연결된 폴더에는 설치할 수 없습니다.");
        }
        return path;
    }

    internal static bool AppRunning() => Process.GetProcessesByName("Media Downloader").Any(p => { using (p) return !p.HasExited; });

    internal static bool CanRemoveLegacy(string former, string replacement)
    {
        var folders = new Stack<DirectoryInfo>();
        folders.Push(new DirectoryInfo(former));
        try
        {
            while (folders.TryPop(out var folder))
            {
                if ((folder.Attributes & FileAttributes.ReparsePoint) != 0) return false;
                foreach (var entry in folder.EnumerateFileSystemInfos())
                {
                    if ((entry.Attributes & FileAttributes.ReparsePoint) != 0) return false;
                    if (entry is DirectoryInfo directory) { folders.Push(directory); continue; }
                    var relative = Path.GetRelativePath(former, entry.FullName);
                    if (!relative.Equals("Uninstall Media Downloader.exe", StringComparison.OrdinalIgnoreCase) &&
                        !relative.Equals("uninstallerIcon.ico", StringComparison.OrdinalIgnoreCase) &&
                        !File.Exists(Path.Combine(replacement, relative)))
                        return false;
                }
            }
            return true;
        }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    private static bool Equal(string a, string b) =>
        Path.TrimEndingDirectorySeparator(a).Equals(Path.TrimEndingDirectorySeparator(b), StringComparison.OrdinalIgnoreCase);

    private static bool Overlaps(string a, string b)
    {
        a = Path.TrimEndingDirectorySeparator(a) + Path.DirectorySeparatorChar;
        b = Path.TrimEndingDirectorySeparator(b) + Path.DirectorySeparatorChar;
        return a.StartsWith(b, StringComparison.OrdinalIgnoreCase) || b.StartsWith(a, StringComparison.OrdinalIgnoreCase);
    }
}
