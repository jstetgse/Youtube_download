package io.github.jstetgse.mediadownloader

import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.*
import androidx.compose.material.pullrefresh.PullRefreshIndicator
import androidx.compose.material.pullrefresh.pullRefresh
import androidx.compose.material.pullrefresh.rememberPullRefreshState
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.text.DateFormat
import java.util.Date

private enum class SettingsPage(val label: String) {
    MAIN("설정"), DOWNLOAD("다운로드 기본값"), CONVERT("변환 기본값"), STORAGE("저장 공간"),
    UPDATE("업데이트"), ABOUT("앱 정보 및 라이선스"),
}

@OptIn(ExperimentalMaterialApi::class)
@Composable
internal fun SettingsPanel(model: DownloadViewModel, pickFolder: () -> Unit, installPermission: () -> Unit,
    openUpdates: Boolean, back: () -> Unit, openAbout: Boolean = false) {
    val settings by model.settings.collectAsState()
    val state by model.state.collectAsState()
    val usage by model.usage.collectAsState()
    val updates by model.update.collectAsState()
    val context = LocalContext.current
    var page by rememberSaveable(openUpdates, openAbout) { mutableStateOf(
        when { openUpdates -> SettingsPage.UPDATE; openAbout -> SettingsPage.ABOUT; else -> SettingsPage.MAIN }) }
    var engine by rememberSaveable { mutableStateOf(false) }
    var confirmation by rememberSaveable { mutableStateOf("") }
    fun goBack() {
        if (openUpdates || openAbout || page == SettingsPage.MAIN) back() else page = SettingsPage.MAIN
    }
    BackHandler(onBack = ::goBack)
    Column(Modifier.fillMaxSize()) {
        ClassicToolbar(page.label, back = ::goBack)
        if (page == SettingsPage.UPDATE) TabRow(if (engine) 1 else 0, backgroundColor = ClassicBar,
            contentColor = Color.White) {
            Tab(!engine, { engine = false }, text = { Text("앱") })
            Tab(engine, { engine = true }, text = { Text("엔진") })
        }
        val refreshAllowed = page == SettingsPage.UPDATE && (engine || model.appUpdateAvailableInBuild)
        val check: () -> Unit = if (engine) model::checkEngineUpdate else model::checkAppUpdate
        val refresh = rememberPullRefreshState(refreshAllowed && updates.busy, onRefresh = check)
        Box(Modifier.weight(1f).fillMaxWidth().pullRefresh(refresh, enabled = refreshAllowed)) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
                when (page) {
                    SettingsPage.MAIN -> {
                        item { PreferenceGroup("일반") }
                        item { ClassicChoice("테마", settings.theme.label, AppTheme.entries, AppTheme::label, radioDialog = true, icon = R.drawable.classic_palette, select = model::setTheme) }
                        item { PreferenceGroup("다운로드 및 변환") }
                        item { ClassicPreference("다운로드 기본값", "영상 화질, MP3 음질 및 태깅", R.drawable.classic_download) { page = SettingsPage.DOWNLOAD } }
                        item { ClassicPreference("변환 기본값", "하드웨어 인코딩", R.drawable.classic_swap) { page = SettingsPage.CONVERT } }
                        item { PreferenceGroup("저장소") }
                        item { ClassicPreference("저장 위치 및 캐시", settings.folderLabel ?: "다운로드 / Media Downloader",
                            R.drawable.classic_folder) { model.refreshUsage(); page = SettingsPage.STORAGE } }
                        item { PreferenceGroup("앱") }
                        item { ClassicPreference("앱 및 엔진 업데이트", icon = R.drawable.classic_refresh) { page = SettingsPage.UPDATE } }
                        item { ClassicPreference("앱 정보 및 라이선스", model.appVersion, R.drawable.classic_info) { page = SettingsPage.ABOUT } }
                    }
                    SettingsPage.DOWNLOAD -> {
                        item { ClassicChoice("기본 영상 화질", settings.height?.let { "${it}p" } ?: "최고 화질",
                            listOf(null, 2160, 1440, 1080, 720, 480, 360), { it?.let { value -> "${value}p" } ?: "최고 화질" },
                            radioDialog = true, select = model::setDefaultHeight) }
                        item { ClassicChoice("MP3 음질", settings.mp3?.let { "${it} kbps" } ?: "자동 고음질",
                            listOf(null, 128, 192, 256, 320), { it?.let { value -> "${value} kbps" } ?: "자동 고음질" },
                            radioDialog = true, select = model::setDefaultMp3) }
                        item { TogglePreference("MP3 자동 음악 태깅", state.autoMusic, model::setAutoMusic) }
                    }
                    SettingsPage.CONVERT -> item { TogglePreference("로컬 변환 하드웨어 가속", settings.hardware, model::setDefaultHardware) }
                    SettingsPage.STORAGE -> {
                        item { PreferenceGroup("저장 위치") }
                        item { ClassicPreference("기본 저장 폴더 변경", settings.folderLabel ?: "다운로드 / Media Downloader",
                            R.drawable.classic_folder, next = false) { confirmation = "folder" } }
                        if (settings.folder != null) item { ClassicPreference("기본 폴더로 복원", next = false) { confirmation = "default" } }
                        item { PreferenceGroup("저장 공간 사용량") }
                        for ((title, bytes) in listOf("임시 작업" to usage.working, "음악 검색 캐시" to usage.cache,
                            "음악 검토 초안" to usage.drafts, "결정 대기 파일" to usage.retained)) {
                            item { ValueRow(title, Formatter.formatFileSize(context, bytes)) }
                        }
                        item { ClassicPreference("용량 새로고침", icon = R.drawable.classic_refresh, next = false, action = model::refreshUsage) }
                        item { ClassicPreference("안전한 캐시 정리", icon = R.drawable.classic_storage, next = false) { confirmation = "cache" } }
                    }
                    SettingsPage.UPDATE -> item {
                        val checked = if (engine) updates.engineCheckedAt else updates.appCheckedAt
                        val enabled = engine || model.appUpdateAvailableInBuild
                        val latest = if (engine) updates.engine?.version else updates.app?.version
                        val installed = if (engine) updates.engineVersion else model.appVersion
                        val notes = if (engine) updates.engine?.notes else updates.app?.notes
                        val progress = when {
                            !enabled -> "정식 업데이트 공개키 미설정"
                            updates.busy -> "확인 중"
                            latest != null -> "업데이트 가능"
                            checked != null -> "설치할 새 버전 없음"
                            else -> "아직 확인하지 않음"
                        }
                        ValueRow("설치 버전", installed)
                        ValueRow("최신 버전", latest ?: if (checked == null) "확인 필요" else "새 버전 없음")
                        ValueRow("마지막 확인", checked?.let { DateFormat.getDateTimeInstance().format(Date(it)) } ?: "기록 없음")
                        ValueRow("상태", progress)
                        if (updates.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                        if (enabled) updates.message?.let { Text(it, Modifier.padding(16.dp), style = MaterialTheme.typography.body2) }
                        if (!notes.isNullOrBlank()) {
                            ClassicSection("변경 사항")
                            Text(notes, Modifier.padding(horizontal = 16.dp, vertical = 10.dp), style = MaterialTheme.typography.body2)
                        }
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = check,
                                enabled = enabled && !updates.busy) { Text(if (engine) "엔진 업데이트 확인" else "앱 업데이트 확인") }
                            if (engine) {
                                if (updates.engine != null) Button(onClick = model::applyEngineUpdate, enabled = !updates.busy) { Text("검증 후 적용") }
                                TextButton(onClick = { confirmation = "rollback" }, enabled = !updates.busy) { Text("이전 엔진 복원") }
                            } else if (updates.app != null) {
                                if (updates.apk == null) Button(onClick = model::downloadAppUpdate, enabled = !updates.busy) { Text("APK 다운로드 및 검증") }
                                else {
                                    TextButton(onClick = installPermission) { Text("설치 권한 설정") }
                                    Button(onClick = model::installAppUpdate, enabled = !updates.busy) { Text("Android 설치 화면 열기") }
                                }
                            }
                        }
                    }
                    SettingsPage.ABOUT -> {
                        item { ValueRow("Media Downloader", model.appVersion) }
                        item { ValueRow("yt-dlp", updates.engineVersion) }
                        item { ClassicSection("오픈소스 라이선스") }
                        item { Text("yt-dlp · Unlicense, 내장 의존성 별도\nFFmpeg · GPL v3 이상\nx265 · GPL v2 이상\nQuickJS · MIT\nPython · PSF License\nWebP · BSD 3-Clause\nBouncy Castle · MIT\nAndroidX · Apache 2.0", Modifier.padding(16.dp)) }
                    }
                }
                if (page != SettingsPage.UPDATE) state.error?.let { item { Text(it, Modifier.padding(16.dp), color = MaterialTheme.colors.error) } }
            }
            if (refreshAllowed) PullRefreshIndicator(updates.busy, refresh, Modifier.align(Alignment.TopCenter))
        }
    }
    if (confirmation.isNotEmpty()) {
        val key = confirmation
        val (title, note) = when (key) {
            "cache" -> "저장 공간 정리" to "검색 캐시와 완료·취소 작업의 남은 임시 파일을 정리합니다."
            "rollback" -> "이전 엔진 복원" to "이전 정상 엔진이나 APK에 내장된 엔진을 다시 사용합니다."
            else -> "기본 저장 폴더 변경" to "새로 등록하는 작업부터 적용됩니다. 기존 작업과 파일의 위치는 유지됩니다."
        }
        ClassicDialog(onDismissRequest = { confirmation = "" }, title = { Text(title) }, text = { Text(note) },
            confirmButton = { TextButton(onClick = {
                confirmation = ""
                when (key) {
                    "cache" -> model.cleanCaches()
                    "rollback" -> model.rollbackEngineUpdate()
                    "default" -> model.saveFolder(null, null)
                    else -> pickFolder()
                }
            }) { Text("확인") } }, dismissButton = { TextButton(onClick = { confirmation = "" }) { Text("취소") } })
    }
}

@Composable
private fun TogglePreference(title: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f))
        Switch(checked, onCheckedChange = change)
    }
    Divider(Modifier.padding(start = 16.dp), color = classicDivider(), thickness = 1.dp)
}

@Composable
private fun ValueRow(title: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.body1)
        Text(value, style = MaterialTheme.typography.body2)
    }
    Divider(Modifier.padding(start = 16.dp), color = classicDivider(), thickness = 1.dp)
}

@Composable
private fun PreferenceGroup(title: String) {
    Text(title, Modifier.padding(start = 56.dp, top = 16.dp, bottom = 6.dp),
        style = MaterialTheme.typography.caption, color = MaterialTheme.colors.primary)
}
