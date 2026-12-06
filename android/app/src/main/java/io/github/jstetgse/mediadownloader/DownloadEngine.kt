package io.github.jstetgse.mediadownloader

import android.content.Context
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

internal data class VideoInfo(
    val url: String,
    val title: String,
    val channel: String,
    val qualities: List<Int>,
    val hasAudio: Boolean,
    val duration: Double = 0.0,
    val track: String? = null,
    val artist: String? = null,
    val album: String? = null,
    val thumbnails: List<MusicThumbnail> = emptyList(),
)

internal enum class OutputFormat(val extension: String, val mimeType: String) {
    MP4("mp4", "video/mp4"), MP3("mp3", "audio/mpeg")
}

internal data class TransferProgress(val percent: Float?, val etaSeconds: Long?, val processing: Boolean = false)

internal class DownloadEngine(private val context: Context) {
    private val youtube = YoutubeDL.getInstance()
    private val lock = Mutex()
    private val bin = File(context.applicationInfo.nativeLibraryDir)
    private val base = File(context.noBackupFilesDir, "youtubedl-android")
    private val python = File(base, "packages/python/usr")
    private val ffmpeg = File(base, "packages/ffmpeg/usr")
    private val launcher = File(bin, "libqueueexec.so").absolutePath
    private val markerDirectory = File(context.cacheDir, "engine-process")

    suspend fun inspect(url: String): VideoInfo {
        val result = JSONObject(execute(url, listOf("--skip-download", "--dump-single-json")))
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
        val thumbnails = result.optJSONArray("thumbnails").musicObjects().take(75).map {
            MusicThumbnail(it.optString("url"), it.optInt("width"), it.optInt("height"))
        }
        val credits = result.optJSONArray("artists")?.let { artists ->
            (0 until minOf(artists.length(), 20)).mapNotNull { (artists.opt(it) as? String)?.trim()?.takeIf(String::isNotBlank) }
                .joinToString(", ").take(256).takeIf(String::isNotEmpty)
        }
        return VideoInfo(url, result.getString("title"), result.optString("channel"), qualities.sortedDescending(), hasAudio,
            result.optDouble("duration", 0.0), result.musicText("track"), credits ?: result.musicText("artist"),
            result.musicText("album"), thumbnails)
    }

