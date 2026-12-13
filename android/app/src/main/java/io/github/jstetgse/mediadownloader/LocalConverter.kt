package io.github.jstetgse.mediadownloader

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.PowerManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToLong

internal data class ConversionProgress(
    val status: String,
    val fraction: Float? = null,
    val eta: Long? = null,
    val speed: String? = null,
)

internal data class ConversionPlan(val copyVideo: Boolean, val copyAudio: Boolean, val keepHdr: Boolean, val toneMap: Boolean)
internal class DeviceTooHot : Exception("기기가 과열 상태입니다. 식힌 뒤 대기열을 재개하세요.")

private val mp4Video = setOf("h264", "hevc", "av1", "vp9", "mpeg4", "mpeg2video", "mjpeg")
private val mp4Audio = setOf("aac", "alac", "mp3", "opus", "ac3", "eac3")

internal fun conversionPlan(info: LocalInfo, format: OutputFormat, options: LocalOptions): ConversionPlan {
    val audio = info.audio
    if (format == OutputFormat.MP3) {
        check(audio != null) { "원본에 오디오 트랙이 없습니다." }
        val bitrate = options.audioKbps
        return ConversionPlan(false, audio.codec == "mp3" &&
            (bitrate == null || abs(audio.bitrate - bitrate * 1000L) <= 1500), false, false)
    }
    val video = checkNotNull(info.video) { "원본에 영상 트랙이 없습니다." }
    val compatible = options.mode == VideoMode.COMPATIBLE
    val edits = (options.height != null && outputHeight(video, options.height) != video.displayHeight) ||
        (options.fps != null && !near(video.fps, options.fps.toDouble(), 0.001)) ||
        options.videoKbps != null
    check(options.mode != VideoMode.COPY || !edits) { "영상 설정을 바꾸려면 재인코딩 모드를 선택하세요." }
    check(options.mode != VideoMode.HDR || video.hdr) { "HDR10 또는 HLG 영상을 선택하세요." }
    check(info.hdr.dynamic.isEmpty() || (compatible && options.allowDynamicLoss)) {
        info.hdr.dynamic.joinToString("·") + " 동적 HDR은 보존할 수 없습니다. SDR 변환에서 제거에 동의해야 합니다."
    }
    check(!info.isHdr || !compatible || options.allowSdr) { "HDR→SDR 변환에 동의해야 합니다." }
    check(!info.isHdr || !compatible || video.hdr) { "이 동적 HDR 영상에서 안전한 SDR 변환을 위한 기본 색상 정보를 확인하지 못했습니다." }
    if (video.hdr && (compatible || edits)) {
        check(video.primaries == "bt2020" && video.matrix in setOf("bt2020nc", "bt2020c") &&
            video.range in setOf("tv", "pc") && video.bits >= 10
        ) { "원본 HDR의 10비트 색상 정보와 범위를 확인할 수 없습니다." }
    }
    val copyVideo = if (compatible) !edits && !info.isHdr && video.codec == "h264" && video.pixFmt == "yuv420p"
    else !edits && video.codec in mp4Video
    check(compatible || copyVideo || options.mode == VideoMode.HDR) {
        "원본 영상 코덱을 MP4에 보존할 수 없습니다. 호환성 모드를 선택하세요."
    }
    val copyAudio = audio != null && options.audioKbps == null &&
        (if (compatible) audio.codec == "aac" else audio.codec in mp4Audio)
    return ConversionPlan(copyVideo, copyAudio, info.isHdr && !compatible, compatible && video.hdr)
}

