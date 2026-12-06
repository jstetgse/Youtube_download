package io.github.jstetgse.mediadownloader

import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class QueueIntegrationTest {
    private lateinit var context: Context
    private lateinit var database: QueueDatabase
    private lateinit var queue: DownloadQueue
    private lateinit var testPrefs: String
    private val one = "https://youtu.be/HOfdboHvshg"
    private val two = "https://music.youtube.com/watch?v=NPdgPZ0u3zQ"

    @Before
    fun create() {
        context = InstrumentationRegistry.getInstrumentation().targetContext
        testPrefs = "queue-integration-" + UUID.randomUUID()
        val isolated = object : ContextWrapper(context) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences =
                super.getSharedPreferences(if (name == "preferences") testPrefs else name, mode)
        }
        database = Room.inMemoryDatabaseBuilder(context, QueueDatabase::class.java).build()
        queue = DownloadQueue(isolated, database)
    }

    @After fun close() {
        database.close()
        context.deleteSharedPreferences(testPrefs)
    }

    @Test
    fun concurrentRegistrationAndClaimStayUniqueAndFifo() = runBlocking {
        val registrations = (1..10).map { async { queue.register(one, OutputFormat.MP4, 720) } }.awaitAll()
        assertEquals(1, registrations.sumOf { it.added })
        val batch = queue.register("잘못된 링크\n$two\n$one", OutputFormat.MP4, 720)
        assertEquals(1, batch.added)
        assertEquals(2, batch.issues.size)
        queue.activate(recoverInterrupted = true)
        val first = (1..10).map { async { queue.claim() } }.awaitAll().filterNotNull().single()
        assertEquals("HOfdboHvshg", first.videoId)
        queue.finish(first.id, TaskState.CANCELLED)
        assertEquals("NPdgPZ0u3zQ", queue.claim()?.videoId)
    }

    @Test
    fun pauseAfterCurrentStopsEvenAfterFailureAndResumeClearsReservation() = runBlocking {
        queue.register("$one\n$two", OutputFormat.MP3, null)
        queue.activate(recoverInterrupted = true)
        val first = checkNotNull(queue.claim())
        queue.pause()
        assertEquals(QueueMode.PAUSE_AFTER_CURRENT.name, queue.status.first()?.mode)
        queue.finish(first.id, TaskState.FAILED, "테스트 오류")
        assertNull(queue.claim())
        assertEquals(QueueMode.PAUSED.name, queue.status.first()?.mode)
        queue.activate(recoverInterrupted = true)
        val second = checkNotNull(queue.claim())
        queue.pause()
        queue.activate(recoverInterrupted = true)
        assertEquals(QueueMode.ACTIVE.name, queue.status.first()?.mode)
        assertEquals("NPdgPZ0u3zQ", second.videoId)
    }

    @Test
    fun publishedReceiptIsRecoveredAndDeletedFileCanBeDownloadedAgain() = runBlocking {
        queue.register(one, OutputFormat.MP3, null)
        queue.activate(recoverInterrupted = true)
        val task = checkNotNull(queue.claim())
        val data = File.createTempFile("room-stage-test-", ".tmp", context.cacheDir)
        data.writeText("검증 테스트")
        val receipt = queue.storage.stage(task, data, OutputFormat.MP3)
        try {
            queue.recordReceipt(task.id, "Room verification " + task.id, receipt)
            queue.storage.publish(receipt.uri, "Room verification " + task.id, OutputFormat.MP3)
            queue.finish(task.id, TaskState.INTERRUPTED)
            val restored = queue.tasks.first().single()
            assertEquals(TaskState.DONE, restored.state)
            assertNotNull(restored.savedUri())
            assertEquals(0, queue.register(one, OutputFormat.MP3, null).added)
            context.contentResolver.delete(receipt.uri, null, null)
            assertEquals(1, queue.register(one, OutputFormat.MP3, null).added)
        } finally {
            context.contentResolver.delete(receipt.uri, null, null)
            data.delete()
        }
    }

    @Test
    fun orphanPendingFileIsRemovedAndExplicitResumeKeepsTheSameTask() = runBlocking {
        queue.register(one, OutputFormat.MP4, 720)
        queue.activate(recoverInterrupted = true)
        val task = checkNotNull(queue.claim())
        val data = File.createTempFile("room-orphan-test-", ".tmp", context.cacheDir)
        data.writeText("Room 영수증을 쓰기 전 저장이 중단된 경우")
        val receipt = queue.storage.stage(task, data, OutputFormat.MP4)
        try {
            // Simulate the window after MediaStore insertion but before Room records the URI.
            queue.finish(task.id, TaskState.INTERRUPTED)
            val row = queue.tasks.first().single()
            assertEquals(TaskState.INTERRUPTED, row.state)
            assertEquals(QueueMode.PAUSED.name, queue.status.first()?.mode)
            assertEquals(
                SavedState.MISSING,
                queue.storage.savedState(task.copy(receiptUri = receipt.uri.toString()), verify = false),
            )
            assertNull(queue.claim())
            queue.activate(recoverInterrupted = true)
            assertEquals(task.id, queue.claim()?.id)
        } finally {
            context.contentResolver.delete(receipt.uri, null, null)
            data.delete()
        }
    }
}
