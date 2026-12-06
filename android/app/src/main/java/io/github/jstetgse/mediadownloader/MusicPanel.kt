package io.github.jstetgse.mediadownloader

import android.text.format.Formatter
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.material.AlertDialog
import androidx.compose.material.Checkbox
import androidx.compose.material.Text
import androidx.compose.material.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext

@Composable
internal fun MusicToggle(state: DownloadScreenState, model: DownloadViewModel, draftCount: Int) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(state.autoMusic, model::setAutoMusic, enabled = !state.busy)
        Text("MP3 음악 정보 자동 태깅")
    }
    if (draftCount > 0) {
        TextButton(onClick = model::openMusicReviews, enabled = !state.busy) { Text("음악 검토 초안 " + draftCount + "곡") }
    }
}

@Composable
internal fun PendingMusicActions(task: DownloadTask, model: DownloadViewModel) {
    val context = LocalContext.current
    var dialog by remember(task.id) { mutableStateOf(false) }
    var remove by remember(task.id) { mutableStateOf(false) }
    Text("원본 MP3 보존 · " + Formatter.formatFileSize(context, task.musicOriginalBytes ?: 0))
    Row {
        TextButton(onClick = { dialog = true }) { Text("저장 방법 선택") }
        TextButton(onClick = { remove = true }) { Text("보존 파일 삭제") }
    }
    if (dialog) AlertDialog(onDismissRequest = { dialog = false }, title = { Text("음악 태그 기록 실패") },
        text = { Text("다운로드한 MP3가 보존되었습니다. 태그 기록을 다시 시도하거나 원본을 저장할 수 있습니다.") },
        confirmButton = {
            Column {
                TextButton(onClick = { dialog = false; model.decideMusicTask(task.id, false) }) { Text("태깅 재시도") }
                TextButton(onClick = { dialog = false; model.decideMusicTask(task.id, true) }) { Text("태그 없이 원본 저장") }
            }
        }, dismissButton = { TextButton(onClick = { dialog = false }) { Text("나중에 결정하기") } })
    if (remove) AlertDialog(onDismissRequest = { remove = false }, title = { Text("보존한 MP3를 삭제할까요?") },
        text = { Text("원본 MP3와 이 작업의 확정 태그 및 커버를 삭제합니다.") }, confirmButton = {
            TextButton(onClick = { remove = false; model.edit(task.id, QueueEdit.REMOVE) }) { Text("삭제") }
        }, dismissButton = { TextButton(onClick = { remove = false }) { Text("닫기") } })
}
