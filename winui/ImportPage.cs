using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.Storage.Pickers;

namespace MediaDownloader;

public sealed partial class MainWindow
{
    async void ImportLegacy(object sender,RoutedEventArgs e)
    {
        if (!ownsQueue || running || active.Count>0 || Converting || analysisToken!=null)
        {
            ImportStatus.Text="작업을 마친 뒤 대기열을 소유한 창에서 시도하세요.";
            return;
        }
        var button=(Button)sender;
        button.IsEnabled=false;
        try
        {
            var picker=new FolderPicker();
            picker.FileTypeFilter.Add("*");
            WinRT.Interop.InitializeWithWindow.Initialize(picker,WinRT.Interop.WindowNative.GetWindowHandle(this));
            var folder=await picker.PickSingleFolderAsync();
            if(folder==null) return;
            var snapshot=jobs.ToArray();
            var plan=await Task.Run(()=>LegacyImport.Preview(folder.Path,history.Load(),snapshot));
            var dialog=new ContentDialog
            {
                XamlRoot=Root.XamlRoot, Title="Electron 데이터 가져오기",
                Content=$"기록 {plan.Records.Count}개 · 대기 작업 {plan.Queue.Count}개 · 제외 {plan.Skipped}개\n기본 폴더: {plan.Folder ?? "유지"}\n테마: {plan.Theme switch { 0=>"시스템",1=>"라이트",2=>"다크",_=>"유지" }} · 자동 태그: {plan.Tags switch { true=>"켬",false=>"끔",_=>"유지" }}\n\n포함된 설정을 적용하고 기록과 대기열을 합칩니다. 자동 태그를 켜면 새 작업에서 MusicBrainz로 곡 정보가 전송됩니다. 가져온 작업은 시작 전 저장 경로를 확인하세요.",
                PrimaryButtonText="가져오기", CloseButtonText="취소",DefaultButton=ContentDialogButton.Close
            };
            if(await dialog.ShowAsync()!=ContentDialogResult.Primary) return;
            if (running || active.Count>0 || !jobs.SequenceEqual(snapshot)) throw new IOException("작업 목록이 바뀌었습니다. 다시 확인하세요.");
            var backup=Path.Combine(StateStore.DirectoryPath,"backup-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(backup);
            foreach(var name in new[]{"settings.json","history.json","pending.json","pending.json.bak"})
            {
                var source=Path.Combine(StateStore.DirectoryPath,name);
                if(File.Exists(source)) File.Copy(source,Path.Combine(backup,name));
            }
            records=history.Change(plan.Merge);
            pending.Save(jobs.Where(j=>j.Waiting).Concat(plan.Queue));
            foreach(var job in plan.Queue) jobs.Add(job);
            preferences.Folder=plan.Folder ?? preferences.Folder;
            preferences.AutoTags=plan.Tags ?? preferences.AutoTags;
            preferences.Theme=plan.Theme ?? preferences.Theme;
            StateStore.Save(preferences);
            ThemeBox.SelectedIndex=preferences.Theme;
            AutoTags.IsOn=preferences.AutoTags;
            UpdateSettings(); UpdateQueue();
            ImportStatus.Text=$"가져오기 완료 · 기록 {plan.Records.Count}개 · 대기 {plan.Queue.Count}개 · 제외 {plan.Skipped}개";
        }
        catch(Exception ex) { ImportStatus.Text="가져오기 중단 · "+ex.Message; }
        finally { button.IsEnabled=true; }
    }
}
