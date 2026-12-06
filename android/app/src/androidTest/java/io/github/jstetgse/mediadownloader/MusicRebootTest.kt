package io.github.jstetgse.mediadownloader

import android.graphics.Bitmap
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class MusicRebootTest {
    @Test fun pendingTagAndUnregisteredCoverSurviveDeviceRestart(): Unit = runBlocking {
        val test = InstrumentationRegistry.getInstrumentation()
        val step = InstrumentationRegistry.getArguments().getString("musicReboot")
        assumeTrue(step == "prepare" || step == "verify")
        val context = test.targetContext
        val checkpoint = context.getSharedPreferences("music-reboot-test", 0)
        val queue = DownloadQueue.get(context)
        queue.restore()
        if (step == "prepare") {
            check(queue.tasks.first().none { it.state in listOf(TaskState.WAITING, TaskState.RUNNING, TaskState.INTERRUPTED) })
            check(queue.reviewRows().none { it.confirmed })
            val draftUrl = "https://www.youtube.com/watch?v=MDRebootD01"
            val taskUrl = "https://www.youtube.com/watch?v=MDRebootT01"
            queue.createMusicReviews(draftUrl + "\n" + taskUrl)
            val draft = queue.reviewRows().single { it.url == draftUrl }
            val pending = queue.reviewRows().single { it.url == taskUrl }
            val cover = File(context.cacheDir, "md-reboot-cover.png")
            val bitmap = Bitmap.createBitmap(24, 24, Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(android.graphics.Color.MAGENTA)
            try {
                cover.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            } finally {
                bitmap.recycle()
            }
            try {
                val draftCover = queue.artwork.custom(draft.id, Uri.fromFile(cover))
                val pendingCover = queue.artwork.custom(pending.id, Uri.fromFile(cover))
                val details = MusicDetails(mapOf("title" to "Android 재부팅 검증 · 星"), cover = pendingCover)
                queue.saveMusicReview(draft.id, details.copy(cover = draftCover), "재부팅 초안")
                queue.saveMusicReview(pending.id, details, "재부팅 보존 MP3", confirmed = true)
                assertEquals(1, queue.registerMusic().added)
                queue.activate(false)
                val task = checkNotNull(queue.claim())
                assertEquals(taskUrl, task.url)
                val work = queue.storage.prepare(task.id)
                val original = File(work, "ready.mp3")
                queue.engine.ffmpeg(listOf("-v", "error", "-f", "lavfi", "-i", "sine=frequency=660:duration=1",
                    "-c:a", "libmp3lame", original.absolutePath))
                queue.markMusicOriginal(task.id, original.length())
                queue.finish(task.id, TaskState.TAG_REVIEW, "재부팅 검증용 태깅 대기")
                assertTrue(checkpoint.edit().putString("draft", draft.id).putString("task", task.id)
                    .putString("cover", pendingCover.output).putString("audio", musicAudioHash(original))
                    .putString("tags", details.encode()).commit())
                println("STAGE4_REBOOT_READY " + task.id + " " + draft.id)
            } finally {
                cover.delete()
            }
        } else {
            val draftId = checkNotNull(checkpoint.getString("draft", null))
            val taskId = checkNotNull(checkpoint.getString("task", null))
            val cover = checkNotNull(checkpoint.getString("cover", null))
            val restoredDraft = checkNotNull(queue.review(draftId))
            val choice = MusicDetails.decode(restoredDraft.metadata)
            assertEquals(cover, musicSha(queue.artwork.bytes(draftId, checkNotNull(choice.cover))))
            val task = queue.tasks.first().single { it.id == taskId }
            assertEquals(TaskState.TAG_REVIEW, task.state)
            assertEquals(checkpoint.getString("tags", null), task.music)
            val work = queue.storage.prepare(task.id)
            assertEquals(checkpoint.getString("audio", null), musicAudioHash(File(work, "ready.mp3")))
            assertEquals(cover, musicSha(File(work, "music-cover").readBytes()))
            queue.deleteMusicReview(draftId)
            assertEquals(null, queue.edit(taskId, QueueEdit.REMOVE))
            assertTrue(checkpoint.edit().clear().commit())
            println("STAGE4_REBOOT_VERIFIED " + task.id)
        }
    }
}
