package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Test

class FailureTextTest {
    @Test fun hidesCredentialsUrlsAndPrivatePaths() {
        val fallback = "처리하지 못했습니다."
        for (message in listOf(
            "Request failed: https://example.test/file?token=example",
            "HTTP error, Authorization: Bearer example",
            "Cookie=example",
            "Access denied: /storage/emulated/0/Private Media/video.mp4",
            "Access denied: content://provider/tree/private-file",
            "Cannot open C:\\Private Media\\file.mp4",
        )) {
            assertEquals(fallback, safeFailureText(message, fallback))
        }
        assertEquals("검증에 실패했습니다.", safeFailureText(" 검증에 실패했습니다. ", fallback))
    }
}
