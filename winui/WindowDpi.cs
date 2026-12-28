using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Windows.Graphics;

namespace MediaDownloader;

internal static class WindowDpi
{
    [DllImport("user32.dll")]
    internal static extern uint GetDpiForWindow(nint hwnd);

    [DllImport("user32.dll")]
    private static extern nint GetWindowDpiAwarenessContext(nint hwnd);

    [DllImport("user32.dll")]
    private static extern nint GetThreadDpiAwarenessContext();

    [DllImport("user32.dll")]
    private static extern nint GetDpiAwarenessContextForProcess(nint process);

    [DllImport("user32.dll")]
    private static extern bool AreDpiAwarenessContextsEqual(nint a, nint b);

    private static string Awareness(nint context)
    {
        if (context == 0) return "Unavailable";
        if (AreDpiAwarenessContextsEqual(context, -4)) return "PerMonitorV2";
        if (AreDpiAwarenessContextsEqual(context, -3)) return "PerMonitor";
        if (AreDpiAwarenessContextsEqual(context, -2)) return "System";
        if (AreDpiAwarenessContextsEqual(context, -1)) return "Unaware";
        if (AreDpiAwarenessContextsEqual(context, -5)) return "UnawareGdiScaled";
        return "Other";
    }

    internal static void SetInitialSize(Window window, double widthDip, double heightDip)
    {
        // AppWindow dimensions are physical pixels; only this initial Win32 size is converted.
        // The XAML layout and subsequent monitor transitions are handled by WinUI itself.
        var hwnd = WinRT.Interop.WindowNative.GetWindowHandle(window);
        var dpi = GetDpiForWindow(hwnd);
        var scale = dpi == 0 ? 1.0 : dpi / 96.0;
        var width = (int)Math.Round(widthDip * scale);
        var height = (int)Math.Round(heightDip * scale);
        var appWindow = window.AppWindow;
        var display = DisplayArea.GetFromWindowId(appWindow.Id, DisplayAreaFallback.Nearest);
        if (display != null)
        {
            width = Math.Min(width, display.WorkArea.Width);
            height = Math.Min(height, display.WorkArea.Height);
        }
        appWindow.Resize(new SizeInt32(width, height));
    }

    internal static void EnableDiagnostics(Window window, FrameworkElement root)
    {
        var path = Environment.GetEnvironmentVariable("MEDIA_DOWNLOADER_DPI_LOG");
        if (string.IsNullOrWhiteSpace(path)) return;
        void Record(string reason)
        {
            var xamlRoot = root.XamlRoot;
            if (xamlRoot == null) return;
            var hwnd = WinRT.Interop.WindowNative.GetWindowHandle(window);
            using var process = System.Diagnostics.Process.GetCurrentProcess();
            var record = new
            {
                Timestamp = DateTimeOffset.Now,
                Reason = reason,
                ProcessId = process.Id,
                ProcessAwareness = Awareness(GetDpiAwarenessContextForProcess(process.Handle)),
                WindowAwareness = Awareness(GetWindowDpiAwarenessContext(hwnd)),
                ThreadAwareness = Awareness(GetThreadDpiAwarenessContext()),
                WindowDpi = GetDpiForWindow(hwnd),
                XamlRootRasterizationScale = xamlRoot.RasterizationScale,
                ElementRasterizationScale = root.RasterizationScale,
                RootScale = new { root.Scale.X, root.Scale.Y, root.Scale.Z },
                LayoutRounding = root.UseLayoutRounding,
                RootWidthDip = root.ActualWidth,
                RootHeightDip = root.ActualHeight,
                WindowWidthPx = window.AppWindow.Size.Width,
                WindowHeightPx = window.AppWindow.Size.Height,
                Theme = root.ActualTheme.ToString(),
                Backdrop = window.SystemBackdrop?.GetType().Name
            };
            try { File.AppendAllText(path, JsonSerializer.Serialize(record) + Environment.NewLine); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        void OnLoaded(object sender, RoutedEventArgs args)
        {
            root.Loaded -= OnLoaded;
            Record("loaded");
            if (root.XamlRoot is { } xamlRoot) xamlRoot.Changed += (_, _) => Record("xaml-root-changed");
            root.ActualThemeChanged += (_, _) => Record("theme-changed");
        }
        root.Loaded += OnLoaded;
    }
}
