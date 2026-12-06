package io.github.jstetgse.mediadownloader

import android.text.format.Formatter
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

@OptIn(ExperimentalMaterialApi::class)
@Composable
internal fun HistoryPanel(
    tasks: List<DownloadTask>, model: DownloadViewModel, open: (SavedDownload) -> Unit, share: (SavedDownload) -> Unit,
    search: Boolean, filter: Boolean,
) {
    var term by rememberSaveable { mutableStateOf("") }
    var format by rememberSaveable { mutableStateOf("전체") }
    var kind by rememberSaveable { mutableStateOf("전체") }
    var sort by rememberSaveable { mutableStateOf("최신 순") }
    var selectedId by rememberSaveable { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var refreshing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) refresh++ }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    val rows = remember(tasks, term, format, kind, sort) {
        val found = tasks.filter { task ->
            task.historyHidden != true && task.state in listOf(TaskState.DONE, TaskState.FAILED, TaskState.CANCELLED) &&
                (format == "전체" || task.format == format) && (kind == "전체" || task.isLocal == (kind == "변환")) &&
                (task.title ?: task.videoId).contains(term.trim(), ignoreCase = true)
        }
        val byDate = compareBy<DownloadTask> { it.completedAt ?: 0L }.thenBy { it.position }
        when (sort) {
            "오래된 순" -> found.sortedWith(byDate)
            "제목 순" -> found.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.title ?: it.videoId })
            else -> found.sortedWith(byDate.reversed())
        }
    }
    val refreshState = rememberPullRefreshState(refreshing, {
        if (!refreshing) scope.launch {
            refreshing = true
            try {
                for (row in rows.filter { it.receiptUri != null }.take(24)) model.historyLocation(row)
                refresh++
            } finally {
                refreshing = false
            }
        }
    })
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 700.dp
        val selected = rows.firstOrNull { it.id == selectedId } ?: if (wide) rows.firstOrNull() else null
        BackHandler(!wide && selected != null) { selectedId = null }
        Column(Modifier.fillMaxSize()) {
            if (search || term.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically) {
                TextField(term, { term = it }, Modifier.weight(1f), singleLine = true, label = { Text("제목 검색") },
                    colors = TextFieldDefaults.textFieldColors(backgroundColor = Color.Transparent))
                if (term.isNotEmpty()) TextButton(onClick = { term = "" }) { Text("지우기") }
            }
            if (filter) {
                ClassicChoice("포맷", format, listOf("전체", "MP4", "MP3"), { it }) { format = it }
                ClassicChoice("작업", kind, listOf("전체", "다운로드", "변환"), { it }) { kind = it }
                ClassicChoice("정렬", sort, listOf("최신 순", "오래된 순", "제목 순"), { it }) { sort = it }
            }
            Row(Modifier.weight(1f)) {
                if (wide || selected == null) Box(Modifier.weight(if (wide) 4f else 1f).fillMaxHeight().pullRefresh(refreshState)) {
                    LazyColumn(Modifier.fillMaxSize()) {
                        if (rows.isEmpty()) item { ClassicSection("조건에 맞는 기록이 없습니다.") }
                        rows.forEachIndexed { i, task ->
                            val date = task.completedAt?.let { DateFormat.getDateInstance().format(Date(it)) } ?: "이전 기록"
                            val previous = rows.getOrNull(i - 1)?.let { it.completedAt?.let { time -> DateFormat.getDateInstance().format(Date(time)) }
                                ?: "이전 기록" }
                            if (sort != "제목 순" && date != previous) item { ClassicSection(date) }
                            item(key = task.id) {
                                HistoryRow(task, task.id == selected?.id, refresh, model, open, share) { selectedId = task.id }
                            }
                        }
                    }
                    PullRefreshIndicator(refreshing, refreshState, Modifier.align(Alignment.TopCenter))
                }
                if (wide && selected != null) Divider(Modifier.fillMaxHeight().width(1.dp))
                if (selected != null) AnimatedContent(selected, Modifier.weight(if (wide) 6f else 1f),
                    contentKey = { it.id }, transitionSpec = { (fadeIn() + scaleIn(initialScale = .97f)) togetherWith fadeOut() },
                    label = "파일 상세") { row ->
                    HistoryDetail(row, refresh, model, open, share, if (wide) null else { { selectedId = null } }, wide)
                }
            }
        }
    }
}

internal val UnavailableMedia = setOf("파일을 찾을 수 없음", "저장소 접근 권한 없음", "저장 위치 확인 불가", "저장 위치 확인 중")

