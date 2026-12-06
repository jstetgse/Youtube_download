package io.github.jstetgse.mediadownloader

import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.AlertDialog
import androidx.compose.material.BottomNavigation
import androidx.compose.material.BottomNavigationItem
import androidx.compose.material.Button
import androidx.compose.material.Card
import androidx.compose.material.DropdownMenu
import androidx.compose.material.Icon
import androidx.compose.material.LinearProgressIndicator
import androidx.compose.material.MaterialTheme
import androidx.compose.material.NavigationRail
import androidx.compose.material.NavigationRailItem
import androidx.compose.material.OutlinedButton
import androidx.compose.material.OutlinedTextField
import androidx.compose.material.Switch
import androidx.compose.material.Text
import androidx.compose.material.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import java.text.DateFormat
import java.util.Date

@Composable
internal fun BrandIcon(modifier: Modifier = Modifier) {
    Image(painterResource(R.drawable.brand_mark), null, modifier.size(32.dp))
}

@Composable
internal fun AppNavigation(current: AppTab, wide: Boolean, select: (AppTab) -> Unit) {
    val insetModifier = Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
    val selected = MaterialTheme.colors.primary
    val other = MaterialTheme.colors.onSurface.copy(alpha = .72f)
    if (wide) NavigationRail(insetModifier, backgroundColor = MaterialTheme.colors.surface) {
        for (tab in AppTab.entries) NavigationRailItem(current == tab, { select(tab) }, { TabIcon(tab) },
            label = { Text(if (tab == AppTab.CONVERT) "변환" else tab.label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            selectedContentColor = selected, unselectedContentColor = other)
    } else BottomNavigation(windowInsets = WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom),
        backgroundColor = MaterialTheme.colors.surface) {
        for (tab in AppTab.entries) BottomNavigationItem(current == tab, { select(tab) }, { TabIcon(tab) },
            label = { Text(tab.label, maxLines = 1, overflow = TextOverflow.Ellipsis) }, alwaysShowLabel = true,
            selectedContentColor = selected, unselectedContentColor = other)
    }
}

@Composable
private fun TabIcon(tab: AppTab) {
    val vector = remember(tab) {
        ImageVector.Builder(tab.name, 24.dp, 24.dp, 24f, 24f).apply {
            path(fill = SolidColor(Color.Black)) {
                when (tab) {
                    AppTab.DOWNLOAD -> {
                        moveTo(10f, 3f); horizontalLineTo(14f); verticalLineTo(11f); horizontalLineTo(18f)
                        lineTo(12f, 17f); lineTo(6f, 11f); horizontalLineTo(10f); close()
                        moveTo(5f, 19f); horizontalLineTo(19f); verticalLineTo(21f); horizontalLineTo(5f); close()
                    }
                    AppTab.CONVERT -> {
                        moveTo(3f, 8f); lineTo(8f, 3f); verticalLineTo(6f); horizontalLineTo(20f)
                        verticalLineTo(8f); horizontalLineTo(8f); verticalLineTo(11f); close()
                        moveTo(21f, 16f); lineTo(16f, 21f); verticalLineTo(18f); horizontalLineTo(4f)
                        verticalLineTo(16f); horizontalLineTo(16f); verticalLineTo(13f); close()
                    }
                    AppTab.HISTORY -> {
                        moveTo(4f, 4f); horizontalLineTo(20f); verticalLineTo(6f); horizontalLineTo(4f); close()
                        moveTo(4f, 9f); horizontalLineTo(20f); verticalLineTo(11f); horizontalLineTo(4f); close()
                        moveTo(4f, 14f); horizontalLineTo(17f); verticalLineTo(16f); horizontalLineTo(4f); close()
                        moveTo(4f, 19f); horizontalLineTo(13f); verticalLineTo(21f); horizontalLineTo(4f); close()
                    }
                    AppTab.SETTINGS -> {
                        moveTo(3f, 5f); horizontalLineTo(21f); verticalLineTo(7f); horizontalLineTo(3f); close()
                        moveTo(7f, 3f); horizontalLineTo(10f); verticalLineTo(9f); horizontalLineTo(7f); close()
                        moveTo(3f, 11f); horizontalLineTo(21f); verticalLineTo(13f); horizontalLineTo(3f); close()
                        moveTo(14f, 9f); horizontalLineTo(17f); verticalLineTo(15f); horizontalLineTo(14f); close()
                        moveTo(3f, 17f); horizontalLineTo(21f); verticalLineTo(19f); horizontalLineTo(3f); close()
                        moveTo(8f, 15f); horizontalLineTo(11f); verticalLineTo(21f); horizontalLineTo(8f); close()
                    }
                }
            }
        }.build()
    }
    Icon(vector, null)
}

@Composable
private fun <T> SettingChoice(label: String, current: T, items: List<T>, name: (T) -> String, select: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    androidx.compose.foundation.layout.Box {
        OutlinedButton(onClick = { open = true }) { Text(label + " · " + name(current)) }
        DropdownMenu(open, { open = false }) {
            items.forEach { item ->
                DropdownMenuItem(text = { Text(name(item)) }, onClick = { open = false; select(item) })
            }
        }
    }
}

@Composable
internal fun HistoryPanel(
    tasks: List<DownloadTask>, model: DownloadViewModel,
    open: (SavedDownload) -> Unit, share: (SavedDownload) -> Unit,
) {
    var term by rememberSaveable { mutableStateOf("") }
    var format by rememberSaveable { mutableStateOf("전체") }
    var kind by rememberSaveable { mutableStateOf("전체") }
    var sort by rememberSaveable { mutableStateOf("최신 순") }
    var refresh by remember { mutableIntStateOf(0) }
    val lifecycle = LocalLifecycleOwner.current
    DisposableEffect(lifecycle) {
        val watcher = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) refresh++ }
        lifecycle.lifecycle.addObserver(watcher)
        onDispose { lifecycle.lifecycle.removeObserver(watcher) }
    }
    val found = tasks.filter { task ->
        task.historyHidden != true && task.state in listOf(TaskState.DONE, TaskState.FAILED, TaskState.CANCELLED) &&
            (format == "전체" || task.format == format) &&
            (kind == "전체" || task.isLocal == (kind == "변환")) &&
            (task.title ?: task.videoId).contains(term.trim(), ignoreCase = true)
    }.let { rows ->
        val newest = compareBy<DownloadTask> { it.completedAt ?: 0L }.thenBy { it.position }
        when (sort) {
            "오래된 순" -> rows.sortedWith(newest)
            "제목 순" -> rows.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title ?: it.videoId })
            else -> rows.sortedWith(newest.reversed())
        }
    }
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 16.dp)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 16.dp),
    ) {
        item {
            Text("기록", style = MaterialTheme.typography.h5)
            OutlinedTextField(term, { term = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("제목 검색") })
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SettingChoice("포맷", format, listOf("전체", "MP4", "MP3"), { it }) { format = it }
                SettingChoice("작업", kind, listOf("전체", "다운로드", "변환"), { it }) { kind = it }
                SettingChoice("정렬", sort, listOf("최신 순", "오래된 순", "제목 순"), { it }) { sort = it }
            }
        }
        if (found.isEmpty()) item { Text("조건에 맞는 기록이 없습니다.") }
        items(found, key = { it.id }) { task -> HistoryCard(task, refresh, model, open, share) }
    }
}

