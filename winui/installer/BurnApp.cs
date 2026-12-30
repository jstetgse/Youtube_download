using System.IO;
using System.Diagnostics;
using Microsoft.UI.Xaml;
using Microsoft.UI.Dispatching;
using WixToolset.BootstrapperApplicationApi;

namespace MediaDownloader.Setup;

internal sealed class BurnApp : BootstrapperApplication
{
    private const int Cancelled = 1602;
    private IBootstrapperCommand command = null!;
    private DispatcherQueue dispatcher = null!;
    private WizardWindow? window;

    private Application application = null!;
    private Installation? current, legacy;
    private bool removing, active, cancelled, applying, rollingBack;
    private int exitCode = Cancelled;
    private int overall;
    private string installPath = "";
    private string version = "";
    private string? logPath;
    private int updateParent;
    private bool restartApp;
#if ELECTRON_BRIDGE
    private ElectronUpgrade? transition;
#endif

    [MTAThread]
    private static void Main() => ManagedBootstrapperApplication.Run(new BurnApp());

    protected override void OnCreate(CreateEventArgs args)
    {
        base.OnCreate(args);
        command = args.Command;
    }

    protected override void Run()
    {
        if (Thread.CurrentThread.GetApartmentState() == ApartmentState.STA) RunUi();
        else
        {
            var thread = new Thread(RunUi);
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
            thread.Join();
        }
    }

    private void RunUi()
    {
        WinRT.ComWrappersSupport.InitializeComWrappers();
        Application.Start(_ =>
        {
            dispatcher = DispatcherQueue.GetForCurrentThread();
            SynchronizationContext.SetSynchronizationContext(new DispatcherQueueSynchronizationContext(dispatcher));
            application = new App(InitializeWizard);
        });
        if (restartApp && exitCode != 3010) RelaunchInstalled();
#if ELECTRON_BRIDGE
        transition?.Finish(exitCode,installPath);
#endif
        engine.Quit(exitCode);
    }

    private void InitializeWizard()
    {
        window = new WizardWindow();
        window.Start += Begin;
        window.Cancel += () => Volatile.Write(ref cancelled,true);
        if (command.Display != Display.None && command.Display != Display.Embedded) window.Activate();
        dispatcher.TryEnqueue(async () =>
        {
            try
            {
                version = Version.Parse(engine.GetVariableVersion("WixBundleVersion")).ToString(3);
                logPath = engine.GetVariableString("WixBundleLog");
                removing = command.Action is LaunchAction.Uninstall or LaunchAction.UnsafeUninstall;
                current = Installation.Find(false);
                try { Installation.EnsureUserScope(current,command.Scope == BundleScope.PerMachine); }
                catch (InvalidOperationException ex) { Fail(unchecked((int)0x80070666),ex.Message); return; }
                legacy = removing ? null : Installation.Find(true);
                if (command.Display == Display.Passive && command.Action == LaunchAction.Install && command.Relation == RelationType.None)
                {
                    var parent = command.ParseCommandLine().Variables.FirstOrDefault(pair => pair.Key == "MDUpdateParent").Value;
                    if (parent is not null)
                    {
#if ELECTRON_BRIDGE
                        if(current==null && legacy!=null)
                        {
                            transition=new ElectronUpgrade(legacy);
                            if(!int.TryParse(parent,out updateParent)||updateParent<=0)throw new InvalidOperationException();
                            await transition.Prepare(updateParent,engine.GetVariableString("WixBundleOriginalSource"));
                            if(cancelled){Fail(unchecked((int)0x80070642));return;}
                            engine.Detect(Handle());
                            return;
                        }
#endif
                        if (!int.TryParse(parent, out updateParent) || updateParent <= 0 ||
                            current is null || !Version.TryParse(version, out var updateVersion) || updateVersion <= current.Version)
                            throw new InvalidOperationException("현재 설치에 적용할 수 없는 업데이트입니다.");
                        engine.Log(LogLevel.Standard, "Media Downloader update handoff accepted.");
                        await WaitForAppExit(current, updateParent);
                        restartApp = true;
                        if (cancelled) { Fail(unchecked((int)0x80070642)); return; }
                    }
                }
                engine.Detect(Handle());
            }
            catch (Exception ex) { Fail(ex.HResult); }
        });
    }

