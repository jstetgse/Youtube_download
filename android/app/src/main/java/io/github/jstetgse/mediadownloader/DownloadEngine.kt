package io.github.jstetgse.mediadownloader

import android.content.Context
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CancellationException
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

internal data class TransferProgress(
    val percent: Float?, val etaSeconds: Long?, val processing: Boolean = false, val bytesPerSecond: Long? = null,
)

internal class DownloadEngine(private val context: Context) {
    private val youtube = YoutubeDL.getInstance()
    private val lock = Mutex()
    private val bin = File(context.applicationInfo.nativeLibraryDir)
    private val base = File(context.noBackupFilesDir, "youtubedl-android")
    private val python = File(base, "packages/python/usr")
    private val ffmpeg = File(base, "packages/ffmpeg/usr")
    private val launcher = File(bin, "libqueueexec.so").absolutePath
    private val markerDirectory = File(context.cacheDir, "engine-process")
    private val bundledEngine = File(base, "yt-dlp/yt-dlp")
    private val engineDirectory = File(context.filesDir, "yt-dlp-versions")
    private val enginePrefs = context.getSharedPreferences("yt-dlp-versions", Context.MODE_PRIVATE)
    private var checkedEngine: String? = null

    fun activeVersion(): String = selectedVersion("active") ?: selectedVersion("previous") ?: "2026.11.23"

    fun lastEngineResult(): String? = enginePrefs.getString("result", null)

    private fun selectedVersion(slot: String): String? = enginePrefs.getString(slot, null)?.takeIf {
        engineTag.matches(it) && File(engineDirectory, it).isFile
    }

    private suspend fun activeEngine(): File {
        val active = enginePrefs.getString("active", null)
        if (active == null) return bundledEngine
        val candidate = selectedVersion("active")?.let { File(engineDirectory, it) }
        if (candidate != null && checkedEngine == active) return candidate
        try {
            check(candidate != null && runEngineCommand(candidate, listOf("--version")).trim() == active)
            checkedEngine = active
            return candidate
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            restorePreviousEngine()
            val restored = selectedVersion("active")?.let { File(engineDirectory, it) }
            if (restored != null) {
                try {
                    check(runEngineCommand(restored, listOf("--version")).trim() == restored.name)
                    checkedEngine = restored.name
                    return restored
                } catch (again: Exception) {
                    if (again is CancellationException) throw again
                    restorePreviousEngine()
                }
            }
            return bundledEngine
        }
    }

    suspend fun activateEngine(candidate: File, version: String) = lock.withLock {
        check(engineTag.matches(version) && compareVersion(version, activeVersion()) > 0)
        val previous = selectedVersion("active") ?: selectedVersion("previous")
        val reported = runEngineCommand(candidate, listOf("--version")).trim()
        check(reported == version) { "후보 엔진의 실제 버전이 일치하지 않습니다." }
        val publicFixture = "https://www.youtube.com/watch?v=lqiN98z6Dak"
        val report = runEngineCommand(candidate, listOf("--skip-download", "--dump-single-json", "--", publicFixture))
        check(JSONObject(report).optString("id") == "lqiN98z6Dak") { "후보 엔진에서 공개 영상 조회에 실패했습니다." }
        val directory = engineDirectory
        val installed = File(directory, version)
        withContext(Dispatchers.IO) {
            directory.mkdirs()
            android.system.Os.rename(candidate.absolutePath, installed.absolutePath)
            check(enginePrefs.edit().putString("previous", previous).putString("active", version)
                .putString("result", "yt-dlp " + version + " 검증 및 적용 완료").commit()) { "엔진 정보를 저장하지 못했습니다." }
            checkedEngine = version
            directory.listFiles()?.filter { it.name != version && it.name != previous }?.forEach { it.delete() }
        }
    }

    suspend fun rollbackEngine() = lock.withLock { restorePreviousEngine() }

    private suspend fun restorePreviousEngine() {
        val restored = selectedVersion("previous")
        withContext(Dispatchers.IO) {
            check(enginePrefs.edit().putString("active", restored).remove("previous")
                .putString("result", "이전 정상 엔진으로 복원했습니다.").commit())
        }
        checkedEngine = null
    }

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
        audioKbps: Int? = null,
        progress: (TransferProgress) -> Unit,
    ): File {
        val options = mutableListOf(
            "--newline", "--progress", "--continue", "--no-mtime",
            "--progress-template", "download:md-progress:%(progress._percent_str)s|%(progress.eta)s|%(progress.speed)s",
            "--print", "after_move:md-result:%(filepath)j",
            "-o", File(work, "result-%(format_id)s.%(ext)s").absolutePath,
        )
        when (format) {
            OutputFormat.MP4 -> {
                val height = quality?.let { "[height<=$it]" }.orEmpty()
                options += listOf("-f", "bv[ext=mp4]$height+ba[ext=m4a]/b[ext=mp4]$height", "--merge-output-format", "mp4")
            }
            OutputFormat.MP3 -> options += listOf("-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality",
                audioKbps?.let { it.toString() + "K" } ?: "0")
        }
        val path = AtomicReference<String?>()
        execute(video.url, options) { line ->
            when {
                line.startsWith("md-progress:") -> {
                    val values = line.removePrefix("md-progress:").split('|', limit = 3)
                    val percent = values[0].trim().removeSuffix("%").toFloatOrNull()?.takeIf { it in 0f..100f }
                    val eta = values.getOrNull(1)?.toLongOrNull()?.takeIf { it >= 0 }
                    val speed = values.getOrNull(2)?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 }?.toLong()
                    progress(TransferProgress(percent, eta, bytesPerSecond = speed))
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

    private fun engineArgs(engine: File) = listOf(
            File(bin, "libpython.so").absolutePath, engine.absolutePath,
            "--ignore-config", "--no-cache-dir", "--no-playlist", "--socket-timeout", "15",
            "--retries", "1", "--extractor-retries", "1",
            "--js-runtimes", "quickjs:" + File(bin, "libqjs.so").absolutePath,
            "--ffmpeg-location", File(bin, "libffmpeg.so").absolutePath,
        )

    private suspend fun execute(url: String, options: List<String>, onLine: ((String) -> Unit)? = null): String =
        lock.withLock { runEngineCommand(activeEngine(), options + listOf("--", url), onLine) }

    private suspend fun runEngineCommand(engine: File, args: List<String>, onLine: ((String) -> Unit)? = null): String =
        runNativeLocked(engineArgs(engine) + args, onLine)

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
        lock.withLock { runNativeLocked(args, onLine) }

    private suspend fun runNativeLocked(args: List<String>, onLine: ((String) -> Unit)?): String =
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
            if (status != 0) {
                if (errors.contains("No space left", ignoreCase = true)) throw InsufficientSpace()
                error("미디어 도구가 종료되었습니다. ($status) 입력 파일이나 연결을 확인하세요.")
            }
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
