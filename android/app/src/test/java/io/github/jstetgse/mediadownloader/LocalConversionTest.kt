package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalConversionTest {
    private val pq = MediaTrack(0, "hevc", 1920, 1080, 1.0, 29.97, 6000000, 0.0, 10.0, 0,
        "yuv420p10le", 10, "bt2020", "smpte2084", "bt2020nc", "tv")
    private val audio = pq.copy(index = 1, codec = "aac", start = 0.04)
    private val metadata = HdrDetails("G(8500,39850)B(6550,2300)R(35400,14600)WP(15635,16450)L(10000000,50)", "1000,400")
    private val source = LocalInfo(10.0, pq, audio, metadata)

    @Test fun unchangedHdrCopiesBothStreams() {
        val plan = conversionPlan(source, OutputFormat.MP4, LocalOptions(mode = VideoMode.HDR))
        assertTrue(plan.copyVideo && plan.copyAudio && plan.keepHdr)
        assertFalse(plan.toneMap)
    }

    @Test fun editedHdrUsesTenBitWithOriginalStaticMetadata() {
        val settings = LocalOptions(mode = VideoMode.HDR, height = 720, fps = 30, videoKbps = 5000)
        val plan = conversionPlan(source, OutputFormat.MP4, settings)
        val args = softwareVideoArgs(pq, metadata, settings, plan, "2")
        assertFalse(plan.copyVideo)
        assertTrue(args.containsAll(listOf("libx265", "main10", "smpte2084", "5000k", "passthrough")))
        assertTrue(args.any { it.contains("master-display=" + metadata.mastering) })
        assertTrue(args.any { it.contains("max-cll=1000,400") })
        assertFalse(args.any { it.contains("tonemap") })
    }

    @Test fun sdrAndDynamicHdrRemovalRequireSeparateConsent() {
        val dynamic = source.copy(hdr = metadata.copy(dynamic = setOf("HDR10+")))
        assertEquals(setOf("HDR10+", "Dolby Vision"), dynamicTypes("HDR10+ | DOVI configuration record"))
        assertThrows(IllegalStateException::class.java) {
            conversionPlan(source, OutputFormat.MP4, LocalOptions(mode = VideoMode.COMPATIBLE))
        }
        assertThrows(IllegalStateException::class.java) {
            conversionPlan(dynamic, OutputFormat.MP4, LocalOptions(mode = VideoMode.COMPATIBLE, allowSdr = true))
        }
        assertTrue(conversionPlan(dynamic, OutputFormat.MP4,
            LocalOptions(mode = VideoMode.COMPATIBLE, allowSdr = true, allowDynamicLoss = true)).toneMap)
    }

    @Test fun validationRejectsLostHdrAndAudioDrift() {
        val settings = LocalOptions()
        val plan = conversionPlan(source, OutputFormat.MP4, settings)
        assertThrows(IllegalStateException::class.java) {
            validateConversion(source, source.copy(video = pq.copy(transfer = "bt709")),
                OutputFormat.MP4, settings, plan)
        }
        assertThrows(IllegalStateException::class.java) {
            validateConversion(source, source.copy(hdr = HdrDetails()), OutputFormat.MP4, settings, plan)
        }
        assertThrows(IllegalStateException::class.java) {
            validateConversion(source, source.copy(audio = audio.copy(start = 0.6)), OutputFormat.MP4, settings, plan)
        }
        validateConversion(source, source, OutputFormat.MP4, settings, plan)
    }

    @Test fun originalRotationChangesWhichDimensionIsScaledWithoutForcingCfr() {
        val rotated = pq.copy(rotation = 90, width = 1080, height = 1920)
        val options = LocalOptions(mode = VideoMode.HDR, height = 720)
        val args = softwareVideoArgs(rotated, metadata, options, ConversionPlan(false, true, true, false), "2")
        assertTrue(args.contains("scale=720:-2,format=yuv420p10le"))
        assertFalse(args.any { it.contains("fps=") })
    }
}