    private async Task WaitForAppExit(Installation installed, int processId)
    {
        window?.Working("Media Downloader가 닫히기를 기다리고 있습니다.");
        Process process;
        try { process = Process.GetProcessById(processId); }
        catch (ArgumentException) { return; }
        using (process)
        {
            var expected = Path.GetFullPath(Path.Combine(installed.FolderPath, Installation.AppExe));
            try
            {
                if (!expected.Equals(process.MainModule?.FileName, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("업데이트를 요청한 프로그램의 경로가 일치하지 않습니다.");
            }
            catch (InvalidOperationException) when (process.HasExited) { return; }
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            await process.WaitForExitAsync(deadline.Token);
        }
    }

    private void RelaunchInstalled()
    {
        try
        {
            if (new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent()).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator)) return;
            var installed = Installation.Find(false);
            if (current is null || installed is null ||
                !Path.TrimEndingDirectorySeparator(current.FolderPath).Equals(
                    Path.TrimEndingDirectorySeparator(installed.FolderPath), StringComparison.OrdinalIgnoreCase)) return;
            var path = Path.Combine(installed.FolderPath, Installation.AppExe);
            if (!File.Exists(path)) return;
            var start = new ProcessStartInfo(path) { UseShellExecute = true, WorkingDirectory = installed.FolderPath };
            start.ArgumentList.Add(exitCode == 0 ? "--md-update-result=success" : "--md-update-result=failed");
            using var process = Process.Start(start);
            engine.Log(LogLevel.Standard, process is null ? "Media Downloader was not relaunched." : "Media Downloader relaunched after update.");
        }
        catch (System.ComponentModel.Win32Exception)
        {
            engine.Log(LogLevel.Standard, "Windows could not relaunch Media Downloader.");
        }
    }

    private IntPtr Handle() => WinRT.Interop.WindowNative.GetWindowHandle(window!);
    private void Queue(Action action) { dispatcher.TryEnqueue(()=>action()); }

    protected override void OnDetectComplete(DetectCompleteEventArgs args)
    {
        base.OnDetectComplete(args);
        Queue(() =>
        {
            if (args.Status < 0) { Fail(args.Status); return; }
            if (command.Relation == RelationType.None && current is not null &&
                Version.TryParse(version, out var bundle) && current.Version > bundle)
            {
                Fail(unchecked((int)0x80070666), "이미 더 최신 버전이 설치되어 있습니다.");
                return;
            }
            if (command.Display == Display.Full)
                window?.Ready(current, legacy, removing, version);
            else
                Begin(current?.FolderPath ?? Installation.DefaultFolder(),
                    current?.DesktopShortcut == true,current?.Menu ?? true,removing,command.Action == LaunchAction.Repair);
        });
    }

    private void Begin(string path, bool desktop, bool menu, bool uninstall, bool repair)
    {
        if (active) return;
        try
        {
            Installation.EnsureUserScope(Installation.Find(false),false);
            removing = uninstall;
            if (command.Relation == RelationType.None && Installation.AppRunning(path))
                throw new InvalidOperationException("진행 중인 작업을 마친 뒤 Media Downloader를 닫고 다시 시도하세요.");
            if (!removing)
            {
#if ELECTRON_BRIDGE
                if(transition!=null)desktop=transition.Desktop;
#endif
                installPath = Installation.Validate(path, current, legacy);
                engine.SetVariableString("InstallFolder", installPath, false);
                engine.SetVariableNumeric("MenuShortcut", menu ? 1 : 0);
                engine.SetVariableNumeric("DesktopShortcut", desktop ? 1 : 0);
            }
            else if (current is not null)
            {
                installPath = current.FolderPath;
                engine.SetVariableString("InstallFolder", installPath, false);
            }
            active = true;
            window?.Working("설치 계획을 준비하고 있습니다.");
            var action = removing ? LaunchAction.Uninstall : repair ? LaunchAction.Repair : LaunchAction.Install;
            plannedRemovals.Clear();
            engine.Plan(action, BundleScope.PerUser);
        }
        catch (Exception ex)
        {
            if (!active && command.Display == Display.Full && ex is InvalidOperationException or ArgumentException or IOException or UnauthorizedAccessException)
                window?.ValidationError(ex.Message);
            else
                Fail(ex.HResult);
        }
    }

