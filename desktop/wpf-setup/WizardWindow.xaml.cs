using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Windows.Media;
using Microsoft.Win32;

namespace MediaDownloader.Setup;

public partial class WizardWindow : Window
{
    private bool busy, done, removed;
    private string installedPath = "";
    private Installation? legacy;
    internal event Action<string, bool, bool>? Start;
    internal event Action? Cancel;
    private bool canRemoveLegacy;

    internal WizardWindow()
    {
        InitializeComponent();
        ChangeTheme();
        SystemEvents.UserPreferenceChanged += OnSystemThemeChanged;
        Closed += (_, _) => SystemEvents.UserPreferenceChanged -= OnSystemThemeChanged;
        Closing += OnClosing;
        SetLoading();
    }

    internal void Ready(Installation? current, Installation? previous, bool remove, string version)
    {
        legacy = previous;
        removed = remove;
        var machine = current?.Machine == true;
        Folder.Text = current?.FolderPath ?? Installation.DefaultFolder(machine);
        AllUsers.IsChecked = machine;
        DesktopShortcut.IsChecked = current?.DesktopShortcut == true;
        Browse.IsEnabled = current is null;
        Folder.IsReadOnly = current is not null;
        AllUsers.IsEnabled = current is null;
        VersionText.Text = "설치 프로그램 " + version;
        Heading.Text = remove ? "Media Downloader 제거" : current is null ? "설치 옵션" : "업데이트";
        Description.Text = remove ? "프로그램을 제거합니다. 설정, 기록과 미디어 파일은 보존됩니다." :
            previous is not null && current is null ? "이전 버전과 별도 폴더에 설치합니다." : "설치 위치와 바로가기를 확인하세요.";
        Options.Visibility = remove ? Visibility.Collapsed : Visibility.Visible;
        Primary.Content = remove ? "제거" : current is null ? "설치" : "업데이트";
        Primary.IsEnabled = true;
        Info.Text = "";
    }

    private void SetLoading()
    {
        Primary.IsEnabled = false;
        Info.Text = "설치 상태를 확인하고 있습니다.";
    }

    internal void Working(string message, int? percentage = null)
    {
        if (done) return;
        Options.Visibility = Visibility.Collapsed;
        ProgressArea.Visibility = Visibility.Visible;
        Primary.Visibility = Visibility.Collapsed;
        Secondary.Content = "취소";
        Heading.Text = removed ? "제거 중" : "설치 중";
        Description.Text = "작업이 완료될 때까지 기다려 주세요.";
        Status.Text = message;
        ProgressBar.IsIndeterminate = percentage is null;
        Percent.Text = percentage is null ? "" : percentage + "%";
        if (percentage is int progress) ProgressBar.Value = progress;
        Info.Text = "";
        busy = true;
    }

    internal void Finished(string path, bool wasRemoved, bool reboot)
    {
        busy = false;
        done = true;
        removed = wasRemoved;
        installedPath = path;
        ProgressArea.Visibility = Visibility.Collapsed;
        FinishedArea.Visibility = wasRemoved ? Visibility.Collapsed : Visibility.Visible;
        Heading.Text = wasRemoved ? "제거 완료" : "설치 완료";
        Description.Text = wasRemoved ? "설정, 다운로드 기록과 미디어 파일을 보존했습니다." : "이제 Media Downloader를 사용할 수 있습니다.";
        if (reboot) Info.Text = "변경 사항을 모두 적용하려면 Windows를 다시 시작하세요.";
        Primary.Content = "완료";
        Primary.Visibility = Visibility.Visible;
        Primary.IsEnabled = true;
        Secondary.Visibility = Visibility.Collapsed;
    }

    internal void Failed(string message, string? log = null)
    {
        Options.Visibility = Visibility.Collapsed;
        ProgressArea.Visibility = Visibility.Collapsed;
        Heading.Text = "작업을 완료하지 못했습니다";
        Description.Text = message;
        Info.Text = log is null ? "" : "설치 로그\n" + log;
        busy = false;
        done = false;
        Primary.Visibility = Visibility.Collapsed;
        Secondary.Content = "닫기";
        Secondary.IsEnabled = true;
    }