@Composable
private fun HistoryCard(task: DownloadTask, refresh: Int, model: DownloadViewModel,
    open: (SavedDownload) -> Unit, share: (SavedDownload) -> Unit) {
    var confirm by remember { mutableStateOf(false) }
    var detail by remember { mutableStateOf(false) }
    val location by produceState("저장 위치 확인 중", task.receiptUri, refresh) {
        value = model.historyLocation(task)
    }
    Card(Modifier.fillMaxWidth(), elevation = 2.dp) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(task.title ?: task.videoId, style = MaterialTheme.typography.subtitle1)
            Text(listOfNotNull(if (task.isLocal) "변환" else "다운로드", task.format,
                when (task.state) { TaskState.DONE -> "완료"; TaskState.CANCELLED -> "취소"; else -> "실패" },
                task.completedAt?.let { DateFormat.getDateTimeInstance().format(Date(it)) }).joinToString(" · "),
                style = MaterialTheme.typography.body2)
            if (task.state == TaskState.DONE) Text(location, style = MaterialTheme.typography.caption)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                val file = task.savedUri()?.let { SavedDownload(it, OutputFormat.valueOf(task.format)) }
                if (file != null && location !in listOf("파일을 찾을 수 없음", "저장소 접근 권한 없음", "저장 위치 확인 불가", "저장 위치 확인 중")) {
                    TextButton(onClick = { open(file) }) { Text(if (task.format == "MP3") "재생" else "파일 열기") }
                    TextButton(onClick = { share(file) }) { Text("공유") }
                    TextButton(onClick = { confirm = true }) { Text("실제 파일 삭제") }
                }
                if (task.state != TaskState.DONE) TextButton(onClick = { model.edit(task.id, QueueEdit.RETRY) }) { Text("재시도") }
                if (task.error != null) TextButton(onClick = { detail = true }) { Text("오류 상세") }
                TextButton(onClick = { model.hideHistory(task.id) }) { Text("기록 숨기기") }
            }
        }
    }
    if (confirm) AlertDialog(onDismissRequest = { confirm = false }, title = { Text("저장한 파일을 삭제할까요?") },
        text = { Text("실제 파일을 삭제하고 기록은 유지합니다.") },
        confirmButton = { TextButton(onClick = { confirm = false; model.deleteHistoryFile(task.id) }) { Text("파일 삭제") } },
        dismissButton = { TextButton(onClick = { confirm = false }) { Text("취소") } })
    if (detail) AlertDialog(onDismissRequest = { detail = false }, title = { Text("오류 상세") },
        text = { androidx.compose.foundation.text.selection.SelectionContainer { Text(task.error.orEmpty()) } },
        confirmButton = { TextButton(onClick = { detail = false }) { Text("닫기") } })
}

