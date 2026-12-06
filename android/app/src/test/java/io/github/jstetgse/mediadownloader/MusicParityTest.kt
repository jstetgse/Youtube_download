package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin

class MusicParityTest {
    @Test fun cropsWindowsFixtureWithSolidAndSoftMargins() {
        val edges = listOf<(Int, Int) -> Int>(
            { _, _ -> rgb(16, 47, 19) },
            { _, _ -> 0 },
            { x, y -> rgb(18 + (5 * sin(x / 15.0)).roundToInt(), 53 + (10 * sin(y / 20.0)).roundToInt(), 24) },
        )
        for (margin in edges) {
            val input = canvas(320, 180) { x, y -> if (x in 70 until 250) panel(x, y) else margin(x, y) }
            assertEquals(CoverRect(70, 0, 180, 180), albumBounds(input, 320, 180))
        }
        val vertical = canvas(180, 320) { x, y -> if (y in 70 until 250) panel(y, x) else 0 }
        assertEquals(CoverRect(0, 70, 180, 180), albumBounds(vertical, 180, 320))
    }

    @Test fun doesNotCropFullFrameOrTextInMargin() {
        val full = canvas(320, 180) { x, y -> rgb(x % 251, y % 251, (x + y) % 255) }
        assertNull(albumBounds(full, 320, 180))
        val text = canvas(320, 180) { x, y ->
            when {
                x in 70 until 250 -> panel(x, y)
                x in 21..48 && y in 36..115 -> rgb(243, 244, 242)
                else -> rgb(16, 47, 19)
            }
        }
        assertNull(albumBounds(text, 320, 180))
    }

    @Test fun acceptsTheWindowsThumbnailPatterns() {
        val id = "Z0fL8G5OnC8"
        val art = "https://yt3.googleusercontent.com/A01234567890123456789ABC=w544-h544-l90-rj"
        assertTrue(validMusicThumbnail(art, id))
        assertTrue(validMusicThumbnail("https://i.ytimg.com/vi/" + id + "/hqdefault.jpg", id))
        assertFalse(validMusicThumbnail(art + "?extra=1", id))
        assertFalse(validMusicThumbnail(art.replace("https://", "https://user@"), id))
        assertFalse(validMusicThumbnail("https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg", id))
    }

    @Test fun id3UsesUnicodeAndOnlyDefinedTagFrames() {
        val title = "푸른 밤 · 星の歌 · 中文 · &="
        val tag = musicId3(mapOf("title" to title, "unknown" to "SKIP"), null)
        assertEquals("ID3", String(tag, 0, 3, Charsets.US_ASCII))
        assertEquals(3, tag[3].toInt())
        assertEquals("TIT2", String(tag, 10, 4, Charsets.US_ASCII))
        assertEquals(title, String(tag, 21, tag.size - 21, Charsets.UTF_16))
    }

    private fun canvas(w: Int, h: Int, color: (Int, Int) -> Int) = IntArray(w * h) { color(it % w, it / w) }
    private fun rgb(r: Int, g: Int, b: Int) = (r shl 16) or (g shl 8) or b
    private fun panel(x: Int, y: Int) = if (abs(x - 160) < 44 && abs(y - 90) < 25) rgb(240, 249, 240) else rgb(9, 132, 10)
}
