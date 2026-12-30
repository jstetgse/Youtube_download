using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace MediaDownloader.Setup;

internal record Installation(string FolderPath, Version Version, bool Machine, bool DesktopShortcut, bool Menu = true)
{
    internal const string AppExe = "MediaDownloader.WinUI.exe";
    private const string LegacyKey = @"Software\MediaDownloader\DesktopInstaller";
    private const string NewKey = @"Software\MediaDownloader\WinUIInstaller";

    internal static Installation? Find(bool legacy)
    {
        foreach (var hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            using var root = RegistryKey.OpenBaseKey(hive, view);
            using var key = root.OpenSubKey(legacy ? LegacyKey : NewKey);
            if (key?.GetValue("InstallFolder") is string folder)
            {
                var version = Version.TryParse(key.GetValue("Version") as string, out var parsed) ? parsed : new Version(0, 0);
                return new(folder, version, hive == RegistryHive.LocalMachine, (key.GetValue("DesktopShortcut") as string) == "1", (key.GetValue("MenuShortcut") as string) != "0");
            }
        }
        return null;
    }

    internal static string DefaultFolder() => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Media Downloader");

    internal static void EnsureUserScope(Installation? installed, bool machineRequested)
    {
        if (installed?.Machine == true)
            throw new InvalidOperationException("이 PC에는 모든 사용자용 Media Downloader가 설치되어 있습니다. 기존 설치는 변경하지 않았습니다. 업데이트나 제거는 관리자에게 요청하세요.");
        if (machineRequested)
            throw new InvalidOperationException("현재 사용자용 설치만 지원합니다. 모든 사용자 설치 옵션 없이 다시 실행하세요.");
    }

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

    internal static bool AppRunning(string folder) => Process.GetProcessesByName("MediaDownloader.WinUI").Any(p => {
        using(p) {
            try { return !p.HasExited && Equal(p.MainModule?.FileName ?? "",Path.Combine(folder,AppExe)); }
            catch (InvalidOperationException) { return false; }
        }
    });

    private static bool Equal(string a, string b) =>
        Path.TrimEndingDirectorySeparator(a).Equals(Path.TrimEndingDirectorySeparator(b), StringComparison.OrdinalIgnoreCase);

    private static bool Overlaps(string a, string b)
    {
        a = Path.TrimEndingDirectorySeparator(a) + Path.DirectorySeparatorChar;
        b = Path.TrimEndingDirectorySeparator(b) + Path.DirectorySeparatorChar;
        return a.StartsWith(b, StringComparison.OrdinalIgnoreCase) || b.StartsWith(a, StringComparison.OrdinalIgnoreCase);
    }
}
