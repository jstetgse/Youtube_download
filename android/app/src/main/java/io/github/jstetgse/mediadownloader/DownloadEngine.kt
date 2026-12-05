package io.github.jstetgse.mediadownloader

import android.content.Context
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import org.json.JSONObject
import java.io.File

internal data class VideoInfo(
    val url: String,
    val title: String,
    val channel: String,
    val qualities: List<Int>,
    val hasAudio: Boolean,
)

internal enum class OutputFormat(val extension: String, val mimeType: String) {
    MP4("mp4", "video/mp4"), MP3("mp3", "audio/mpeg")
}

internal class DownloadEngine(private val context: Context) {
    private val youtube = YoutubeDL.getInstance()

    suspend fun inspect(url: String, id: String): VideoInfo = runInterruptible(Dispatchers.IO) {
        init()
        val request = request(url)
            .addOption("--skip-download")
            .addOption("--dump-single-json")
        val result = JSONObject(youtube.execute(request, id, false, null).out)
        val formats = result.getJSONArray("formats")
        val qualities = mutableSetOf<Int>()
        var hasAudio = false
        for (index in 0 until formats.length()) {
            val format = formats.getJSONObject(index)
            if (format.optString("acodec") !in setOf("", "none") && !format.optBoolean("has_drm")) {
                hasAudio = true
            }
            if (format.optString("ext") == "mp4" && format.optString("vcodec") !in setOf("", "none") &&
                !format.optBoolean("has_drm")
            ) {
                format.optInt("height").takeIf { it > 0 }?.let(qualities::add)
            }
        }
        VideoInfo(url, result.getString("title"), result.optString("channel"), qualities.sortedDescending(), hasAudio)
    }

    suspend fun download(
        video: VideoInfo,
        format: OutputFormat,
        quality: Int?,
        work: File,
        id: String,
        progress: (Float?) -> Unit,
    ): File = runInterruptible(Dispatchers.IO) {
        init()
        val request = request(video.url)
            .addOption("--newline")
            .addOption("--progress")
            .addOption("--no-mtime")
            .addOption("-o", File(work, "result.%(ext)s").absolutePath)
        when (format) {
            OutputFormat.MP4 -> {
                require(quality != null && quality in video.qualities)
                // Prefer separate streams. Accept a combined MP4 when available.
                request.addOption("-f", "bv[ext=mp4][height<=$quality]+ba[ext=m4a]/b[ext=mp4][height<=$quality]")
                    .addOption("--merge-output-format", "mp4")
            }
            OutputFormat.MP3 -> request.addOption("-f", "bestaudio/best")
                .addOption("-x")
                .addOption("--audio-format", "mp3")
                .addOption("--audio-quality", "0")
        }
        youtube.execute(request, id, false) { percent, _, line ->
            if (line.startsWith("[download]")) progress(percent.takeIf { it in 0f..100f })
            if (line.startsWith("[Merger]") || line.startsWith("[ExtractAudio]")) progress(null)
        }
        File(work, "result." + format.extension).also {
            check(it.isFile && it.length() > 0) { "변환된 파일을 찾을 수 없습니다." }
        }
    }

    private fun init() {
        youtube.init(context)
        FFmpeg.getInstance().init(context)
    }

    private fun request(url: String): YoutubeDLRequest = YoutubeDLRequest(url)
        .addOption("--ignore-config")
        .addOption("--no-playlist")
        .addOption("--socket-timeout", "15")
        .addOption("--retries", "1")
        .addOption("--extractor-retries", "1")
}