internal class LocalConverter(
    private val context: Context,
    private val tools: DownloadEngine,
    private val hardware: HardwareEncoding = LocalHardwareEncoder(context),
) {
    val probe = LocalProbe(tools)
    val sources = LocalSources(context, probe)

    suspend fun convert(
        input: File, output: File, format: OutputFormat, options: LocalOptions,
        report: (ConversionProgress) -> Unit,
    ): String = coroutineScope {
        val power = context.getSystemService(PowerManager::class.java)
        if (power.currentThermalStatus >= PowerManager.THERMAL_STATUS_CRITICAL) throw DeviceTooHot()
        val thermalWatcher = launch {
            while (true) {
                delay(4000)
                if (power.currentThermalStatus >= PowerManager.THERMAL_STATUS_CRITICAL) throw DeviceTooHot()
            }
        }
        try { convertChecked(input, output, format, options, report) } finally { thermalWatcher.cancel() }
    }

    private suspend fun convertChecked(
        input: File, output: File, format: OutputFormat, options: LocalOptions, report: (ConversionProgress) -> Unit,
    ): String {
        report(ConversionProgress("원본 분석 중"))
        val original = probe.read(input)
        val plan = conversionPlan(original, format, options)
        val video = original.video
        val estimate = estimatedBytes(input.length(), original.duration, format, options)
        val tryHardware = format == OutputFormat.MP4 && !plan.copyVideo && options.hardware && video != null &&
            hardware.supports(video, options, plan)
        withContext(Dispatchers.IO) {
            checkSpace(output.parentFile!!, estimate * if (tryHardware) 3 else 2)
        }

        var softwareReason: String? = null
        if (tryHardware) {
            val encoded = File(output.parentFile, "local-hardware.mp4")
            try {
                val name = hardware.encode(input, encoded, video, options, plan, original.duration, report)
                val encodedVideo = checkNotNull(probe.read(encoded, scanDynamic = false).video)
                render(input, output, original, options, plan, format, report, encoded to encodedVideo)
                verify(output, original, format, options, plan, report)
                return "하드웨어 · " + name
            } catch (error: Exception) {
                if (error is CancellationException || error is DeviceTooHot || isStorageFailure(error)) throw error
                softwareReason = safeFailureText(error.message, "하드웨어 인코딩 검증 실패", 140)
                report(ConversionProgress("하드웨어 경로 검증 실패 · FFmpeg로 다시 변환"))
                output.delete()
            } finally {
                encoded.delete()
            }
        }
        val needsSoftware = format == OutputFormat.MP4 && !plan.copyVideo || original.audio != null && !plan.copyAudio
        if (needsSoftware) awaitThermalRoom(report)
        render(input, output, original, options, plan, format, report, null)
        verify(output, original, format, options, plan, report)
        return when {
            format == OutputFormat.MP3 -> if (plan.copyAudio) "MP3 스트림 복사" else "소프트웨어 · libmp3lame"
            plan.copyVideo -> if (plan.copyAudio || original.audio == null) "영상 스트림 복사" else "영상 복사 · AAC"
            plan.keepHdr -> "소프트웨어 · libx265 Main10" + softwareReason?.let { " · 하드웨어 대체" }.orEmpty()
            else -> "소프트웨어 · libx264" + softwareReason?.let { " · 하드웨어 대체" }.orEmpty()
        }
    }

    private fun awaitThermalRoom(report: (ConversionProgress) -> Unit) {
        val power = context.getSystemService(PowerManager::class.java)
        if (power.currentThermalStatus >= PowerManager.THERMAL_STATUS_CRITICAL) {
            throw DeviceTooHot()
        }
        if (conservePower(power)) {
            report(ConversionProgress("기기 부담을 줄여 소프트웨어 변환"))
        }
    }

    private fun conservePower(power: PowerManager): Boolean {
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val lowOnBattery = battery?.getBooleanExtra(BatteryManager.EXTRA_BATTERY_LOW, false) == true &&
            battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) == 0
        return lowOnBattery || power.isPowerSaveMode || power.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE
    }

    private suspend fun render(
        input: File, output: File, info: LocalInfo, options: LocalOptions, plan: ConversionPlan, format: OutputFormat,
        report: (ConversionProgress) -> Unit, hardwareInput: Pair<File, MediaTrack>?,
    ) {
        val video = info.video
        val audio = info.audio
        val power = context.getSystemService(PowerManager::class.java)
        val threads = if (conservePower(power)) "1" else "2"
        val args = mutableListOf(
            "-hide_banner", "-v", "error", "-y", "-copyts", "-start_at_zero", "-filter_threads", threads,
            "-threads", threads, "-noautorotate", "-format_whitelist", mediaDemuxers, "-i", input.absolutePath,
        )
        if (hardwareInput != null) args += listOf("-i", hardwareInput.first.absolutePath)
        if (format == OutputFormat.MP4 && video != null) {
            args += listOf("-map", if (hardwareInput == null) "0:" + video.index else "1:" + hardwareInput.second.index)
            if (plan.copyVideo || hardwareInput != null) args += listOf("-c:v", "copy")
            else args += softwareVideoArgs(video, info.hdr, options, plan, threads)
        }
        if (audio != null) {
            args += listOf("-map", "0:" + audio.index)
            if (plan.copyAudio) args += listOf("-c:a", "copy")
            else args += listOf(
                "-c:a", if (format == OutputFormat.MP3) "libmp3lame" else "aac",
                "-b:a", (options.audioKbps ?: 192).toString() + "k",
            )
        }
        args += listOf("-map_chapters", "-1", "-map_metadata", "-1")
        if (format == OutputFormat.MP4) args += listOf("-movflags", "+faststart+write_colr")
        args += listOf("-progress", "pipe:1", "-nostats", output.absolutePath)
        var elapsed = 0.0
        var speed: String? = null
        val label = when {
            hardwareInput != null -> "하드웨어 영상과 음원 저장 중"
            plan.copyVideo -> "스트림 복사 중"
            format == OutputFormat.MP3 -> "MP3 변환 중"
            else -> "FFmpeg 인코딩 중"
        }
        report(ConversionProgress(label))
        tools.ffmpeg(args) { line ->
            if (line.startsWith("out_time_us=")) elapsed = (line.substringAfter('=').toLongOrNull() ?: 0L) / 1_000_000.0
            if (line.startsWith("speed=")) speed = line.substringAfter('=').trim().takeUnless { it == "N/A" }
            if (line.startsWith("progress=")) {
                val factor = speed?.removeSuffix("x")?.toDoubleOrNull()?.takeIf { it > 0.0 }
                val ratio = (elapsed / info.duration).takeIf { info.duration > 0.0 }?.coerceIn(0.0, 1.0)
                val eta = factor?.let { ((info.duration - elapsed).coerceAtLeast(0.0) / it).roundToLong() }
                report(ConversionProgress(label, ratio?.toFloat(), eta, speed))
            }
        }
    }

    private suspend fun verify(
        output: File, input: LocalInfo, format: OutputFormat, options: LocalOptions, plan: ConversionPlan,
        report: (ConversionProgress) -> Unit,
    ) {
        report(ConversionProgress("색상·재생·음성 동기화 검증 중"))
        val result = probe.read(output, scanDynamic = false)
        validateConversion(input, result, format, options, plan)
        val decodeArgs = mutableListOf("-hide_banner", "-v", "error", "-xerror", "-threads", "2",
            "-format_whitelist", mediaDemuxers, "-i", output.absolutePath, "-map", "0:v?", "-map", "0:a?")
        if (!plan.keepHdr || plan.copyVideo) decodeArgs += listOf("-t", "3")
        tools.ffmpeg(decodeArgs + listOf("-f", "null", "-"))
    }
}

