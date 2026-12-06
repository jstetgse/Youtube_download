package io.github.jstetgse.mediadownloader

import android.content.ContentUris
import android.media.MediaMetadataRetriever
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class MusicServiceTest {
    @Test fun downloadsCreativeCommonsSourceWithConfirmedThumbnail(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("musicDownload") == "live")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val queue = DownloadQueue.get(context)
        queue.restore()
        check(queue.reviewRows().none { it.confirmed })
        check(queue.tasks.first().none { it.state in listOf(TaskState.RUNNING, TaskState.WAITING, TaskState.INTERRUPTED) })
        val url = "https://www.youtube.com/watch?v=sCIIBtyoO0A"
        val video = queue.engine.inspect(url)
        assertTrue(video.title, video.title.contains("Elephants Dream", ignoreCase = true) && video.hasAudio)
        queue.createMusicReviews(url)
        val draft = queue.reviewRows().single { it.url == url }
        val cover = checkNotNull(queue.artwork.youtube(draft.id, video)) { "YouTube 대체 커버를 확인하지 못했습니다." }
        val image = queue.artwork.bytes(draft.id, cover)
        val title = "Elephants Dream · 음악 태그 검증"
        val tags = MusicDetails(mapOf("title" to title, "artist" to "Blender Foundation / Netherlands Media Art Institute"),
            cover = cover, allowFallback = true)
        queue.saveMusicReview(draft.id, tags, "MD Stage4 - Elephants Dream", confirmed = true)
        assertEquals(1, queue.registerMusic().added)
        val id = queue.tasks.first().single { it.url == url && it.format == OutputFormat.MP3.name }.id
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { it.startForegroundService(DownloadService.commandIntent(it, QueueCommand.START)) }
            val saved = withTimeout(180_000) { queue.tasks.first { rows ->
                rows.any { it.id == id && it.state in listOf(TaskState.DONE, TaskState.FAILED, TaskState.TAG_REVIEW, TaskState.INTERRUPTED) }
            } }.single { it.id == id }
            assertEquals(saved.error, TaskState.DONE, saved.state)
            assertEquals(cover.output, MusicDetails.decode(saved.music).cover?.output)
            assertTrue((saved.musicOriginalBytes ?: 0) > 0)
            val uri = checkNotNull(saved.savedUri())
            MediaMetadataRetriever().use { reader ->
                reader.setDataSource(context, uri)
                assertEquals(title, reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE))
                assertArrayEquals(image, reader.embeddedPicture)
            }
            println("STAGE4_LIVE_DOWNLOAD_BYTES=" + saved.receiptBytes + " · COVER=" + cover.width + "x" + cover.height)
        }
    }

    @Test fun publishedJobsPreserveOriginalOnFailureAndRetryInForeground(): Unit = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val queue = DownloadQueue.get(context)
        queue.restore()
        check(queue.tasks.first().none { it.state in listOf(TaskState.RUNNING, TaskState.WAITING, TaskState.INTERRUPTED) })
        val input = File(context.cacheDir, "stage4-service-" + UUID.randomUUID() + ".mp3")
        val png = File(context.cacheDir, "stage4-service-" + UUID.randomUUID() + ".png")
        val image = android.graphics.Bitmap.createBitmap(96, 96, android.graphics.Bitmap.Config.ARGB_8888)
        image.eraseColor(android.graphics.Color.rgb(45, 116, 230))
        png.outputStream().use { image.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        image.recycle()
        val sampleTitle = "푸른 밤 · 星の歌 · 中文"
        val sampleArtist = "Stage4 시험 · 音楽"
        val identifiers = List(3) { UUID.randomUUID().toString().replace("-", "").take(11) }
        val urls = identifiers.map { "https://www.youtube.com/watch?v=" + it }
        try {
            queue.engine.ffmpeg(listOf("-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
                "-c:a", "libmp3lame", input.absolutePath))
            val originalDigest = musicAudioHash(input)
            queue.createMusicReviews(urls.joinToString("\n"))
            for (row in queue.reviewRows().filter { it.url in urls }) {
                val cover = queue.artwork.custom(row.id, android.net.Uri.fromFile(png))
                val details = MusicDetails(mapOf("title" to sampleTitle, "artist" to sampleArtist, "album" to "Stage4 앨범"),
                    cover = cover, untagged = row.url == urls[2])
                queue.saveMusicReview(row.id, details,
                    "MD-stage4-" + identifiers.indexOf(row.url.substringAfter("?v=")) + "-" + row.url.substringAfter("?v="),
                    confirmed = true)
            }
            assertEquals(3, queue.registerMusic().added)
            val jobs = queue.tasks.first().filter { it.videoId in identifiers }
            assertEquals(3, jobs.size)
            for (job in jobs) {
                val work = queue.storage.prepare(job.id)
                input.copyTo(File(work, "ready.mp3"))
                if (job.music != null) {
                    val file = File(work, "music-cover")
                    assertTrue(file.renameTo(File(work, "cover-fixture")))
                }
            }

            suspend fun awaitTask(id: String, state: String) = withTimeout(30_000) {
                queue.tasks.first { rows -> rows.any { it.id == id && it.state == state } }.single { it.id == id }
            }
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                fun run() = scenario.onActivity {
                    it.startForegroundService(DownloadService.commandIntent(it, QueueCommand.START))
                }
                run()
                val bad = awaitTask(jobs[0].id, TaskState.TAG_REVIEW)
                awaitTask(jobs[1].id, TaskState.TAG_REVIEW)
                val next = awaitTask(jobs[2].id, TaskState.DONE)
                assertTrue(bad.musicOriginalBytes == input.length())
                assertTrue(next.savedUri() != null)
                val work = queue.storage.prepare(jobs[0].id)
                assertEquals(originalDigest, musicAudioHash(File(work, "ready.mp3")))
                assertTrue(File(work, "cover-fixture").renameTo(File(work, "music-cover")))
                assertEquals(null, queue.edit(jobs[0].id, QueueEdit.RETRY_TAG))
                assertEquals(null, queue.edit(jobs[1].id, QueueEdit.SAVE_ORIGINAL))
                run()
                val tagged = awaitTask(jobs[0].id, TaskState.DONE)
                val original = awaitTask(jobs[1].id, TaskState.DONE)
                val taggedUri = checkNotNull(tagged.savedUri())
                val originalUri = checkNotNull(original.savedUri())
                MediaMetadataRetriever().use { reader ->
                    reader.setDataSource(context, taggedUri)
                    assertEquals(sampleTitle, reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE))
                    assertEquals(sampleArtist, reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST))
                    assertArrayEquals(png.readBytes(), reader.embeddedPicture)
                }
                val saved = File(context.cacheDir, "stage4-readback-" + UUID.randomUUID() + ".mp3")
                try {
                    context.contentResolver.openInputStream(originalUri)!!.use { source ->
                        saved.outputStream().use { source.copyTo(it) }
                    }
                    assertArrayEquals(input.readBytes(), saved.readBytes())
                } finally {
                    saved.delete()
                }
                println("STAGE4_PLAYER_URI=" + taggedUri + " ID=" + ContentUris.parseId(taggedUri))
            }
        } finally {
            input.delete()
            png.delete()
        }
    }
}
