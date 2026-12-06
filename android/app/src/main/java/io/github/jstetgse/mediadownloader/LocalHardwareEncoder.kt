package io.github.jstetgse.mediadownloader

import android.content.Context
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.EncoderSelector
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.google.common.collect.ImmutableList
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt
import kotlin.math.roundToLong

internal interface HardwareEncoding {
    fun supports(video: MediaTrack, options: LocalOptions, plan: ConversionPlan): Boolean
    suspend fun encode(
        input: File, output: File, video: MediaTrack, options: LocalOptions, plan: ConversionPlan,
        duration: Double, report: (ConversionProgress) -> Unit,
    ): String
}

internal class LocalHardwareEncoder(private val context: Context) : HardwareEncoding {
    private fun mime(plan: ConversionPlan) = if (plan.keepHdr) MimeTypes.VIDEO_H265 else MimeTypes.VIDEO_H264

    private fun candidates(video: MediaTrack, options: LocalOptions, plan: ConversionPlan): List<MediaCodecInfo> {
        if ((plan.keepHdr || plan.toneMap) && Build.VERSION.SDK_INT < 33) return emptyList()
        // Transformer normalizes rotation and cannot promise arbitrary CFR conversion.
        if (video.rotation != 0 || !near(video.sar, 1.0, 0.001) ||
            (options.fps != null && !near(video.fps, options.fps.toDouble(), 0.001))
        ) return emptyList()
        val mimeType = mime(plan)
        val height = outputHeight(video, options.height)
        val width = ((video.displayRatio * height / 2.0).roundToInt() * 2).coerceAtLeast(2)
        return MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { info ->
            info.isEncoder && info.isHardwareAccelerated && info.supportedTypes.contains(mimeType) &&
                runCatching {
                    val caps = info.getCapabilitiesForType(mimeType)
                    val dimensions = caps.videoCapabilities ?: return@runCatching false
                    val profiles = setOf(MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10,
                        MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10)
                    (!plan.keepHdr || caps.profileLevels.any { it.profile in profiles }) &&
                        dimensions.isSizeSupported(width, height) &&
                        (!video.fps.isFinite() || video.fps <= 0 ||
                            dimensions.areSizeAndRateSupported(width, height, video.fps))
                }.getOrDefault(false)
        }
    }

    override fun supports(video: MediaTrack, options: LocalOptions, plan: ConversionPlan): Boolean =
        candidates(video, options, plan).isNotEmpty()

    @OptIn(UnstableApi::class)
    override suspend fun encode(
        input: File, output: File, video: MediaTrack, options: LocalOptions, plan: ConversionPlan,
        duration: Double, report: (ConversionProgress) -> Unit,
    ): String = withContext(Dispatchers.Main.immediate) {
        val encoders = candidates(video, options, plan)
        check(encoders.isNotEmpty()) { "요청한 설정을 지원하는 하드웨어 인코더가 없습니다." }
        val targetHeight = outputHeight(video, options.height)
        val media = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(input)))
            .setRemoveAudio(true)
            .setEffects(Effects(emptyList(), listOf(Presentation.createForHeight(targetHeight))))
            .build()
        val composition = Composition.Builder(EditedMediaItemSequence.withVideoFrom(listOf(media)))
            .setHdrMode(if (plan.toneMap) Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL else Composition.HDR_MODE_KEEP_HDR)
            .build()
        val factory = DefaultEncoderFactory.Builder(context)
            .setEnableFallback(false)
            .setVideoEncoderSelector(EncoderSelector { ImmutableList.copyOf(encoders) })
        if (options.videoKbps != null || plan.keepHdr) {
            val settings = VideoEncoderSettings.Builder()
            options.videoKbps?.let { settings.setBitrate(it * 1000) }
            if (plan.keepHdr) settings.setEncodingProfileLevel(MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10,
                encoders.first().getCapabilitiesForType(mime(plan)).profileLevels
                    .filter { it.profile == MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10 }.maxOfOrNull { it.level }
                    ?: MediaCodecInfo.CodecProfileLevel.HEVCMainTierLevel51)
            factory.setRequestedVideoEncoderSettings(settings.build())
        }

        val completion = CompletableDeferred<ExportResult>()
        val transformer = Transformer.Builder(context)
            .setVideoMimeType(mime(plan))
            .setEncoderFactory(factory.build())
            .addListener(object : Transformer.Listener {
                override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                    completion.complete(exportResult)
                }

                override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                    completion.completeExceptionally(exportException)
                }
            })
            .build()
        output.delete()
        val startedAt = SystemClock.elapsedRealtime()
        val progress = ProgressHolder()
        try {
            transformer.start(composition, output.absolutePath)
            while (!completion.isCompleted) {
                val state = transformer.getProgress(progress)
                val ratio = if (state == Transformer.PROGRESS_STATE_AVAILABLE) progress.progress / 100f else null
                val elapsed = (SystemClock.elapsedRealtime() - startedAt) / 1000.0
                val speed = ratio?.let { (duration * it / elapsed).takeIf { value -> value.isFinite() && value > 0 } }
                report(ConversionProgress("MediaCodec 하드웨어 인코딩 중", ratio,
                    ratio?.let { fraction -> speed?.let { (duration * (1 - fraction) / it).roundToLong() } },
                    speed?.let { String.format(Locale.ROOT, "%.2fx", it) }))
                delay(300)
            }
            val name = completion.await().videoEncoderName ?: error("하드웨어 인코더가 실제로 사용되지 않았습니다.")
            check(encoders.any { it.name == name || it.canonicalName == name }) { "하드웨어 인코더 사용을 확인할 수 없습니다." }
            name
        } finally {
            if (!completion.isCompleted) transformer.cancel()
        }
    }
}
