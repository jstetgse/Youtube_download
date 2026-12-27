using Microsoft.UI.Xaml;

namespace MediaDownloader;

public partial class App : Application
{
    private MainWindow? window;
    public App()
    {
        UnhandledException += (_, e) => WriteStartupError(e.Exception);
        try { InitializeComponent(); }
        catch (Exception ex) { WriteStartupError(ex); throw; }
    }
    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        try { window = new MainWindow(); window.Activate(); }
        catch (Exception ex) { WriteStartupError(ex); throw; }
    }
    private static void WriteStartupError(Exception error)
    {
        try
        {
            Directory.CreateDirectory(StateStore.DirectoryPath);
            File.WriteAllText(Path.Combine(StateStore.DirectoryPath, "last-startup-error.txt"), error.ToString());
        }
        catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