@Composable
private fun HistoryRow(
    task: DownloadTask, selected: Boolean, refresh: Int, model: DownloadViewModel,
    open: (SavedDownload) -> Unit, share: (SavedDownload) -> Unit, select: () -> Unit,
) {
    val file = task.savedUri()?.let { SavedDownload(it, OutputFormat.valueOf(task.format)) }
    val location by produceState("저장 위치 확인 중", task, refresh) { value = model.historyLocation(task) }
    val available = file?.takeIf { task.state == TaskState.DONE && location !in UnavailableMedia }
    val context = LocalContext.current
    val name = task.title ?: task.videoId
    val info = listOfNotNull(task.format, task.quality?.let { "${it}p" },
        task.receiptBytes?.let { Formatter.formatFileSize(context, it) },
        when {
            task.state == TaskState.FAILED -> "실패"
            task.state == TaskState.CANCELLED -> "취소"
            location in UnavailableMedia && location != "저장 위치 확인 중" -> location
            else -> null
        }).joinToString(" · ")
    Row(Modifier.fillMaxWidth().background(if (selected) MaterialTheme.colors.primary.copy(alpha = .13f) else Color.Transparent)
        .clickable(onClick = select).padding(start = 16.dp, top = 9.dp, bottom = 9.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        ClassicThumbnail(Modifier.size(77.dp, 47.dp), available?.uri, if (task.isLocal) null else youtubePreview(task.videoId),
            audio = task.format == "MP3", refresh = refresh)
        Column(Modifier.weight(1f)) { ClassicTextLine(name, info) }
        HistoryActions(task, available, model, open, share)
    }
    Divider()
}

@Composable
private fun HistoryDetail(
    task: DownloadTask, refresh: Int, model: DownloadViewModel, open: (SavedDownload) -> Unit,
    share: (SavedDownload) -> Unit, back: (() -> Unit)?, wide: Boolean,
) {
    val location by produceState("저장 위치 확인 중", task, refresh) { value = model.historyLocation(task) }
    val file = task.savedUri()?.takeIf { task.state == TaskState.DONE && location !in UnavailableMedia }
        ?.let { SavedDownload(it, OutputFormat.valueOf(task.format)) }
    val context = LocalContext.current
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (back != null) item { TextButton(onClick = back) { Text("기록 목록") } }
        item {
            val previewSize = if (wide) Modifier.fillMaxWidth().height(144.dp) else Modifier.fillMaxWidth().aspectRatio(16f / 9f)
            ClassicThumbnail(previewSize, file?.uri,
                if (task.isLocal) null else youtubePreview(task.videoId),
                audio = task.format == "MP3", large = true, refresh = refresh, label = "파일 미리보기")
        }
        item {
            Text(task.title ?: task.videoId, style = MaterialTheme.typography.h6)
            Text(listOfNotNull(task.format, task.receiptBytes?.let { Formatter.formatFileSize(context, it) },
                task.completedAt?.let { DateFormat.getDateTimeInstance().format(Date(it)) }).joinToString(" · "))
        }
        if (task.state == TaskState.DONE) item { Text(location, style = MaterialTheme.typography.body2) }
        task.error?.let { item { Text(it, color = MaterialTheme.colors.error) } }
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                file?.let { saved -> Button(onClick = { open(saved) }) {
                    ClassicIcon(R.drawable.classic_play); Spacer(Modifier.width(6.dp)); Text(if (task.format == "MP3") "재생" else "파일 열기")
                } }
                HistoryActions(task, file, model, open, share)
            }
        }
    }
}

@Composable
private fun HistoryActions(task: DownloadTask, file: SavedDownload?, model: DownloadViewModel,
    open: (SavedDownload) -> Unit, share: (SavedDownload) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    var confirm by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf(false) }
    Box {
        ClassicIconButton(R.drawable.classic_more, "기록 메뉴", { menu = true })
        DropdownMenu(menu, { menu = false }) {
            if (file != null) {
                DropdownMenuItem(text = { Text(if (task.format == "MP3") "재생" else "파일 열기") }, onClick = { menu = false; open(file) })
                DropdownMenuItem(text = { Text("공유") }, onClick = { menu = false; share(file) })
                DropdownMenuItem(text = { Text("실제 파일 삭제") }, onClick = { menu = false; confirm = true })
            }
            if (task.state != TaskState.DONE) DropdownMenuItem(text = { Text("재시도") }, onClick = {
                menu = false; model.edit(task.id, QueueEdit.RETRY)
            })
            if (task.error != null) DropdownMenuItem(text = { Text("오류 상세") }, onClick = { menu = false; error = true })
            DropdownMenuItem(text = { Text("기록 숨기기") }, onClick = { menu = false; model.hideHistory(task.id) })
        }
    }
    if (confirm) AlertDialog(onDismissRequest = { confirm = false }, title = { Text("저장한 파일을 삭제할까요?") },
        text = { Text("실제 파일을 삭제하고 기록은 유지합니다.") }, confirmButton = {
            TextButton(onClick = { confirm = false; model.deleteHistoryFile(task.id) }) { Text("파일 삭제") }
        }, dismissButton = { TextButton(onClick = { confirm = false }) { Text("취소") } })
    if (error) AlertDialog(onDismissRequest = { error = false }, title = { Text("오류 상세") },
        text = { Text(task.error.orEmpty()) }, confirmButton = { TextButton(onClick = { error = false }) { Text("닫기") } })
}
