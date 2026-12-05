package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class YouTubeLinkTest {
    private val id = "A1b2C3d4E5_"
    private val canonical = "https://www.youtube.com/watch?v=$id"

    @Test
    fun canonicalizesDesktopInputTypes() {
        assertEquals(canonical, YouTubeLink.canonical("https://youtu.be/$id?si=example"))
        assertEquals(canonical, YouTubeLink.canonical("https://m.youtube.com/watch?v=$id"))
        assertEquals(canonical, YouTubeLink.canonical("https://www.youtube.com/shorts/$id"))
        assertEquals("https://music.youtube.com/watch?v=$id",
            YouTubeLink.canonical("https://music.youtube.com/watch?v=$id&list=example"))
    }

    @Test
    fun rejectsUnsupportedUrls() {
        assertNull(YouTubeLink.canonical("https://www.youtube.com.example/watch?v=$id"))
        assertNull(YouTubeLink.canonical("https://user@youtu.be/$id"))
        assertNull(YouTubeLink.canonical("https://youtu.be:443/$id"))
        assertNull(YouTubeLink.canonical("https://youtube.com/playlist?list=$id"))
        assertNull(YouTubeLink.canonical("https://youtu.be"))
        assertNull(YouTubeLink.canonical("file:/example"))
    }

    @Test
    fun extractsYoutubeUrlFromSharedText() {
        assertEquals(canonical, YouTubeLink.fromShare("Video (https://youtu.be/$id)."))
    }
}
