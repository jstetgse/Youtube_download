package io.github.jstetgse.mediadownloader

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.TextButton
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.material.Button
import androidx.compose.material.Checkbox
import androidx.compose.material.LinearProgressIndicator
import androidx.compose.material.MaterialTheme
import androidx.compose.material.OutlinedButton
import androidx.compose.material.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.util.Locale

@Composable
internal fun ConverterPanel(
    state: DownloadScreenState, model: DownloadViewModel, allowNotice: (() -> Unit) -> Unit, pickLocal: () -> Unit,
) {
    val options = state.localOptions
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (state.localSource == null) {
            Column(Modifier.fillMaxWidth().padding(vertical = 36.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                ClassicIcon(R.drawable.classic_folder)
                Text("MP4, MKV, WebM · MP3, WAV, FLAC 등", style = MaterialTheme.typography.body2, color = classicSecondary())
                Button(onClick = pickLocal, enabled = !state.busy) { Text("미디어 파일 선택") }
            }
        }
        if (state.inspecting) {
            Text("원본을 읽고 분석 중")
            LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedButton(onClick = model::cancelInspection) { Text("분석 취소") }
        }
        val selection = state.localSource ?: return@Column
        val info = selection.info
        val video = info.video
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            ClassicThumbnail(mediaSize(video == null), file = selection.uri, audio = video == null)
            Column(Modifier.weight(1f)) {
                ClassicTextLine(selection.name, listOfNotNull(video?.let { "${it.width} × ${it.height}" },
                    mediaTime(info.duration)).joinToString(" · "))
            }
            TextButton(onClick = pickLocal, enabled = !state.busy) { Text("파일 변경") }
        }
        if (video != null) {
            val orientation = if (video.rotation != 0) " · 회전 " + video.rotation + "°" else ""
            val size = video.width.toString() + " × " + video.height
            val fps = if (video.fps.isFinite()) String.format(Locale.ROOT, "%.2f fps", video.fps) else "FPS 미상"
            val bitrate = if (video.bitrate > 0) " · " + video.bitrate / 1000 + " kbps" else ""
            val kind = when (video.transfer) {
                "smpte2084" -> " · HDR10/PQ"
                "arib-std-b67" -> " · HLG"
                else -> ""
            }
            Text(video.codec + " · " + size + " · " + fps + kind + orientation + bitrate,
                style = MaterialTheme.typography.body2, color = classicSecondary())
        }
        info.audio?.let { Text("오디오 · " + it.codec + if (it.bitrate > 0) " · " + it.bitrate / 1000 + " kbps" else "",
            style = MaterialTheme.typography.body2, color = classicSecondary()) }
        if (info.hdr.dynamic.isNotEmpty()) Text(info.hdr.dynamic.joinToString("·") + " 보존은 지원 범위 밖입니다.")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ClassicOption("MP4", state.localFormat == OutputFormat.MP4, !state.busy && video != null) { model.setLocalFormat(OutputFormat.MP4) }
            ClassicOption("MP3", state.localFormat == OutputFormat.MP3, !state.busy && info.audio != null) { model.setLocalFormat(OutputFormat.MP3) }
        }
        var advanced by rememberSaveable { mutableStateOf(false) }
        if (state.localFormat == OutputFormat.MP4) {
            Choice("영상 모드", options.mode.label,
                VideoMode.entries.filter { it != VideoMode.HDR || video?.hdr == true }, VideoMode::label, !state.busy) {
                model.setLocalOptions(options.copy(mode = it, height = null, fps = null, videoKbps = null,
                    allowSdr = false, allowDynamicLoss = false))
            }
            if (options.mode != VideoMode.COPY) {
                Choice("해상도", options.height?.let { it.toString() + "p" } ?: "원본",
                    listOf(null, 1080, 720, 480, 360), { it?.let { value -> value.toString() + "p" } ?: "원본" }, !state.busy) {
                    model.setLocalOptions(options.copy(height = it))
                }
                ClassicPreference(if (advanced) "고급 옵션 접기" else "고급 옵션") { advanced = !advanced }
                if (advanced) {
                Choice("프레임레이트", options.fps?.let { it.toString() + " fps" } ?: "원본 타이밍",
                    listOf(null, 24, 25, 30, 50, 60), { it?.let { value -> value.toString() + " fps" } ?: "원본 타이밍" }, !state.busy) {
                    model.setLocalOptions(options.copy(fps = it))
                }
                Choice("영상 비트레이트", options.videoKbps?.let { it.toString() + " kbps" } ?: "자동",
                    listOf(null, 2000, 5000, 10000, 20000, 40000),
                    { it?.let { value -> value.toString() + " kbps" } ?: "자동" }, !state.busy) {
                    model.setLocalOptions(options.copy(videoKbps = it))
                }
                CheckOption("가능할 때 하드웨어 인코딩", options.hardware, !state.busy) {
                    model.setLocalOptions(options.copy(hardware = it))
                }
            }
            }
            if (info.isHdr && options.mode == VideoMode.COMPATIBLE) {
                CheckOption("HDR→BT.709 SDR 변환에 동의", options.allowSdr, !state.busy) {
                    model.setLocalOptions(options.copy(allowSdr = it))
                }
                CheckOption("동적 HDR 정보가 있으면 제거하는 데 동의", options.allowDynamicLoss, !state.busy) {
                    model.setLocalOptions(options.copy(allowDynamicLoss = it))
                }
            }
        }
        if (info.audio != null) {
            Choice("오디오 비트레이트", options.audioKbps?.let { it.toString() + " kbps" } ?: "자동",
                listOf(null, 128, 192, 256, 320), { it?.let { value -> value.toString() + " kbps" } ?: "자동" }, !state.busy) {
                model.setLocalOptions(options.copy(audioKbps = it))
            }
        }
        val unavailable = remember(info, state.localFormat, options) {
            runCatching { conversionPlan(info, state.localFormat, options) }.exceptionOrNull()?.message
        }
        unavailable?.let { Text(it, color = MaterialTheme.colors.error) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { allowNotice { model.registerConversion(start = true) } },
                enabled = !state.busy && unavailable == null) { Text("변환 시작") }
            TextButton(onClick = { model.registerConversion(start = false) },
                enabled = !state.busy && unavailable == null) { Text("변환 대기열에 추가") }
        }
    }
}

@Composable
private fun CheckOption(label: String, value: Boolean, enabled: Boolean, changed: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = value, enabled = enabled, onCheckedChange = changed)
        Text(label)
    }
}

@Composable
private fun <T> Choice(title: String, selected: String, items: List<T>, label: (T) -> String, enabled: Boolean, onSelected: (T) -> Unit) {
    ClassicChoice(title, selected, items, label, enabled, select = onSelected)
}
