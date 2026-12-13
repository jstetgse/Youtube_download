package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.InputStream

class DownloadStorageTest {
    @Test
    fun hashesLargeInputUsingBoundedReadBuffers() {
        val size = 65L * 1024 * 1024
        var remaining = size
        val input = object : InputStream() {
            override fun read(): Int = error("Buffered reads are required")
            override fun read(target: ByteArray, offset: Int, length: Int): Int {
                check(target.size <= 256 * 1024)
                if (remaining == 0L) return -1
                val count = minOf(remaining, length.toLong()).toInt()
                target.fill(0, offset, offset + count)
                remaining -= count
                return count
            }
        }
        val result = fingerprint(input)
        assertEquals(size, result.bytes)
        assertEquals("25631f11bd18756ec0029380ec886af0c8824dc6b2706bbdb1d9451c7cf45f42", result.sha256)
    }

    @Test
    fun retainsDownloaderContinuationFilesWithoutReusingUnconfirmedMedia() {
        assertTrue(isContinuationFile("result-18.mp4.part"))
        assertTrue(isContinuationFile("result-18.mp4.part-Frag5"))
        assertTrue(isContinuationFile("result-18.mp4.ytdl"))
        assertFalse(isContinuationFile("result-18.mp4"))
        assertFalse(isContinuationFile("result-18.temp.mp4"))
        assertFalse(isContinuationFile("ready.mp4"))
    }

    @Test
    fun safNameFitsUtf8FileNameLimitAndKeepsTheTaskSuffix() {
        val task = DownloadTask("098927c1-9f5f-4177-862f-b1b2d8455203", 1, "test-media", "", "MP4", null, "test")
        val name = safFileName("한글/日本語😀".repeat(30), task, OutputFormat.MP4)
        assertTrue(name.toByteArray(Charsets.UTF_8).size <= 255)
        assertTrue(name.startsWith("한글_日本語😀"))
        assertTrue(name.endsWith(" [${task.id}].mp4"))
        assertFalse(name.contains('/'))
        assertFalse(name.contains('\uFFFD'))
    }
}