internal fun isStorageFailure(error: Throwable): Boolean =
    error is InsufficientSpace || error.message.orEmpty().contains("No space left", ignoreCase = true)

internal fun estimatedBytes(source: Long, seconds: Double, format: OutputFormat, options: LocalOptions): Long {
    val bitrateKbps = if (format == OutputFormat.MP3) (options.audioKbps ?: 192).toLong()
    else options.videoKbps?.let { it + (options.audioKbps ?: 192L).toLong() }
    val estimated = bitrateKbps?.let { (seconds * it * 125).roundToLong() } ?: source
    return maxOf(estimated, source / 4, 65536).coerceAtMost(Long.MAX_VALUE / 4)
}

internal fun softwareVideoArgs(
    video: MediaTrack, hdr: HdrDetails, options: LocalOptions, plan: ConversionPlan, threads: String,
): List<String> {
    val filters = mutableListOf<String>()
    if (plan.toneMap) {
        filters += "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=2"
        filters += "zscale=t=bt709:m=bt709:r=limited"
        filters += "sidedata=mode=delete:type=MASTERING_DISPLAY_METADATA"
        filters += "sidedata=mode=delete:type=CONTENT_LIGHT_LEVEL"
        if (hdr.dynamic.isNotEmpty()) {
            filters += "sidedata=mode=delete:type=DYNAMIC_HDR_PLUS"
            filters += "sidedata=mode=delete:type=DOVI_RPU_BUFFER"
            filters += "sidedata=mode=delete:type=DOVI_METADATA"
        }
    }
    val height = outputHeight(video, options.height)
    if (options.height != null && height != video.displayHeight) {
        filters += if (video.rotation % 180 == 0) "scale=-2:" + height else "scale=" + height + ":-2"
    } else if (video.width % 2 != 0 || video.height % 2 != 0) {
        filters += "scale=trunc(iw/2)*2:trunc(ih/2)*2"
    }
    options.fps?.let { filters += "fps=" + it }
    filters += if (plan.keepHdr) "format=yuv420p10le" else "format=yuv420p"
    if (plan.toneMap) {
        filters += "limiter=min=16:max=235:planes=1"
        filters += "limiter=min=16:max=240:planes=6"
    }
    val args = mutableListOf("-vf", filters.joinToString(","), "-fps_mode", "passthrough")
    if (plan.keepHdr) {
        args += listOf("-c:v", "libx265", "-preset", "fast", "-profile:v", "main10",
            "-pix_fmt", "yuv420p10le", "-tag:v", "hvc1")
        val params = mutableListOf("pools=" + threads, "frame-threads=" + threads, "repeat-headers=1",
            "colorprim=9", if (video.transfer == "smpte2084") "transfer=16" else "transfer=18",
            if (video.matrix == "bt2020c") "colormatrix=10" else "colormatrix=9",
            if (video.range == "pc") "range=full" else "range=limited")
        if (video.transfer == "smpte2084" && (hdr.mastering != null || hdr.light != null)) params += "hdr10=1"
        hdr.mastering?.let { params += "master-display=" + it }
        hdr.light?.let { params += "max-cll=" + it }
        args += listOf("-x265-params", params.joinToString(":"))
        args += listOf("-color_primaries", video.primaries, "-color_trc", video.transfer,
            "-colorspace", video.matrix, "-color_range", video.range)
    } else {
        args += listOf("-c:v", "libx264", "-preset", "veryfast", "-threads:v", threads)
        if (plan.toneMap) args += listOf("-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv")
    }
    options.videoKbps?.let { args += listOf("-b:v", it.toString() + "k") }
    return args
}

