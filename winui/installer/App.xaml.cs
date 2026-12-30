using Microsoft.UI.Xaml;
namespace MediaDownloader.Setup;
public sealed partial class App : Application
{
    readonly Action launch;
    internal App(Action launch) { this.launch=launch; InitializeComponent(); }
    protected override void OnLaunched(LaunchActivatedEventArgs args) => launch();
}
