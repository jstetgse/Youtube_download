package io.github.jstetgse.mediadownloader

import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class MusicIntegrationTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun recordingSelectionMatchesWindowsFixtures() {
        val video = VideoInfo("https://music.youtube.com/watch?v=Z0fL8G5OnC8", "Blinding Lights", "The Weeknd",
            emptyList(), true, 202.0, "Blinding Lights", "The Weeknd", "After Hours")
        val id = "aabbccdd-0000-0000-0000-123456789abc"
        val recording = JSONObject().put("id", id).put("title", video.title).put("length", 200000)
            .put("artist-credit", JSONArray().put(JSONObject().put("name", video.channel)))
        val other = JSONObject(recording.toString()).put("id", "11223344-0000-0000-0000-123456789abc")
        fun match(input: VideoInfo, count: Int, vararg entries: JSONObject): String? {
            val result = JSONObject().put("count", count).put("recordings", JSONArray(entries.toList()))
            return automaticMusicRecording(musicCandidates(input, result), result)?.getString("id")
        }
        assertEquals(id, match(video, 2, recording, JSONObject(other.toString()).put("disambiguation", "Dolby Atmos mix")))
        assertNull(match(video, 2, recording, other))
        assertNull(match(video, 2, recording))
        assertNull(match(video.copy(duration = 263.0), 1, recording))
        for (edition in listOf("live", "remix", "cover", "remaster")) {
            assertNull(match(video.copy(title = video.title + " (" + edition + ")"), 1, recording))
        }
    }

    @Test fun tagsAndTransparentCoverKeepOriginalAudioAndAndroidMetadata(): Unit = runBlocking {
        val temporary = File(context.cacheDir, UUID.randomUUID().toString()).apply { mkdirs() }
        try {
            val engine = DownloadEngine(context)
            val raw = File(temporary, "source.mp3")
            engine.ffmpeg(listOf("-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
                "-c:a", "libmp3lame", "-metadata", "title=Placeholder", "-metadata", "artist=Old", raw.absolutePath))
            val rgba = Bitmap.createBitmap(128, 112, Bitmap.Config.ARGB_8888)
            rgba.setPixel(50, 50, android.graphics.Color.RED)
            val picture = ByteArrayOutputStream().also { rgba.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
            rgba.recycle()
            val tags = MusicDetails(mapOf("title" to "푸른 밤 · 星の歌 · 中文 &=", "artist" to "가수 feat. 宇多田ヒカル",
                "album" to "專輯 앨범", "albumArtist" to "音楽", "year" to "2020", "track" to "9",
                "genre" to "팝", "composer" to "作曲家"))
            val output = writeMusicTags(raw, File(temporary, "tagged.mp3"), tags, picture)
            val second = writeMusicTags(output, File(temporary, "retagged.mp3"), tags, picture)
            assertEquals(musicAudioHash(raw), musicAudioHash(output))
            assertArrayEquals(output.readBytes(), second.readBytes())
            suspend fun nativeHash(file: File) = engine.ffmpeg(listOf("-v", "error", "-i", file.absolutePath,
                "-map", "0:a:0", "-c", "copy", "-f", "streamhash", "-")).trim()
            assertEquals(nativeHash(raw), nativeHash(output))
            MediaMetadataRetriever().use { native ->
                native.setDataSource(output.absolutePath)
                assertEquals(tags.tags["title"], native.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE))
                assertEquals(tags.tags["artist"], native.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST))
                assertEquals(tags.tags["album"], native.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM))
                assertArrayEquals(picture, native.embeddedPicture)
            }
            val inspector = JSONObject(engine.probe(listOf("-v", "error", "-show_streams", "-show_format", "-of", "json",
                output.absolutePath)))
            val streams = inspector.getJSONArray("streams").musicObjects()
            assertEquals(1, streams.count { it.optJSONObject("disposition")?.optInt("attached_pic") == 1 })
            val written = inspector.getJSONObject("format").getJSONObject("tags")
            assertEquals(tags.tags["albumArtist"], written.getString("album_artist"))
            assertEquals(tags.tags["composer"], written.getString("composer"))
            engine.ffmpeg(listOf("-v", "error", "-xerror", "-i", output.absolutePath, "-map", "0:a", "-f", "null", "-"))
        } finally {
            temporary.deleteRecursively()
        }
    }

    @Test fun imageSelectionHonorsExifAndKeepsTransparentPngByteForByte(): Unit = runBlocking {
        val temp = File(context.cacheDir, UUID.randomUUID().toString()).apply { mkdirs() }
        val id = UUID.randomUUID().toString()
        val artwork = MusicArtwork(context, DownloadEngine(context), MusicHttp())
        try {
            val bitmap = Bitmap.createBitmap(80, 50, Bitmap.Config.ARGB_8888)
            bitmap.setPixel(10, 12, android.graphics.Color.BLUE)
            val rgba = File(temp, "cover.png")
            val jpeg = ByteArrayOutputStream()
            try {
                rgba.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
                bitmap.compress(Bitmap.CompressFormat.JPEG, 95, jpeg)
            } finally {
                bitmap.recycle()
            }
            val png = artwork.custom(id, Uri.fromFile(rgba))
            assertArrayEquals(rgba.readBytes(), artwork.bytes(id, png))
            val jpg = jpeg.toByteArray()
            val exif = byteArrayOf(-1, -31, 0, 34, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0,
                1, 0, 18, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0)
            val source = File(temp, "rotated.jpg").apply {
                writeBytes(jpg.copyOfRange(0, 2) + exif + jpg.copyOfRange(2, jpg.size))
            }
            val oriented = artwork.custom(id, Uri.fromFile(source))
            assertEquals(50, oriented.width)
            assertEquals(80, oriented.height)
            val manual = artwork.edit(id, oriented, "manual", CoverWindow(0f, 0f, .5f, .5f))
            assertEquals(25, manual.width)
            assertEquals(40, manual.height)
        } finally {
            artwork.remove(id)
            temp.deleteRecursively()
        }
    }

    @Test fun reviewAndTagDecisionSurviveDatabaseReopenWithoutBlockingOtherJobs() = runBlocking {
        val name = "stage4-test-" + UUID.randomUUID() + ".db"
        val directory = File(context.cacheDir, UUID.randomUUID().toString()).apply { mkdirs() }
        val isolated = object : ContextWrapper(context) {
            override fun getFilesDir() = directory
        }
        fun open() = Room.databaseBuilder(context, QueueDatabase::class.java, name).build()
        suspend fun withDatabase(block: suspend (QueueDatabase) -> Unit) {
            val instance = open()
            try { block(instance) } finally { instance.close() }
        }
        val first = "https://www.youtube.com/watch?v=lqiN98z6Dak"
        val second = "https://music.youtube.com/watch?v=NPdgPZ0u3zQ"
        var taskId = ""
        try {
            withDatabase { db ->
                val queue = DownloadQueue(isolated, db)
                queue.createMusicReviews(first + "\n" + second)
                val rows = queue.reviewRows()
                val candidate = MusicDetails(tags = mapOf("title" to "확정된 음악"))
                val png = Bitmap.createBitmap(20, 12, Bitmap.Config.ARGB_8888)
                val input = File(directory, "fixture.png")
                input.outputStream().use { png.compress(Bitmap.CompressFormat.PNG, 100, it) }
                png.recycle()
                val cover = queue.artwork.custom(rows.first().id, Uri.fromFile(input))
                queue.saveMusicReview(rows.first().id, candidate.copy(cover = cover), "보존된 곡", confirmed = true)
                queue.saveMusicReview(rows.last().id, MusicDetails(tags = mapOf("artist" to "미등록 초안")))
                assertEquals(1, queue.registerMusic().added)
                assertEquals(1, queue.reviewRows().size)
                assertEquals(1, queue.register(second, OutputFormat.MP4, 360).added)
                queue.activate(false)
                val active = checkNotNull(queue.claim())
                taskId = active.id
                val work = queue.storage.prepare(active.id)
                assertEquals(cover.output, musicSha(File(work, "music-cover").readBytes()))
                File(work, "ready.mp3").writeBytes(byteArrayOf(12, 34, 56))
                queue.markMusicOriginal(active.id, 3)
                queue.finish(active.id, TaskState.TAG_REVIEW, "태그 테스트 실패")
                assertEquals("MP4", queue.claim()?.format)
                val next = queue.tasks.first().single { it.state == TaskState.RUNNING }
                queue.finish(next.id, TaskState.DONE)
                assertEquals(0, queue.register(first, OutputFormat.MP3, null).added)
            }
            withDatabase { db ->
                val queue = DownloadQueue(isolated, db)
                assertEquals("미등록 초안", MusicDetails.decode(queue.reviewRows().single().metadata).tags["artist"])
                val saved = queue.tasks.first().single { it.id == taskId }
                assertEquals(TaskState.TAG_REVIEW, saved.state)
                assertEquals(3L, saved.musicOriginalBytes)
                assertEquals("확정된 음악", MusicDetails.decode(saved.music).tags["title"])
                assertTrue(File(queue.storage.prepare(taskId), "ready.mp3").isFile)
                assertNull(queue.edit(taskId, QueueEdit.RETRY_TAG))
                queue.activate(false)
                assertEquals(false, queue.claim()?.originalOnly)
                queue.finish(taskId, TaskState.TAG_REVIEW)
                assertNull(queue.edit(taskId, QueueEdit.SAVE_ORIGINAL))
                val original = queue.claim()
                assertEquals(taskId, original?.id)
                assertEquals(true, original?.originalOnly)
                assertArrayEquals(byteArrayOf(12, 34, 56), File(queue.storage.prepare(taskId), "ready.mp3").readBytes())
            }
        } finally {
            context.deleteDatabase(name)
            directory.deleteRecursively()
        }
    }
}
