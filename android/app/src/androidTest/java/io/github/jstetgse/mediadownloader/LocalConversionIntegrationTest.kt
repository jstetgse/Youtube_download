package io.github.jstetgse.mediadownloader

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID
import kotlin.math.roundToLong

@RunWith(AndroidJUnit4::class)
class LocalConversionIntegrationTest {
    private lateinit var context: Context
    private lateinit var tools: DownloadEngine
    private lateinit var converter: LocalConverter
    private lateinit var work: File

    @Before fun prepare() {
        context = InstrumentationRegistry.getInstrumentation().targetContext
        tools = DownloadEngine(context)
        converter = LocalConverter(context, tools)
        work = File(context.cacheDir, "stage3-" + UUID.randomUUID()).apply { check(mkdir()) }
    }

    @After fun clean() {
        work.deleteRecursively()
    }

    @Test fun rotatedVfrCopyAndMp3() = runBlocking {
        val original = sdrFixture(vfr = true)
        val input = File(work, "rotated.mp4")
        tools.ffmpeg(listOf("-v", "error", "-display_rotation", "90", "-i", original.absolutePath,
            "-map", "0", "-c", "copy", input.absolutePath))
        val originalInfo = converter.probe.read(input)
        assertEquals(90, originalInfo.video!!.rotation)
        val output = File(work, "copy.mp4")
        assertEquals("영상 스트림 복사", converter.convert(input, output, OutputFormat.MP4, LocalOptions()) {})
        assertEquals(videoHash(input), videoHash(output))
        val timing = cadence(input)
        assertTrue(timing.toSet().size > 1)
        assertEquals(timing, cadence(output))
        val mp3 = File(work, "result.mp3")
        assertTrue(converter.convert(input, mp3, OutputFormat.MP3, LocalOptions(audioKbps = 192)) {}.contains("libmp3lame"))
        val track = converter.probe.read(mp3).audio!!
        assertEquals("mp3", track.codec)
        assertTrue(track.bitrate in 190000..194000)
        decode(output)
        decode(mp3)
    }

    @Test fun hdr10AndHlgPreserveColourAndHdr10Metadata() = runBlocking {
        for (transfer in listOf("smpte2084", "arib-std-b67")) {
            val input = hdrFixture(transfer)
            val source = converter.probe.read(input)
            assertEquals(10, source.video!!.bits)
            if (transfer == "smpte2084") {
                assertTrue(source.hdr.mastering != null)
                assertEquals("1000,400", source.hdr.light)
            }
            val copied = File(work, "copy-$transfer.mp4")
            assertEquals("영상 스트림 복사", converter.convert(input, copied, OutputFormat.MP4, LocalOptions()) {})
            assertEquals(videoHash(input), videoHash(copied))
            assertEquals(source.hdr, converter.probe.read(copied).hdr)
            val encoded = File(work, "encode-$transfer.mp4")
            val label = converter.convert(input, encoded, OutputFormat.MP4,
                LocalOptions(mode = VideoMode.HDR, height = 144, fps = 30, videoKbps = 500, hardware = false)) {}
            assertTrue(label, label.contains("libx265 Main10"))
            val result = converter.probe.read(encoded)
            assertEquals(144, result.video!!.height)
            assertEquals(10, result.video.bits)
            assertEquals(source.video.transfer, result.video.transfer)
            assertEquals(source.hdr, result.hdr)
            decode(copied)
            decode(encoded)
        }
    }

    @Test fun toneMappingProducesNeutralOrderedBt709Patches() = runBlocking {
        for (transfer in listOf("smpte2084", "arib-std-b67")) {
            val input = hdrFixture(transfer)
            val output = File(work, "sdr-$transfer.mp4")
            val label = converter.convert(input, output, OutputFormat.MP4,
                LocalOptions(mode = VideoMode.COMPATIBLE, allowSdr = true, hardware = false)) {}
            assertTrue(label.contains("libx264"))
            val info = converter.probe.read(output)
            assertFalse(info.isHdr)
            assertEquals("bt709", info.video!!.transfer)
            val patches = listOf(20, 140, 250).map { x -> patch(output, x) }
            println("STAGE3_SDR_PATCHES=$transfer $patches")
            assertTrue(patches.toString(), patches[0][0] in 16.0..110.0)
            assertTrue(patches.toString(), patches[1][0] > patches[0][0] + 10 && patches[2][0] > patches[1][0] + 10)
            assertTrue(patches.toString(), patches.all {
                it[0] in 16.0..235.0 && it[1] in 124.0..132.0 && it[2] in 124.0..132.0
            })
            val warm = patch(output, 118, 120)
            val cool = patch(output, 174, 120)
            assertTrue((warm to cool).toString(), warm[1] + 5 < cool[1] && warm[2] > cool[2] + 5)
            decode(output)
        }
    }