    suspend fun download(
        video: VideoInfo,
        format: OutputFormat,
        quality: Int?,
        work: File,
        progress: (TransferProgress) -> Unit,
    ): File {
        val options = mutableListOf(
            "--newline", "--progress", "--continue", "--no-mtime",
            "--progress-template", "download:md-progress:%(progress._percent_str)s|%(progress.eta)s",
            "--print", "after_move:md-result:%(filepath)j",
            "-o", File(work, "result-%(format_id)s.%(ext)s").absolutePath,
        )
        when (format) {
            OutputFormat.MP4 -> {
                val height = quality?.let { "[height<=$it]" }.orEmpty()
                options += listOf("-f", "bv[ext=mp4]$height+ba[ext=m4a]/b[ext=mp4]$height", "--merge-output-format", "mp4")
            }
            OutputFormat.MP3 -> options += listOf("-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "0")
        }
        val path = AtomicReference<String?>()
        execute(video.url, options) { line ->
            when {
                line.startsWith("md-progress:") -> {
                    val values = line.removePrefix("md-progress:").split('|', limit = 2)
                    val percent = values[0].trim().removeSuffix("%").toFloatOrNull()?.takeIf { it in 0f..100f }
                    val eta = values.getOrNull(1)?.toLongOrNull()?.takeIf { it >= 0 }
                    progress(TransferProgress(percent, eta))
                }
                line.startsWith("[Merger]") || line.startsWith("[ExtractAudio]") ->
                    progress(TransferProgress(null, null, processing = true))
                line.startsWith("md-result:") -> path.set(runCatching {
                    JSONTokener(line.removePrefix("md-result:")).nextValue() as String
                }.getOrNull())
            }
        }
        return File(checkNotNull(path.get()) { "변환된 파일 경로를 찾을 수 없습니다." }).canonicalFile.also {
            check(it.parentFile == work.canonicalFile && it.extension == format.extension && it.isFile &&
                it.length() > 0
            ) { "변환된 파일을 찾을 수 없습니다." }
        }
    }

    private suspend fun execute(url: String, options: List<String>, onLine: ((String) -> Unit)? = null): String =
        executeNative(listOf(
            File(bin, "libpython.so").absolutePath, File(base, "yt-dlp/yt-dlp").absolutePath,
            "--ignore-config", "--no-cache-dir", "--no-playlist", "--socket-timeout", "15",
            "--retries", "1", "--extractor-retries", "1",
            "--js-runtimes", "quickjs:" + File(bin, "libqjs.so").absolutePath,
            "--ffmpeg-location", File(bin, "libffmpeg.so").absolutePath,
        ) + options + listOf("--", url), onLine)

    suspend fun probe(options: List<String>, onLine: ((String) -> Unit)? = null): String =
        executeNative(listOf(File(bin, "libffprobe.so").absolutePath) + options, onLine)

    suspend fun ffmpeg(options: List<String>, onLine: ((String) -> Unit)? = null): String =
        executeNative(listOf(File(bin, "libffmpeg.so").absolutePath, "-nostdin") + options, onLine)

    suspend fun coverSection(video: VideoInfo, seconds: Double, output: File) {
        execute(video.url, listOf("-f", "bv[ext=mp4][height<=720]/b[ext=mp4][height<=720]",
            "--download-sections", "*${seconds.toInt()}-${seconds.toInt() + 2}", "--max-filesize", "8M",
            "--downloader-args", "ffmpeg:-fs 8388608", "--no-mtime", "-o", output.absolutePath)) { }
        check(output.isFile && output.length() in 1..8L * 1024 * 1024) { "영상 구간을 가져오지 못했습니다." }
    }

    private suspend fun executeNative(args: List<String>, onLine: ((String) -> Unit)?): String =
        lock.withLock {
            runInterruptible(Dispatchers.IO) {
                youtube.init(context)
                FFmpeg.getInstance().init(context)
                markerDirectory.mkdirs()
                val marker = File.createTempFile("process-", ".pid", markerDirectory)
                try {
                    val command = listOf(launcher, marker.absolutePath) + args
                    val builder = ProcessBuilder(command)
                    builder.environment().apply {
                        put("PYTHONHOME", python.absolutePath)
                        put("HOME", python.absolutePath)
                        put("SSL_CERT_FILE", File(python, "etc/tls/cert.pem").absolutePath)
                        put("LD_LIBRARY_PATH", File(python, "lib").absolutePath + ":" + File(ffmpeg, "lib").absolutePath)
                        put("TMPDIR", context.cacheDir.absolutePath)
                        put("PATH", get("PATH").orEmpty() + ":" + bin.absolutePath)
                    }
                    runProcess(builder, marker, onLine)
                } finally {
                    marker.delete()
                }
            }
        }

    private fun runProcess(builder: ProcessBuilder, marker: File, onLine: ((String) -> Unit)?): String {
        val process = builder.start()
        val output = StringBuilder()
        val errors = StringBuilder()
        val pipeError = AtomicReference<Exception?>()
        val stdout = thread(isDaemon = true, name = "media-output") {
            try {
                process.inputStream.bufferedReader().useLines { lines ->
                    lines.forEach { line ->
                        if (onLine != null) onLine(line)
                        else {
                            check(output.length + line.length < 16 * 1024 * 1024) { "분석 결과가 너무 큽니다." }
                            output.appendLine(line)
                        }
                    }
                }
            } catch (exception: Exception) {
                pipeError.compareAndSet(null, exception)
            }
        }
        val stderr = thread(isDaemon = true, name = "media-errors") {
            try {
                process.errorStream.bufferedReader().useLines { lines ->
                    lines.forEach { line ->
                        errors.appendLine(line)
                        if (errors.length > 8192) errors.delete(0, errors.length - 8192)
                    }
                }
            } catch (exception: Exception) {
                pipeError.compareAndSet(null, exception)
            }
        }
        try {
            val status = process.waitFor()
            stdout.join()
            stderr.join()
            check(status == 0) { errors.toString().trim().ifBlank { "미디어 도구가 종료되었습니다. ($status)" } }
            pipeError.get()?.let { throw it }
            return output.toString()
        } finally {
            if (process.isAlive) {
                for (attempt in 0 until 20) {
                    if (marker.length() > 0L || !process.isAlive) break
                    Thread.sleep(10)
                }
                ProcessBuilder(launcher, "--stop", marker.absolutePath).start().waitFor(1, TimeUnit.SECONDS)
                if (!process.waitFor(2, TimeUnit.SECONDS)) process.destroyForcibly()
            }
        }
    }
}
