package io.github.jstetgse.mediadownloader

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class MusicProviderTest {
    @Test fun extractsBoundedRemoteVideoFrame(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("musicFrames") == "live")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val engine = DownloadEngine(context)
        val source = engine.inspect("https://www.youtube.com/watch?v=lqiN98z6Dak")
        val directory = File(context.cacheDir, "stage4-frame-" + UUID.randomUUID()).apply { mkdirs() }
        try {
            val clip = File(directory, "segment.mp4")
            val frame = File(directory, "frame.jpg")
            engine.coverSection(source, source.duration * .18, clip)
            engine.ffmpeg(listOf("-v", "error", "-i", clip.absolutePath, "-map", "0:V:0", "-frames:v", "1",
                "-vf", "scale=w='min(1200,iw)':h=-2", "-q:v", "2", frame.absolutePath))
            assertEquals("image/jpeg", pictureMime(frame.readBytes()))
            println("STAGE4_REMOTE_FRAME " + clip.length() + " " + frame.length())
        } finally {
            directory.deleteRecursively()
        }
    }

    @Test fun retrievesLiveMusicBrainzEditionAndCover(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("musicProvider") == "live")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val queue = DownloadQueue.get(context)
        val fixture = VideoInfo("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "Never Gonna Give You Up",
            "Rick Astley", emptyList(), true, 213.0, "Never Gonna Give You Up", "Rick Astley", "Whenever You Need Somebody")
        val initial = queue.music.lookup(fixture)
        assertTrue(initial.status, initial.editions.isNotEmpty())
        val first = initial.editions.firstOrNull { it.id == "58a1c084-332d-4012-86af-88b0cf8e47a7" }
            ?: initial.editions.first()
        val choice = queue.music.lookup(fixture, first.id)
        assertEquals(choice.status, first.id, choice.edition)
        assertTrue(choice.tags["album"].orEmpty().isNotBlank())
        val id = UUID.randomUUID().toString()
        try {
            val cover = queue.artwork.official(id, first.id)
            assertTrue(cover.width > 0 && cover.height > 0)
            assertEquals(cover.output, musicSha(queue.artwork.bytes(id, cover)))
            val photo = optional { artistPhoto(queue.music, checkNotNull(choice.artistId)) }
            println("STAGE4_PROVIDER_EDITION=" + first.label + " · COVER=" + cover.width + "x" + cover.height +
                " · ARTIST_PHOTO=" + (photo != null))
            assertNotNull(cover)
        } finally {
            queue.artwork.remove(id)
        }
    }
}