    @Test fun actualMediaCodecAndSoftwareFallback() = runBlocking {
        val source = sdrFixture()
        val options = LocalOptions(mode = VideoMode.COMPATIBLE, height = 144, videoKbps = 800)
        val output = File(work, "hardware.mp4")
        val label = converter.convert(source, output, OutputFormat.MP4, options) {}
        println("STAGE3_HARDWARE=$label")
        assertTrue(label, label.startsWith("하드웨어 · "))
        decode(output)

        val failedHardware = object : HardwareEncoding {
            override fun supports(video: MediaTrack, options: LocalOptions, plan: ConversionPlan) = true
            override suspend fun encode(input: File, output: File, video: MediaTrack, options: LocalOptions,
                plan: ConversionPlan, duration: Double, report: (ConversionProgress) -> Unit): String {
                output.writeText("incomplete")
                error("계측 테스트에서 하드웨어 오류를 주입했습니다.")
            }
        }
        val fallback = LocalConverter(context, tools, failedHardware)
        val pq = hdrFixture("smpte2084")
        val result = File(work, "fallback.mp4")
        val fallbackLabel = fallback.convert(pq, result, OutputFormat.MP4, options.copy(mode = VideoMode.HDR)) {}
        assertTrue(fallbackLabel, fallbackLabel.contains("libx265 Main10 · 하드웨어 대체"))
        assertEquals(converter.probe.read(pq).hdr, fallback.probe.read(result).hdr)
        assertEquals("smpte2084", fallback.probe.read(result).video!!.transfer)
        decode(result)

        val invalidHardware = object : HardwareEncoding {
            override fun supports(video: MediaTrack, options: LocalOptions, plan: ConversionPlan) = true
            override suspend fun encode(input: File, output: File, video: MediaTrack, options: LocalOptions,
                plan: ConversionPlan, duration: Double, report: (ConversionProgress) -> Unit): String {
                // Use the earlier actual MediaCodec SDR file to simulate an internal SDR fallback.
                File(work, "hardware.mp4").copyTo(output, overwrite = true)
                return "SDR MediaCodec output"
            }
        }
        val guarded = LocalConverter(context, tools, invalidHardware)
        val guardedFile = File(work, "guarded.mp4")
        assertTrue(guarded.convert(pq, guardedFile, OutputFormat.MP4, options.copy(mode = VideoMode.HDR)) {}
            .contains("libx265 Main10 · 하드웨어 대체"))
        assertEquals(converter.probe.read(pq).hdr, guarded.probe.read(guardedFile).hdr)
    }

    @Test fun actualDeviceHdrPathRecordsEncoderAndRetainsStaticData() = runBlocking {
        for (transfer in listOf("smpte2084", "arib-std-b67")) {
            val input = hdrFixture(transfer)
            val result = File(work, "device-$transfer.mp4")
            val label = converter.convert(input, result, OutputFormat.MP4,
                LocalOptions(mode = VideoMode.HDR, height = 144, videoKbps = 500)) {}
            println("STAGE3_HDR_ENCODER=$transfer $label")
            val track = converter.probe.read(result)
            assertEquals(transfer, track.video!!.transfer)
            assertEquals(10, track.video.bits)
            assertEquals(converter.probe.read(input).hdr, track.hdr)
            decode(result)
        }
    }

