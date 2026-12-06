package io.github.jstetgse.mediadownloader

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.StatFs
import android.provider.OpenableColumns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

internal enum class VideoMode(val label: String) {
    COPY("원본 스트림 복사"), HDR("HDR 유지 재인코딩"), COMPATIBLE("호환성 우선 · SDR")
}

internal data class LocalOptions(
    val mode: VideoMode = VideoMode.COPY,
    val height: Int? = null,
    val fps: Int? = null,
    val videoKbps: Int? = null,
    val audioKbps: Int? = null,
    val hardware: Boolean = true,
    val allowSdr: Boolean = false,
    val allowDynamicLoss: Boolean = false,
) {
    fun encode(): String = JSONObject().apply {
        put("mode", mode.name)
        height?.let { put("height", it) }
        fps?.let { put("fps", it) }
        videoKbps?.let { put("videoKbps", it) }
        audioKbps?.let { put("audioKbps", it) }
        put("hardware", hardware)
        put("allowSdr", allowSdr)
        put("allowDynamicLoss", allowDynamicLoss)
    }.toString()

    companion object {
        fun decode(value: String): LocalOptions = JSONObject(value).run {
            LocalOptions(
                VideoMode.valueOf(getString("mode")), optInt("height").takeIf { it in 2..2160 },
                optInt("fps").takeIf { it in 1..120 }, optInt("videoKbps").takeIf { it in 100..120000 },
                optInt("audioKbps").takeIf { it in listOf(128, 192, 256, 320) },
                optBoolean("hardware", true), optBoolean("allowSdr"), optBoolean("allowDynamicLoss"),
            )
        }
    }
}

internal data class MediaTrack(
    val index: Int,
    val codec: String,
    val width: Int,
    val height: Int,
    val sar: Double,
    val fps: Double,
    val bitrate: Long,
    val start: Double?,
    val duration: Double?,
    val rotation: Int,
    val pixFmt: String,
    val bits: Int,
    val primaries: String,
    val transfer: String,
    val matrix: String,
    val range: String,
) {
    val hdr: Boolean get() = transfer == "smpte2084" || transfer == "arib-std-b67"
    val displayHeight: Int get() = if (rotation % 180 != 0) width else height
    val displayRatio: Double get() = if (rotation % 180 != 0) height / (width * sar) else (width * sar) / height
}

internal data class HdrDetails(
    val mastering: String? = null,
    val light: String? = null,
    val dynamic: Set<String> = emptySet(),
)

internal data class LocalInfo(
    val duration: Double,
    val video: MediaTrack?,
    val audio: MediaTrack?,
    val hdr: HdrDetails,
) {
    val isHdr: Boolean get() = video?.hdr == true || hdr.dynamic.isNotEmpty() || hdr.mastering != null || hdr.light != null
}

internal data class LocalSelection(val uri: Uri, val name: String, val info: LocalInfo)

internal const val mediaDemuxers =
    "mov,matroska,webm,mp3,wav,flac,ogg,aac,mpegts,avi,flv,asf,ac3,eac3,mpeg,m4v,hevc,h264,mp4,m4a,3gp,3g2,mj2"

internal fun fraction(value: String): Double {
    val parts = value.split('/', ':', limit = 2)
    val numerator = parts[0].toDoubleOrNull() ?: return Double.NaN
    return if (parts.size == 1) numerator else numerator / (parts[1].toDoubleOrNull() ?: Double.NaN)
}

internal class LocalSources(private val context: Context, private val probe: LocalProbe) {
    private val resolver = context.contentResolver

    suspend fun inspect(uri: Uri): LocalSelection {
        require(uri.scheme == ContentResolver.SCHEME_CONTENT) { "시스템 파일 선택기로 파일을 선택하세요." }
        val name = withContext(Dispatchers.IO) {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            } ?: "미디어"
        }
        val temp = withContext(Dispatchers.IO) { File.createTempFile("media-preview-", ".bin", context.cacheDir) }
        try {
            copy(uri, temp)
            return LocalSelection(uri, name, probe.read(temp, scanDynamic = false))
        } finally {
            temp.delete()
        }
    }

    suspend fun snapshot(uri: Uri, work: File): File {
        require(uri.scheme == ContentResolver.SCHEME_CONTENT)
        val file = File(work, "local-input.bin")
        if (file.isFile) return file
        val partial = File(work, "local-input.partial")
        copy(uri, partial)
        check(partial.renameTo(file)) { "읽기 전용 원본의 임시 사본을 저장하지 못했습니다." }
        return file
    }

    private suspend fun copy(uri: Uri, target: File) = withContext(Dispatchers.IO) {
        val descriptor = try { resolver.openAssetFileDescriptor(uri, "r") } catch (error: SecurityException) {
            throw IllegalStateException("원본 파일 접근 권한이 없습니다. 파일을 다시 선택하세요.", error)
        } ?: error("원본 파일을 열 수 없습니다. 파일을 다시 선택하세요.")
        try {
            descriptor.use { asset ->
                val expected = asset.length
                if (expected > 0) checkSpace(target.parentFile!!, expected)
                val buffer = ByteArray(256 * 1024)
                var lastCheck = 0L
                var bytes = 0L
                asset.createInputStream().use { input ->
                    target.outputStream().use { output ->
                        while (true) {
                            coroutineContext.ensureActive()
                            val length = input.read(buffer)
                            if (length < 0) break
                            if (bytes == 0L || bytes - lastCheck >= 32L * 1024 * 1024) {
                                checkSpace(target.parentFile!!, length.toLong())
                                lastCheck = bytes
                            }
                            output.write(buffer, 0, length)
                            bytes += length
                        }
                        output.fd.sync()
                    }
                }
                check(bytes > 0L && (expected < 0L || bytes == expected)) { "원본 파일을 끝까지 읽지 못했습니다." }
            }
        } catch (error: Exception) {
            target.delete()
            throw error
        }
    }
}

internal fun checkSpace(directory: File, bytes: Long) {
    val available = StatFs(directory.absolutePath).availableBytes
    val reserve = 16L * 1024 * 1024
    if (available <= reserve || bytes > available - reserve) throw InsufficientSpace()
}

internal suspend fun stageLocalResult(source: File, ready: File) = withContext(Dispatchers.IO) {
    RandomAccessFile(source, "rw").use { it.fd.sync() }
    coroutineContext.ensureActive()
    check(source.renameTo(ready)) { "검증한 변환 결과를 보존하지 못했습니다." }
}

internal fun near(a: Double, b: Double, tolerance: Double) =
    a.isFinite() && b.isFinite() && abs(a - b) <= tolerance

internal fun outputHeight(video: MediaTrack, requested: Int?): Int = requested?.let {
    (minOf(it, video.displayHeight) / 2 * 2).coerceAtLeast(2)
} ?: video.displayHeight

internal fun syncTolerance(video: MediaTrack): Double =
    if (video.fps.isFinite() && video.fps > 0) max(0.12, 2.0 / video.fps) else 0.15

internal fun scaled(value: String, unit: Double): Int = (fraction(value) * unit).roundToInt()
