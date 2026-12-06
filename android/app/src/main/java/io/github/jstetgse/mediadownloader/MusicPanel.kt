package io.github.jstetgse.mediadownloader

import android.graphics.Bitmap
import android.text.format.Formatter
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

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
internal fun MusicReviewPanel(
    state: DownloadScreenState,
    reviews: List<MusicReview>,
    model: DownloadViewModel,
    chooseImage: () -> Unit,
    saveArtist: () -> Unit,
    permission: (() -> Unit) -> Unit,
) {
    val confirmed = reviews.count { it.confirmed }
    val row = reviews.firstOrNull { it.id == state.musicId }
    val context = LocalContext.current
    val totalBytes by produceState(0L, reviews) {
        value = reviews.sumOf { model.artwork.reviewSize(it.id) }
    }
    val enabled = !state.busy
    var pickTrack by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("음악 정보 검토", style = MaterialTheme.typography.titleLarge)
        Text(confirmed.toString() + " / " + reviews.size + "곡 확정 · 초안 " + Formatter.formatFileSize(context, totalBytes))
        Text("검색 시 곡명, 아티스트와 재생 시간을 MusicBrainz로 보냅니다.", style = MaterialTheme.typography.bodySmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = model::closeMusicReviews) { Text("검토 닫기") }
            if (state.inspecting) TextButton(onClick = model::cancelInspection) { Text("검색 취소") }
        }
        if (state.inspecting) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (reviews.isEmpty()) Text("저장된 검토 초안이 없습니다.")
        if (reviews.isNotEmpty()) {
            OutlinedButton(onClick = { pickTrack = true }, enabled = enabled) {
                Text(row?.title ?: row?.url?.substringAfter("?v=") ?: "검토할 곡 선택")
            }
            DropdownMenu(expanded = pickTrack, onDismissRequest = { pickTrack = false }) {
                for (draft in reviews) {
                    val label = draft.title ?: draft.url.substringAfter("?v=")
                    DropdownMenuItem(text = { Text(label + if (draft.confirmed) " · 확정" else " · 검토 필요") }, onClick = {
                        pickTrack = false
                        model.selectMusicReview(draft.id)
                    })
                }
            }
        }
        Button(onClick = { permission(model::registerConfirmedMusic) }, enabled = enabled && confirmed > 0) {
            Text("확정한 " + confirmed + "곡 대기열에 등록")
        }
        if (row != null) MusicEditor(state, row, model, chooseImage, saveArtist)
    }
}

@Composable
private fun MusicEditor(state: DownloadScreenState, review: MusicReview, model: DownloadViewModel, chooseImage: () -> Unit,
    saveArtist: () -> Unit) {
    val details = state.musicDetails
    val enabled = !state.busy
    val context = LocalContext.current
    var chooseEdition by remember(review.id) { mutableStateOf(false) }
    var confirmDelete by remember(review.id) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (review.confirmed) {
            if (details.untagged) "확정 · 태그 없이 저장" else "확정 완료"
        } else "검토 필요")
        state.musicResult?.status?.let { Text(it) }
        Text("이 초안 " + Formatter.formatFileSize(context, state.musicBytes), style = MaterialTheme.typography.bodySmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { model.searchMusic(review.id) }, enabled = enabled && !review.confirmed) { Text("음악 검색") }
            OutlinedButton(onClick = { chooseEdition = true },
                enabled = enabled && state.musicResult?.editions?.isNotEmpty() == true) { Text("앨범 판본 선택") }
        }
        DropdownMenu(chooseEdition, { chooseEdition = false }) {
            DropdownMenuItem(text = { Text("앨범 정보 제외") }, onClick = {
                chooseEdition = false
                model.noMusicEdition()
            })
            for (edition in state.musicResult?.editions.orEmpty()) {
                DropdownMenuItem(text = { Text(edition.label + if (edition.id == details.edition) " · 선택됨" else "") }, onClick = {
                    chooseEdition = false
                    model.searchMusic(review.id, edition.id)
                })
            }
        }
        for ((key, label) in musicTagLabels) {
            OutlinedTextField(details.tags[key].orEmpty(), { model.editMusicTag(key, it) }, Modifier.fillMaxWidth(),
                label = { Text(label) }, enabled = enabled, singleLine = true)
        }
        MusicCoverEditor(review.id, details, enabled, model, chooseImage)
        if (details.artistId != null) {
            OutlinedButton(onClick = saveArtist, enabled = enabled) { Text("아티스트 사진과 출처 저장") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { model.confirmMusic() }, enabled = enabled) { Text("이 곡 확정") }
            OutlinedButton(onClick = { model.confirmMusic(true) }, enabled = enabled) { Text("태그 없이 확정") }
        }
        TextButton(onClick = { confirmDelete = true }, enabled = enabled) { Text("초안과 이미지 삭제") }
    }
    if (confirmDelete) AlertDialog(onDismissRequest = { confirmDelete = false }, title = { Text("검토 초안을 삭제할까요?") },
        text = { Text("이 곡의 임시 태그 정보와 이미지를 삭제합니다.") }, confirmButton = {
            TextButton(onClick = { confirmDelete = false; model.removeMusicReview(review.id) }) { Text("삭제") }
        }, dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("닫기") } })
}

