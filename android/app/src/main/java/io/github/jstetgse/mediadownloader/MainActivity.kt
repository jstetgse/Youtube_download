package io.github.jstetgse.mediadownloader

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    private val model: DownloadViewModel by viewModels()
    private val localPicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(model::selectLocal)
    }
    private val imagePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(model::selectMusicImage)
    }
    private val artistDestination = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        uri?.let(model::exportMusicArtist)
    }
    private var afterNotificationPermission: (() -> Unit)? = null
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        val action = afterNotificationPermission
        afterNotificationPermission = null
        action?.invoke()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) handleShare(intent)
        setContent {
            val colors = if (isSystemInDarkTheme()) darkColorScheme(primary = Color(0xFFABC7FF))
            else lightColorScheme(primary = Color(0xFF285AAA))
            MaterialTheme(colorScheme = colors) {
                DownloadScreen(model, ::openFile, ::withNotificationPermission,
                    { localPicker.launch(arrayOf("video/*", "audio/*", "application/octet-stream")) },
                    { imagePicker.launch(arrayOf("image/jpeg", "image/png", "image/webp")) },
                    { artistDestination.launch(null) })
            }
        }
    }

    private fun withNotificationPermission(action: () -> Unit) {
        val permission = android.Manifest.permission.POST_NOTIFICATIONS
        val preferences = getPreferences(MODE_PRIVATE)
        if (afterNotificationPermission != null) return
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED &&
            !preferences.getBoolean("notification_request_shown", false)
        ) {
            preferences.edit().putBoolean("notification_request_shown", true).apply()
            afterNotificationPermission = action
            notificationPermission.launch(permission)
        } else action()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShare(intent)
    }

    private fun handleShare(intent: Intent) {
        if (intent.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.let(model::share)
        }
    }

    private fun openFile(file: SavedDownload) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(file.uri, file.format.mimeType)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            })
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "이 파일을 열 수 있는 앱을 찾지 못했습니다.", Toast.LENGTH_LONG).show()
        } catch (_: SecurityException) {
            Toast.makeText(this, "파일에 접근할 수 없습니다.", Toast.LENGTH_LONG).show()
        }
    }
}

@Composable
private fun DownloadScreen(
    model: DownloadViewModel,
    openFile: (SavedDownload) -> Unit,
    withNotificationPermission: (() -> Unit) -> Unit,
    pickLocal: () -> Unit,
    pickImage: () -> Unit,
    saveArtist: () -> Unit,
) {
    val state by model.state.collectAsState()
    val tasks by model.tasks.collectAsState()
    val mode by model.queueStatus.collectAsState()
    val progress by model.progress.collectAsState()
    val reviews by model.reviews.collectAsState()
    var confirmCancelAll by remember { mutableStateOf(false) }
    val running = tasks.firstOrNull { it.state == TaskState.RUNNING }
    val queued = tasks.any { it.state == TaskState.WAITING || it.state == TaskState.INTERRUPTED }

    Scaffold { insets ->
        LazyColumn(
            Modifier.fillMaxSize().padding(insets).padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 20.dp),
        ) {
            item {
                Text("Media Downloader", style = MaterialTheme.typography.headlineMedium)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { model.setMode(false) }, enabled = !state.busy && (state.batch || state.local)) { Text("단일 링크") }
                    OutlinedButton(onClick = { model.setMode(true) }, enabled = !state.busy && (!state.batch || state.local)) { Text("여러 링크") }
                    OutlinedButton(onClick = model::openConverter, enabled = !state.busy && !state.local) { Text("파일 변환") }
                }
            }
            if (state.musicOpen) {
                item { MusicReviewPanel(state, reviews, model, pickImage, saveArtist, withNotificationPermission) }
            } else if (state.local) {
                item { ConverterPanel(state, model, withNotificationPermission, pickLocal) }
            } else if (state.batch) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = state.batchInput, onValueChange = model::setBatchInput, enabled = !state.busy,
                            modifier = Modifier.fillMaxWidth(), label = { Text("한 줄에 링크 하나씩 입력") }, minLines = 3,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutputFormat.entries.forEach { format ->
                                OutlinedButton(
                                    onClick = { model.setBatchFormat(format) },
                                    enabled = !state.busy && state.batchFormat != format,
                                ) { Text(format.name) }
                            }
                            Button(onClick = model::registerBatch, enabled = !state.busy && state.batchInput.isNotBlank()) {
                                Text("일괄 등록")
                            }
                        }
                        if (state.batchFormat == OutputFormat.MP3) MusicToggle(state, model, reviews.size)
                    }
                }
            } else {
                item {
                    SingleLink(state, model, withNotificationPermission)
                    MusicToggle(state, model, reviews.size)
                }
            }
            state.message?.let { item { Text(it) } }
            state.error?.let { item { SelectionContainer { Text(it, color = MaterialTheme.colorScheme.error) } } }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("다운로드 대기열", style = MaterialTheme.typography.titleLarge)
                    if (mode?.mode == QueueMode.PAUSE_AFTER_CURRENT.name) {
                        Text("일시정지 예약 · 현재 작업이 끝나면 정지합니다.")
                    } else if (mode?.mode == QueueMode.PAUSED.name && queued) Text("일시정지")
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (mode?.mode == QueueMode.ACTIVE.name) {
                            OutlinedButton(onClick = { model.command(QueueCommand.PAUSE) }) { Text("대기열 일시정지") }
                        } else {
                            Button(
                                onClick = { withNotificationPermission { model.command(QueueCommand.RESUME) } },
                                enabled = queued || mode?.mode == QueueMode.PAUSE_AFTER_CURRENT.name,
                            ) { Text("대기열 재개") }
                        }
                        OutlinedButton(onClick = { confirmCancelAll = true }, enabled = queued || running != null) {
                            Text("전체 취소")
                        }
                    }
                    if (running != null) {
                        OutlinedButton(onClick = { model.command(QueueCommand.CANCEL_CURRENT, running.id) }) {
                            Text("현재 작업 취소")
                        }
                    }
                    if (tasks.isEmpty()) Text("등록된 작업이 없습니다.")
                }
            }
            items(tasks, key = { it.id }) { task ->
                QueueRow(task, progress?.takeIf { it.id == task.id }, mode?.mode, model, openFile)
            }
        }
    }
    if (confirmCancelAll) AlertDialog(
        onDismissRequest = { confirmCancelAll = false },
        title = { Text("현재 작업과 대기 작업을 취소할까요?") },
        text = { Text("완료된 파일은 보존됩니다.") },
        confirmButton = {
            TextButton(onClick = {
                confirmCancelAll = false
                model.command(QueueCommand.CANCEL_ALL)
            }) { Text("전체 취소") }
        },
        dismissButton = { TextButton(onClick = { confirmCancelAll = false }) { Text("닫기") } },
    )
}