private enum class SettingsPage { GENERAL, APK, ENGINE, LICENSES }

@Composable
internal fun SettingsPanel(model: DownloadViewModel, pickFolder: () -> Unit, installPermission: () -> Unit) {
    val settings by model.settings.collectAsState()
    val state by model.state.collectAsState()
    val usage by model.usage.collectAsState()
    val updates by model.update.collectAsState()
    val context = LocalContext.current
    var page by rememberSaveable { mutableStateOf(SettingsPage.GENERAL) }
    var confirmation by rememberSaveable { mutableStateOf("") }
    BackHandler(page != SettingsPage.GENERAL) { page = SettingsPage.GENERAL }
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp)
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 16.dp)) {
        if (page != SettingsPage.GENERAL) item { TextButton(onClick = { page = SettingsPage.GENERAL }) { Text("설정으로") } }
        when (page) {
            SettingsPage.GENERAL -> {
                item {
                    Text("설정", style = MaterialTheme.typography.h5)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("화면 및 다운로드", style = MaterialTheme.typography.h6)
                        SettingChoice("테마", settings.theme, AppTheme.entries, AppTheme::label, model::setTheme)
                        SettingChoice("기본 영상 화질", settings.height, listOf(null, 2160, 1440, 1080, 720, 480, 360),
                            { if (it == null) "최고 화질" else it.toString() + "p" }, model::setDefaultHeight)
                        SettingChoice("MP3 음질", settings.mp3, listOf(null, 128, 192, 256, 320),
                            { if (it == null) "자동 고음질" else it.toString() + " kbps" }, model::setDefaultMp3)
                        ToggleSettings("로컬 변환 하드웨어 가속", settings.hardware, model::setDefaultHardware)
                        ToggleSettings("MP3 자동 음악 태깅", state.autoMusic, model::setAutoMusic)
                    }
                }
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("저장소", style = MaterialTheme.typography.h6)
                        Text(settings.folderLabel ?: "다운로드 / Media Downloader")
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { confirmation = "folder" }) { Text("기본 저장 폴더 변경") }
                            if (settings.folder != null) TextButton(onClick = { confirmation = "default" }) { Text("기본 폴더로 복원") }
                        }
                        Text("임시 작업  " + Formatter.formatFileSize(context, usage.working))
                        Text("음악 검색 캐시  " + Formatter.formatFileSize(context, usage.cache))
                        Text("음악 검토 초안  " + Formatter.formatFileSize(context, usage.drafts))
                        Text("결정 대기 파일  " + Formatter.formatFileSize(context, usage.retained))
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { confirmation = "cache" }) { Text("안전한 캐시 정리") }
                            TextButton(onClick = model::refreshUsage) { Text("용량 새로고침") }
                        }
                    }
                }
                item {
                    Text("앱 정보", style = MaterialTheme.typography.h6)
                    Text("Media Downloader " + model.appVersion + " · yt-dlp " + updates.engineVersion)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { page = SettingsPage.APK }) { Text("앱 업데이트") }
                        OutlinedButton(onClick = { page = SettingsPage.ENGINE }) { Text("엔진 업데이트") }
                        TextButton(onClick = { page = SettingsPage.LICENSES }) { Text("라이선스") }
                    }
                }
            }
            SettingsPage.APK -> item {
                Text("앱 업데이트", style = MaterialTheme.typography.h5)
                Text("설치 버전 " + model.appVersion)
                if (!model.appUpdateAvailableInBuild) Text("이 검증판에는 정식 업데이트 공개키가 설정되어 있지 않습니다.")
                Button(onClick = model::checkAppUpdate, enabled = model.appUpdateAvailableInBuild && !updates.busy) { Text("앱 업데이트 확인") }
                updates.app?.let { candidate ->
                    Text("새 버전 " + candidate.version)
                    if (candidate.notes.isNotBlank()) Text(candidate.notes)
                    OutlinedButton(onClick = model::downloadAppUpdate, enabled = !updates.busy) { Text("APK 다운로드 및 검증") }
                    if (updates.apk != null) {
                        TextButton(onClick = installPermission) { Text("설치 권한 설정") }
                        Button(onClick = model::installAppUpdate, enabled = !updates.busy) { Text("Android 설치 화면 열기") }
                    }
                }
                UpdateResult(updates)
            }
            SettingsPage.ENGINE -> item {
                Text("엔진 업데이트", style = MaterialTheme.typography.h5)
                Text("현재 yt-dlp " + updates.engineVersion)
                Button(onClick = model::checkEngineUpdate, enabled = !updates.busy) { Text("엔진 업데이트 확인") }
                updates.engine?.let { candidate ->
                    Text("새 엔진 " + candidate.version)
                    OutlinedButton(onClick = model::applyEngineUpdate, enabled = !updates.busy) { Text("검증 후 적용") }
                }
                TextButton(onClick = { confirmation = "rollback" }, enabled = !updates.busy) { Text("이전 엔진 복원") }
                UpdateResult(updates)
            }
            SettingsPage.LICENSES -> item {
                Text("오픈소스 라이선스", style = MaterialTheme.typography.h5)
                Text("yt-dlp · Unlicense, 내장 의존성 별도\nFFmpeg · GPL v3 이상\nx265 · GPL v2 이상\nQuickJS · MIT\nPython · PSF License\nWebP · BSD 3-Clause\nBouncy Castle · MIT\nAndroidX · Apache 2.0")
            }
        }
        state.error?.let { item { Text(it, color = MaterialTheme.colors.error) } }
    }
    if (confirmation.isNotEmpty()) {
        val what = confirmation
        val details = when (what) {
            "cache" -> "검색 캐시와 완료·취소 작업의 남은 임시 파일을 정리합니다."
            "rollback" -> "이전 정상 엔진을 복원합니다. 사용할 수 있는 이전 엔진이 없으면 APK에 내장된 엔진을 사용합니다."
            else -> "새로 등록하는 작업부터 적용됩니다. 기존 대기열과 완료 파일은 기존 위치를 유지합니다."
        }
        AlertDialog(onDismissRequest = { confirmation = "" }, title = { Text(when (what) {
            "cache" -> "저장 공간 정리"; "rollback" -> "이전 엔진 복원"; else -> "기본 저장 폴더 변경"
        }) }, text = { Text(details) }, confirmButton = {
            TextButton(onClick = {
                confirmation = ""
                when (what) {
                    "cache" -> model.cleanCaches()
                    "rollback" -> model.rollbackEngineUpdate()
                    "default" -> model.saveFolder(null, null)
                    else -> pickFolder()
                }
            }) { Text("확인") }
        }, dismissButton = { TextButton(onClick = { confirmation = "" }) { Text("취소") } })
    }
}

@Composable private fun UpdateResult(state: UpdateScreenState) {
    if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    state.message?.let { Text(it) }
}

@Composable
private fun ToggleSettings(title: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Text(title, Modifier.weight(1f))
        Switch(checked, change)
    }
}