internal fun validateConversion(input: LocalInfo, output: LocalInfo, format: OutputFormat, options: LocalOptions, plan: ConversionPlan) {
    if (format == OutputFormat.MP3) {
        check(output.audio?.codec == "mp3" && output.video == null) { "출력 MP3 오디오를 확인할 수 없습니다." }
        val duration = input.audio?.duration ?: input.duration
        check(duration == 0.0 || near(duration, output.duration, 0.15)) { "MP3 길이가 원본 오디오와 다릅니다." }
        return
    }
    val original = checkNotNull(input.video)
    val converted = checkNotNull(output.video) { "출력 영상 트랙이 없습니다." }
    check(converted.rotation == original.rotation) { "원본 영상의 회전 정보를 유지하지 못했습니다." }
    check(near(original.displayRatio, converted.displayRatio, 0.015)) { "변환 후 화면 비율이 원본과 다릅니다." }
    check(options.height == null || converted.displayHeight == outputHeight(original, options.height)) {
        "요청한 높이로 변환하지 못했습니다."
    }
    check(options.fps == null || near(converted.fps, options.fps.toDouble(), 0.1)) { "요청한 프레임레이트를 유지하지 못했습니다." }
    if (plan.copyVideo) {
        check(original.codec == converted.codec && original.pixFmt == converted.pixFmt &&
            original.width == converted.width && original.height == converted.height && near(original.sar, converted.sar, 0.001)
        ) { "영상 스트림을 원본과 동일하게 복사하지 못했습니다." }
    } else if (plan.keepHdr) {
        check(converted.codec == "hevc" && converted.bits >= 10) { "HEVC Main10 출력에 실패했습니다." }
    }
    if (plan.keepHdr) {
        check(converted.bits == original.bits && converted.transfer == original.transfer &&
            converted.primaries == original.primaries && converted.matrix == original.matrix &&
            converted.range == original.range
        ) { "원본 HDR 색상 정보 또는 10비트 색심도를 보존하지 못했습니다." }
        check(input.hdr.mastering == output.hdr.mastering && input.hdr.light == output.hdr.light) {
            "HDR10 정적 메타데이터 보존 검증에 실패했습니다."
        }
    }
    if (options.mode == VideoMode.COMPATIBLE) {
        check(converted.codec == "h264" && converted.pixFmt == "yuv420p" && !output.isHdr &&
            (output.audio == null || output.audio.codec == "aac")
        ) { "H.264·AAC SDR 호환 출력 검증에 실패했습니다." }
        if (plan.toneMap) check(converted.primaries == "bt709" && converted.transfer == "bt709" &&
            converted.matrix == "bt709" && converted.range == "tv") { "BT.709 SDR 색상 정보가 올바르지 않습니다." }
    }
    val inAudio = input.audio
    if (inAudio != null) {
        val outAudio = checkNotNull(output.audio) { "변환 중 오디오 트랙이 손실됐습니다." }
        if (plan.copyAudio) check(inAudio.codec == outAudio.codec) { "원본 오디오 코덱을 보존하지 못했습니다." }
        val originalOffset = (inAudio.start ?: 0.0) - (original.start ?: 0.0)
        val outputOffset = (outAudio.start ?: 0.0) - (converted.start ?: 0.0)
        val tolerance = syncTolerance(original)
        check(near(originalOffset, outputOffset, tolerance)) { "변환 후 영상과 음성의 시작 시점이 달라졌습니다." }
        if (inAudio.duration != null && original.duration != null &&
            outAudio.duration != null && converted.duration != null
        ) {
            check(near(originalOffset + inAudio.duration - original.duration,
                outputOffset + outAudio.duration - converted.duration, tolerance)
            ) { "변환 후 영상과 음성의 종료 시점이 달라졌습니다." }
        }
    }
    check(input.duration == 0.0 || near(input.duration, output.duration, syncTolerance(original))) {
        "변환 후 영상 길이가 원본과 다릅니다."
    }
}