    private void PrimaryClick(object sender, RoutedEventArgs args)
    {
        if (done)
        {
            if (!removed && LaunchApp.IsChecked == true)
            {
                if (!OpenInstalled()) return;
            }
            Close();
        }
        else Start?.Invoke(Folder.Text, AllUsers.IsChecked == true, DesktopShortcut.IsChecked == true);
    }

    private bool OpenInstalled()
    {
        try
        {
            Process.Start(new ProcessStartInfo(Path.Combine(installedPath, Installation.AppExe)) { UseShellExecute = true });
            return true;
        }
        catch (Win32Exception)
        {
            Info.Text = "프로그램을 열지 못했습니다. 시작 메뉴에서 실행해 보세요.";
            return false;
        }
    }

    internal void ShowLegacyAction()
    {
        if (legacy is null) return;
        if (!canRemoveLegacy)
        {
            RemoveLegacy.Content = "새 앱 실행 확인";
            RemoveLegacy.Visibility = Visibility.Visible;
        }
    }

    private void LegacyClick(object sender, RoutedEventArgs args)
    {
        if (legacy?.LegacyUninstaller is not string executable || !File.Exists(executable)) return;
        if (!canRemoveLegacy)
        {
            if (OpenInstalled())
            {
                canRemoveLegacy = true;
                RemoveLegacy.Content = "이전 NSIS 설치 제거";
                Info.Text = "새 앱이 정상적으로 열리는지 확인한 뒤 이전 설치를 제거할 수 있습니다.";
            }
            return;
        }

        if (Installation.AppRunning())
        {
            Info.Text = "Media Downloader 창을 닫은 뒤 이전 설치를 제거하세요.";
            return;
        }
        if (!Installation.CanRemoveLegacy(legacy.FolderPath, installedPath))
        {
            Info.Text = "이전 설치 폴더에 추가 파일이 있어 제거를 중단했습니다.";
            return;
        }
        if (MessageBox.Show(this, "이전 버전의 프로그램 파일을 제거할까요? 설정과 다운로드 기록은 보존합니다.",
                "이전 설치 제거", MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;
        try
        {
            var launcher = new ProcessStartInfo(executable) { UseShellExecute = true };
            launcher.ArgumentList.Add(legacy.Machine ? "/allusers" : "/currentuser");
            var process = Process.Start(launcher);
            if (process is null) return;
            process.EnableRaisingEvents = true;
            process.Exited += (_, _) => Dispatcher.BeginInvoke(() =>
            {
                var removedLegacy = !File.Exists(executable);
                Info.Text = removedLegacy ? "이전 설치를 제거했습니다." : "이전 설치가 남아 있습니다.";
                if (removedLegacy) RemoveLegacy.Visibility = Visibility.Collapsed;
                process.Dispose();
            });
        }
        catch (Win32Exception) { Info.Text = "이전 제거 프로그램을 열지 못했습니다."; }
    }

    internal void ValidationError(string reason) => Info.Text = reason;

    private void ScopeClick(object sender, RoutedEventArgs args) =>
        Folder.Text = Installation.DefaultFolder(AllUsers.IsChecked == true);

    private void BrowseClick(object sender, RoutedEventArgs args)
    {
        var browse = new Microsoft.Win32.OpenFolderDialog { Title = "설치 위치 선택" };
        if (Directory.Exists(Folder.Text)) browse.InitialDirectory = Folder.Text;
        if (browse.ShowDialog(this) == true) Folder.Text = Path.Combine(browse.FolderName,
            "Media Downloader Desktop");
    }

    private void SecondaryClick(object sender, RoutedEventArgs args) => Close();
    private void OnClosing(object? sender, CancelEventArgs args)
    {
        if (!busy) return;
        args.Cancel = true;
        Secondary.IsEnabled = false;
        Status.Text = "취소 요청을 처리하고 있습니다.";
        Cancel?.Invoke();
    }

    private void ThemeChanged(object sender, System.Windows.Controls.SelectionChangedEventArgs args) =>
        ChangeTheme();
    private void OnSystemThemeChanged(object sender, UserPreferenceChangedEventArgs args) =>
        Dispatcher.BeginInvoke(ChangeTheme);

    private void ChangeTheme()
    {
        var choice = ThemePicker?.SelectedIndex ?? 0;
        var dark = choice == 2 || choice == 0 &&
            Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                "AppsUseLightTheme", 1) is 0;
        var highContrast = SystemParameters.HighContrast;
#pragma warning disable WPF0001
        Application.Current.ThemeMode = highContrast ? ThemeMode.System :
            choice switch { 1 => ThemeMode.Light, 2 => ThemeMode.Dark, _ => ThemeMode.System };
#pragma warning restore WPF0001
        SetColors(dark, highContrast);
    }
    private void SetColors(bool dark, bool highContrast)
    {
        var accent = highContrast ? SystemColors.HighlightBrush : Brush(dark ? "#AAB8FF" : "#394AA5");
        var onAccent = highContrast ? SystemColors.HighlightTextBrush : Brush(dark ? "#151C42" : "#FFFFFF");
        var hover = highContrast ? accent : Brush(dark ? "#C0CBFF" : "#2C3B89");
        var controlBorder = highContrast ? SystemColors.WindowTextBrush : Brush(dark ? "#7380A3" : "#7B86AB");
        Resources["SetupBackground"] = highContrast ? SystemColors.WindowBrush : Brush(dark ? "#14182B" : "#F3F5FC");
        Resources["SetupForeground"] = highContrast ? SystemColors.WindowTextBrush : Brush(dark ? "#EFF2FF" : "#192044");
        Resources["SetupMuted"] = highContrast ? SystemColors.WindowTextBrush : Brush(dark ? "#B6BEDA" : "#505A7A");
        Resources["SetupBorder"] = highContrast ? SystemColors.WindowTextBrush : Brush(dark ? "#3E4869" : "#CBD3EC");
        Resources["SetupSurface"] = highContrast ? SystemColors.WindowBrush : Brush(dark ? "#1C2239" : "#FFFFFF");
        Resources["SetupAccent"] = accent;
        Resources["SetupOnAccent"] = onAccent;
        Resources["SetupTrack"] = highContrast ? SystemColors.WindowTextBrush : Brush(dark ? "#3E4869" : "#CBD3EC");
        Resources["SetupControlBorder"] = controlBorder;
        Resources["AccentFillColorDefaultBrush"] = accent;
        Resources["AccentFillColorSecondaryBrush"] = hover;
        Resources["AccentFillColorTertiaryBrush"] = accent;
        Resources["AccentFillColorSelectedTextBackgroundBrush"] = accent;
        Resources["AccentTextFillColorPrimaryBrush"] = accent;
        Resources["AccentTextFillColorSecondaryBrush"] = accent;
        Resources["AccentTextFillColorTertiaryBrush"] = accent;
        Resources["TextOnAccentFillColorPrimaryBrush"] = onAccent;
        Resources["ControlStrokeColorDefaultBrush"] = controlBorder;
        Resources["ProgressBarIndeterminateBackground"] = Resources["SetupTrack"];
        Resources["CheckBoxCheckBackgroundFillChecked"] = accent;
        Resources["CheckBoxCheckBackgroundFillCheckedPointerOver"] = hover;
        Resources["CheckBoxCheckBackgroundFillCheckedPressed"] = accent;
        Resources["CheckBoxCheckBackgroundStrokeChecked"] = accent;
        Resources["CheckBoxCheckBackgroundStrokeCheckedPointerOver"] = hover;
        Resources["CheckBoxCheckBackgroundStrokeCheckedPressed"] = accent;
        Resources["CheckBoxCheckBackgroundStrokeUnchecked"] = controlBorder;
        Resources["CheckBoxCheckBackgroundStrokeUncheckedPointerOver"] = accent;
        Resources["CheckBoxCheckBackgroundStrokeUncheckedPressed"] = accent;
        Resources["CheckBoxCheckGlyphForeground"] = onAccent;
        Resources["CheckBoxCheckGlyphForegroundPressed"] = onAccent;
    }

    private static Brush Brush(string color) => new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
}
