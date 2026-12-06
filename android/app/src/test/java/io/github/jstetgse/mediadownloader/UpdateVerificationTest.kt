package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.Assume.assumeNotNull
import java.io.File

class UpdateVerificationTest {
    @Test fun rfc8032SignatureCanBeVerifiedWithoutAndroidCryptoProvider() {
        val key = hex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
        val signature = hex("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155" +
            "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")
        assertTrue(verifyUpdateSignature(key, byteArrayOf(), signature))
        assertFalse(verifyUpdateSignature(key, byteArrayOf(1), signature))
        signature[12] = (signature[12].toInt() xor 1).toByte()
        assertFalse(verifyUpdateSignature(key, byteArrayOf(), signature))
    }

    @Test fun acceptsOnlyTheOfficialZipimportAssetAndSortsVersionsNumerically() {
        val correct = "a".repeat(64)
        val other = "b".repeat(64)
        assertEquals(correct, engineChecksum(other + "  yt-dlp.exe\n" + correct + "  yt-dlp\n"))
        assertTrue(runCatching { engineChecksum(correct + "  yt-dlp.exe\n") }.isFailure)
        assertTrue(runCatching { engineChecksum(correct + "  yt-dlp\n" + other + "  yt-dlp\n") }.isFailure)
        assertTrue(compareVersion("2026.12.1", "2026.11.23") > 0)
        assertTrue(compareVersion("1.10.0", "1.9.9") > 0)
        assertEquals(0, compareVersion("2026.11.23.0", "2026.11.23"))
    }

    @Test fun validatesOptionalOfficialReleaseFixture() {
        val path = System.getenv("MD_ENGINE_FIXTURE")
        assumeNotNull(path)
        val dir = File(checkNotNull(path))
        val key = File("src/main/res/raw/ytdlp_public.txt").readBytes()
        val checksums = File(dir, "SHA2-256SUMS").readBytes()
        val signature = File(dir, "SHA2-256SUMS.sig").readBytes()
        verifyEngineSignature(key, checksums, signature)
        assertEquals(engineChecksum(checksums.toString(Charsets.UTF_8)), musicSha(File(dir, "yt-dlp").readBytes()))
        assertTrue(runCatching { verifyEngineSignature(key, checksums + 0.toByte(), signature) }.isFailure)
    }

    private fun hex(value: String) = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}