    // Burn can report the same dual-scope rc01 bundle twice for one user.
    private readonly HashSet<string> plannedRemovals = new(StringComparer.OrdinalIgnoreCase);

    protected override void OnPlanRelatedBundle(PlanRelatedBundleEventArgs args)
    {
        base.OnPlanRelatedBundle(args);
        if (args.State == RequestState.Absent && !string.IsNullOrEmpty(args.BundleCode)
            && !plannedRemovals.Add(args.BundleCode))
            args.State = RequestState.None;
    }

    protected override void OnPlanComplete(PlanCompleteEventArgs args)
    {
        base.OnPlanComplete(args);
        Queue(() =>
        {
            if (cancelled) { Fail(unchecked((int)0x80070642)); return; }
            if (args.Status < 0) { Fail(args.Status); return; }
            try { engine.Apply(Handle()); }
            catch (Exception ex) { Fail(ex.HResult); }
        });
    }

    protected override void OnCacheAcquireProgress(CacheAcquireProgressEventArgs args)
    {
        args.Cancel |= Volatile.Read(ref cancelled);
        base.OnCacheAcquireProgress(args);
        Queue(() => Report("설치 파일을 확인하고 있습니다.", args.OverallPercentage));
    }

    protected override void OnExecutePackageBegin(ExecutePackageBeginEventArgs args)
    {
        Volatile.Write(ref rollingBack, !args.ShouldExecute);
        args.Cancel |= args.ShouldExecute && Volatile.Read(ref cancelled);
        base.OnExecutePackageBegin(args);
        Queue(() =>
        {
            applying = true;
            Report(args.ShouldExecute ? removing ? "프로그램 파일을 제거하고 있습니다." : "프로그램 파일을 설치하고 있습니다."
                : "이전 상태로 복원하고 있습니다.", null);
        });
    }

    protected override void OnExecuteProgress(ExecuteProgressEventArgs args)
    {
        args.Cancel |= !Volatile.Read(ref rollingBack) && Volatile.Read(ref cancelled);
        base.OnExecuteProgress(args);
        Queue(() => Report(removing ? "프로그램 파일을 제거하고 있습니다." : "프로그램 파일을 설치하고 있습니다.", args.OverallPercentage));
    }

    protected override void OnProgress(ProgressEventArgs args)
    {
        args.Cancel |= !Volatile.Read(ref rollingBack) && Volatile.Read(ref cancelled);
        base.OnProgress(args);
        Queue(() => Report(applying ? removing ? "프로그램 파일을 제거하고 있습니다." : "프로그램 파일을 설치하고 있습니다."
            : "설치 파일을 확인하고 있습니다.", args.OverallPercentage));
    }

    private void Report(string message, int? progress)
    {
        if (!active) return;
        if (progress is int value)
        {
            overall = Math.Max(overall, Math.Clamp(value, 0, 99));
            progress = overall;
        }
        window?.Working(rollingBack ? "이전 상태로 복원하고 있습니다." :
            cancelled ? "취소 요청을 처리하고 있습니다." : message, progress);
    }

    protected override void OnApplyComplete(ApplyCompleteEventArgs args)
    {
        base.OnApplyComplete(args);
        Queue(() =>
        {
            if (args.Status < 0) { Fail(args.Status); return; }
            active = false;
            exitCode = args.Restart == ApplyRestart.None ? 0 : 3010;
            if (restartApp && args.Restart != ApplyRestart.None)
                window?.Finished(installPath, false, true);
            else if (command.Display != Display.Full) application.Exit();
            else
            {
                window?.Finished(installPath, removing, args.Restart != ApplyRestart.None);

            }
        });
    }

    private void Fail(int status, string? reason = null)
    {
        active = false;
        exitCode = status < 0 && (status & unchecked((int)0xffff0000)) == unchecked((int)0x80070000) ? status & 0xffff : status;
        var message = reason ?? (exitCode == Cancelled ? "설치를 취소했습니다." :
            "설치할 수 없습니다. 저장 공간, 설치 위치, 실행 중인 프로그램을 확인하세요.") +
            (exitCode == Cancelled ? "" : $" (오류 0x{status:X8})");
        if (command.Display == Display.Full || (command.Display == Display.Passive && current?.Machine == true)) window?.Failed(message, exitCode == Cancelled ? null : logPath);
        else application.Exit();
    }
}