@Composable
private fun MusicCoverEditor(id: String, details: MusicDetails, enabled: Boolean, model: DownloadViewModel, chooseImage: () -> Unit) {
    var manual by remember(id, details.cover?.original) { mutableStateOf(false) }
    var original by remember(id) { mutableStateOf(false) }
    Text("앨범 커버", style = MaterialTheme.typography.titleMedium)
    details.cover?.let { cover ->
        val key = if (original) cover.original else cover.output
        val bitmap by produceState<Bitmap?>(null, id, key) { value = optional { model.artwork.preview(id, key) } }
        Text(cover.source + " · " + cover.width + " × " + cover.height + if (original) " · 원본" else " · 결과")
        bitmap?.let { image ->
            Image(image.asImageBitmap(), if (original) "원본 커버" else "편집 결과 커버",
                Modifier.fillMaxWidth().heightIn(max = 260.dp), contentScale = ContentScale.Fit)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = { original = !original }) { Text(if (original) "편집 결과 보기" else "원본 보기") }
            TextButton(onClick = { manual = true }, enabled = enabled) { Text("수동 크롭") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = { model.cropMusicCover("auto") }, enabled = enabled) { Text("자동 여백 제거") }
            TextButton(onClick = { model.cropMusicCover("original") }, enabled = enabled) { Text("원본으로 복원") }
            TextButton(onClick = { model.cropMusicCover("square") }, enabled = enabled) { Text("정사각형") }
        }
        if (manual) {
            ManualCoverDialog(id, cover, model, { manual = false }) { window ->
                manual = false
                original = false
                model.cropMusicCover("manual", window)
            }
        }
    } ?: Text(if (details.coverDisabled) "커버 제외" else "선택된 커버 없음")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = chooseImage, enabled = enabled) { Text("사용자 이미지") }
        OutlinedButton(onClick = model::noMusicCover, enabled = enabled) { Text("커버 제외") }
    }
    if (details.edition != null) OutlinedButton(onClick = { model.chooseMusicCover("archive") }, enabled = enabled) {
        Text("정식 앨범 커버")
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(details.allowFallback, model::allowCoverFallback, enabled = enabled)
        Text("썸네일 및 영상 프레임 대체 허용")
    }
    if (details.allowFallback) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TextButton(onClick = { model.chooseMusicCover("youtube") }, enabled = enabled) { Text("썸네일 가져오기") }
        TextButton(onClick = { model.chooseMusicCover("frame") }, enabled = enabled) { Text("영상 프레임 추출") }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ManualCoverDialog(id: String, cover: MusicCover, model: DownloadViewModel, close: () -> Unit,
    apply: (CoverWindow) -> Unit) {
    val bitmap by produceState<Bitmap?>(null, id, cover.original) {
        value = optional { model.artwork.preview(id, cover.original) }
    }
    var x by remember { mutableStateOf(0f..1f) }
    var y by remember { mutableStateOf(0f..1f) }
    AlertDialog(onDismissRequest = close, title = { Text("커버 영역 선택") }, text = {
        Column {
            bitmap?.let { image ->
                val ratio = image.width.toFloat() / image.height
                val color = MaterialTheme.colorScheme.primary
                androidx.compose.foundation.layout.Box(Modifier.fillMaxWidth().aspectRatio(ratio)) {
                    Image(image.asImageBitmap(), "크롭 원본", Modifier.matchParentSize(), contentScale = ContentScale.FillBounds)
                    Canvas(Modifier.matchParentSize()) {
                        drawRect(color, Offset(size.width * x.start, size.height * y.start),
                            Size(size.width * (x.endInclusive - x.start), size.height * (y.endInclusive - y.start)), style = Stroke(4f))
                    }
                }
            }
            Text("좌우 범위")
            RangeSlider(x, { x = it })
            Text("상하 범위")
            RangeSlider(y, { y = it })
        }
    }, confirmButton = {
        TextButton(enabled = bitmap != null && x.endInclusive - x.start > .01f && y.endInclusive - y.start > .01f,
            onClick = { apply(CoverWindow(x.start, y.start, x.endInclusive, y.endInclusive)) }) { Text("크롭 적용") }
    }, dismissButton = { TextButton(onClick = close) { Text("닫기") } })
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