@Composable
private fun SingleLink(
    state: DownloadScreenState,
    model: DownloadViewModel,
    withNotificationPermission: (() -> Unit) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = state.input, onValueChange = model::setInput, modifier = Modifier.fillMaxWidth(),
            enabled = !state.busy, label = { Text("YouTube 링크") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
        )
        Button(onClick = model::inspect, enabled = !state.busy && state.input.isNotBlank()) { Text("영상 정보 확인") }
        if (state.inspecting) {
            Text("영상 정보 확인 중")
            LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedButton(onClick = model::cancelInspection) { Text("조회 취소") }
        }
        state.info?.let { video ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(video.title, style = MaterialTheme.typography.titleLarge)
                    if (video.channel.isNotBlank()) Text(video.channel)
                    if (video.qualities.isNotEmpty()) {
                        QualitySelector(video.qualities, state.quality, !state.busy, model::setQuality)
                    }
                    OutputFormat.entries.forEach { format ->
                        val enabled = !state.busy && if (format == OutputFormat.MP4) state.quality != null else video.hasAudio
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = {
                                withNotificationPermission { model.download(format, start = true) }
                            }, enabled = enabled) { Text(format.name + " 저장") }
                            OutlinedButton(onClick = { model.download(format, start = false) }, enabled = enabled) {
                                Text(format.name + " 대기열에 추가")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QueueRow(task: DownloadTask, progress: RunningDownload?, mode: String?, model: DownloadViewModel, openFile: (SavedDownload) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(task.title ?: task.videoId, style = MaterialTheme.typography.titleMedium)
            val status = when (task.state) {
                TaskState.WAITING -> if (mode == QueueMode.ACTIVE.name) "대기 중" else "일시정지"
                TaskState.RUNNING -> progress?.status ?: "처리 중"
                TaskState.DONE -> "저장 완료"
                TaskState.CANCELLED -> "취소됨"
                TaskState.INTERRUPTED -> "중단됨"
                TaskState.TAG_REVIEW -> "태그 기록 실패 · 사용자 결정 대기"
                else -> "실패"
            }
            val quality = task.quality?.let { " " + it + "p" }.orEmpty()
            val percent = progress?.fraction?.let { " · " + (it * 100).toInt() + "%" }.orEmpty()
            val remaining = progress?.eta?.let { " · " + remainingTime(it) }.orEmpty()
            val speed = progress?.speed?.let { " · " + it }.orEmpty()
            Text((if (task.isLocal) "변환 · " else "") + task.format + quality + " · " + status + percent + speed + remaining)
            task.encoderLabel?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            if (task.state == TaskState.RUNNING) {
                val fraction = progress?.fraction
                if (fraction == null) LinearProgressIndicator(Modifier.fillMaxWidth())
                else LinearProgressIndicator(progress = { fraction }, modifier = Modifier.fillMaxWidth())
            }
            task.error?.let { SelectionContainer { Text(it) } }
            if (task.state == TaskState.TAG_REVIEW) {
                PendingMusicActions(task, model)
            }
            Row {
                task.savedUri()?.let { uri ->
                    TextButton(onClick = { openFile(SavedDownload(uri, OutputFormat.valueOf(task.format))) }) { Text("파일 열기") }
                }
                if (task.state == TaskState.WAITING) {
                    TextButton(onClick = { model.edit(task.id, QueueEdit.UP) }) { Text("위로") }
                    TextButton(onClick = { model.edit(task.id, QueueEdit.DOWN) }) { Text("아래로") }
                }
                if (task.state in listOf(TaskState.FAILED, TaskState.CANCELLED, TaskState.INTERRUPTED)) {
                    TextButton(onClick = { model.edit(task.id, QueueEdit.RETRY) }) { Text("재시도") }
                }
                if (task.state !in listOf(TaskState.RUNNING, TaskState.DONE, TaskState.TAG_REVIEW)) {
                    TextButton(onClick = { model.edit(task.id, QueueEdit.REMOVE) }) { Text("목록에서 제거") }
                }
            }
        }
    }
}

@Composable
private fun QualitySelector(qualities: List<Int>, quality: Int?, enabled: Boolean, onSelect: (Int) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { expanded = true }, enabled = enabled) { Text("화질 " + quality + "p") }
    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
        qualities.forEach { height ->
            DropdownMenuItem(text = { Text(height.toString() + "p") }, onClick = {
                expanded = false
                onSelect(height)
            })
        }
    }
}