    @Test fun cancelActualFfmpegAndReleaseEngine() = runBlocking {
        val input = hdrFixture("smpte2084", seconds = 5)
        val started = CompletableDeferred<Unit>()
        val conversion = async {
            converter.convert(input, File(work, "cancel.mp4"), OutputFormat.MP4,
                LocalOptions(mode = VideoMode.HDR, fps = 60, hardware = false)) {
                if (it.status == "FFmpeg 인코딩 중" && it.fraction != null && it.fraction < 1) started.complete(Unit)
            }
        }
        withTimeout(25000) { started.await() }
        conversion.cancelAndJoin()
        assertTrue(conversion.isCancelled)
        assertTrue(withTimeout(6000) { tools.ffmpeg(listOf("-version")).contains("ffmpeg version") })
    }

    private suspend fun sdrFixture(vfr: Boolean = false): File {
        val output = File(work, if (vfr) "vfr.mp4" else "standard.mp4")
        val args = mutableListOf("-v", "error", "-filter_threads", "1", "-f", "lavfi", "-i",
            "testsrc2=size=320x180:rate=30:duration=2.5", "-f", "lavfi", "-i",
            "sine=frequency=440:sample_rate=48000:duration=2.5", "-map", "0:v", "-map", "1:a")
        if (vfr) args += listOf("-vf", "select=not(eq(mod(n\\,5)\\,0))", "-fps_mode", "vfr")
        args += listOf("-c:v", "libx264", "-threads:v", "2", "-pix_fmt", "yuv420p", "-c:a", "aac", output.absolutePath)
        tools.ffmpeg(args)
        return output
    }

    private suspend fun hdrFixture(transfer: String, seconds: Int = 2): File {
        val output = File(work, "source-$transfer-$seconds.mp4")
        val patch = "nullsrc=size=320x180:rate=24:duration=$seconds,format=yuv420p10le," +
            "geq=lum='if(lt(X,W/3),210,if(lt(X,2*W/3),510,710))':" +
            "cb='if(lt(Y,H/2),512,if(lt(X,W/2),420,600))':cr='if(lt(Y,H/2),512,if(lt(X,W/2),600,420))'"
        val args = mutableListOf("-v", "error", "-filter_threads", "1", "-f", "lavfi", "-i", patch,
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=$seconds",
            "-map", "0:v", "-map", "1:a", "-c:v", "libx265", "-profile:v", "main10", "-pix_fmt", "yuv420p10le",
            "-color_primaries", "bt2020", "-color_trc", transfer, "-colorspace", "bt2020nc", "-color_range", "tv",
            "-c:a", "aac", "-tag:v", "hvc1")
        var params = "pools=2:frame-threads=1:repeat-headers=1:colorprim=9:colormatrix=9:range=limited:" +
            if (transfer == "smpte2084") "transfer=16" else "transfer=18"
        if (transfer == "smpte2084") params += ":hdr10=1:master-display=G(8500,39850)B(6550,2300)R(35400,14600)WP(15635,16450)L(10000000,50):max-cll=1000,400"
        tools.ffmpeg(args + listOf("-x265-params", params, output.absolutePath))
        return output
    }

    private suspend fun videoHash(file: File) = tools.ffmpeg(listOf("-v", "error", "-i", file.absolutePath,
        "-map", "0:v:0", "-c", "copy", "-f", "hash", "-")).trim()

    private suspend fun cadence(file: File): List<Long> = tools.probe(listOf("-v", "error",
        "-select_streams", "v:0", "-show_packets", "-show_entries", "packet=pts_time", "-of", "csv=p=0", file.absolutePath))
        .lineSequence().mapNotNull { it.substringBefore(',').toDoubleOrNull() }.sorted().toList()
        .zipWithNext { a, b -> ((b - a) * 1_000_000).roundToLong() }

    private suspend fun patch(file: File, x: Int, y: Int = 40): List<Double> {
        val values = tools.ffmpeg(listOf("-v", "error", "-i", file.absolutePath, "-frames:v", "1", "-an",
            "-vf", "crop=32:32:$x:$y,signalstats,metadata=print:file=-", "-f", "null", "-"))
        return listOf("YAVG", "UAVG", "VAVG").map { key ->
            values.lineSequence().first { it.startsWith("lavfi.signalstats.$key=") }.substringAfter('=').toDouble()
        }
    }

    private suspend fun decode(file: File) {
        tools.ffmpeg(listOf("-v", "error", "-xerror", "-threads", "2", "-i", file.absolutePath,
            "-map", "0:v?", "-map", "0:a?", "-f", "null", "-"))
    }
}
