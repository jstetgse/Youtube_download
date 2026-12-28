param(
    [Parameter(Mandatory)][int]$ProcessId,
    [Parameter(Mandatory)][string]$OutputFile,
    [string]$CapturePng
)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NativeDpiProbe {
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public uint Size; public Rect Monitor; public Rect Work; public uint Flags; }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern IntPtr GetWindowDpiAwarenessContext(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetDpiAwarenessContextForProcess(IntPtr process);
    [DllImport("user32.dll")] public static extern bool AreDpiAwarenessContextsEqual(IntPtr a, IntPtr b);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("shcore.dll")] public static extern int GetScaleFactorForMonitor(IntPtr monitor, out int scale);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, uint attribute, out Rect bounds, int size);
    public static string Awareness(IntPtr value) {
        if (value == IntPtr.Zero) return "Unavailable";
        if (AreDpiAwarenessContextsEqual(value, new IntPtr(-4))) return "PerMonitorV2";
        if (AreDpiAwarenessContextsEqual(value, new IntPtr(-3))) return "PerMonitor";
        if (AreDpiAwarenessContextsEqual(value, new IntPtr(-2))) return "System";
        if (AreDpiAwarenessContextsEqual(value, new IntPtr(-1))) return "Unaware";
        if (AreDpiAwarenessContextsEqual(value, new IntPtr(-5))) return "UnawareGdiScaled";
        return "Other";
    }
}
'@
$process = Get-Process -Id $ProcessId
$process.Refresh()
$hwnd = $process.MainWindowHandle
if ($hwnd -eq [IntPtr]::Zero) { throw 'The selected process has no main window.' }
$previous = [NativeDpiProbe]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($previous -eq [IntPtr]::Zero) { throw 'Failed to establish a physical-pixel diagnostic context.' }
try {
    $monitor = [NativeDpiProbe]::MonitorFromWindow($hwnd, 2)
    $info = [NativeDpiProbe+MonitorInfo]::new()
    $info.Size = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (![NativeDpiProbe]::GetMonitorInfo($monitor, [ref]$info)) { throw 'Unable to query the monitor.' }
    $scale = 0
    $scaleResult = [NativeDpiProbe]::GetScaleFactorForMonitor($monitor, [ref]$scale)
    $bounds = [NativeDpiProbe+Rect]::new()
    $result = [NativeDpiProbe]::DwmGetWindowAttribute($hwnd, 9, [ref]$bounds, [Runtime.InteropServices.Marshal]::SizeOf($bounds))
    if ($result -ne 0) { throw "DwmGetWindowAttribute failed: $result" }
    $layers = @('HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers','HKLM:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers')
    $overrides = @($layers | ForEach-Object { $item=Get-ItemProperty -LiteralPath $_ -ErrorAction SilentlyContinue; if ($item) { $prop=$item.PSObject.Properties[$process.Path]; if($prop) { [pscustomobject]@{Registry=$_;Value=$prop.Value} } } })
    $diagnostics = [ordered]@{
        Timestamp = [DateTimeOffset]::Now.ToString('o')
        ProcessId = $ProcessId
        Executable = $process.Path
        ProcessAwareness = [NativeDpiProbe]::Awareness([NativeDpiProbe]::GetDpiAwarenessContextForProcess($process.Handle))
        WindowAwareness = [NativeDpiProbe]::Awareness([NativeDpiProbe]::GetWindowDpiAwarenessContext($hwnd))
        WindowDpi = [NativeDpiProbe]::GetDpiForWindow($hwnd)
        SystemDpi = [NativeDpiProbe]::GetDpiForSystem()
        MonitorScalePercent = if ($scaleResult -eq 0) { $scale } else { $null }
        MonitorWidth = $info.Monitor.Right - $info.Monitor.Left
        MonitorHeight = $info.Monitor.Bottom - $info.Monitor.Top
        WindowWidth = $bounds.Right - $bounds.Left
        WindowHeight = $bounds.Bottom - $bounds.Top
        Maximized = [NativeDpiProbe]::IsZoomed($hwnd)
        CompatibilityOverrides = $overrides
    }
    if ($CapturePng) {
        if ([NativeDpiProbe]::GetForegroundWindow() -ne $hwnd -or [NativeDpiProbe]::IsIconic($hwnd)) { throw 'Capture requires the visible target to be in the foreground.' }
        if ($bounds.Left -lt $info.Monitor.Left -or $bounds.Top -lt $info.Monitor.Top -or $bounds.Right -gt $info.Monitor.Right -or $bounds.Bottom -gt $info.Monitor.Bottom) { throw 'The target is not fully within its monitor.' }
        Add-Type -AssemblyName System.Drawing
        $bitmap = [Drawing.Bitmap]::new($diagnostics.WindowWidth, $diagnostics.WindowHeight, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
        try {
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            try { $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bitmap.Size, [Drawing.CopyPixelOperation]::SourceCopy) }
            finally { $graphics.Dispose() }
            if ([NativeDpiProbe]::GetForegroundWindow() -ne $hwnd) { throw 'Target lost foreground during capture.' }
            $bitmap.Save([IO.Path]::GetFullPath($CapturePng), [Drawing.Imaging.ImageFormat]::Png)
            $diagnostics['Capture'] = [IO.Path]::GetFullPath($CapturePng)
            $diagnostics['CaptureMethod'] = 'Physical screen pixels, DWM extended bounds, PNG without resampling'
        }
        finally { $bitmap.Dispose() }
    }
    $diagnostics | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $OutputFile -Encoding utf8
    $diagnostics | ConvertTo-Json -Depth 4
}
finally { [void][NativeDpiProbe]::SetThreadDpiAwarenessContext($previous) }
