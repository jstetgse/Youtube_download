package io.github.jstetgse.mediadownloader

import android.os.StatFs
import android.os.Build
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class ReleaseStorageTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    @Test fun nativeErrorDoesNotExposeTheInputPath(): Unit = runBlocking {
        val input = File(context.cacheDir, "stage6-private-path-not-a-real-file.mp4")
        val failure = runCatching {
            DownloadEngine(context).ffmpeg(listOf("-v", "error", "-i", input.path, "-f", "null", "-"))
        }.exceptionOrNull()
        assertTrue("FFmpeg should fail for a missing input", failure is IllegalStateException)
        assertFalse("An error for display contained the private input path",
            failure?.message.orEmpty().contains(input.name))
    }

    @Test fun mediaStoreWritesAndVerifiesMoreThanFourGiB(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage6LargeFile") == "yes")
        assertTrue(context.packageName.endsWith(".stage6qa"))
        assumeTrue(StatFs(context.cacheDir.path).availableBytes > 10L * 1024 * 1024 * 1024)
        val id = UUID.randomUUID().toString()
        val source = File.createTempFile("large-media-", ".bin", context.cacheDir)
        val length = (1L shl 32) + 4097
        val title = "Stage6 한글 日本語 🌐 " + id
        val task = DownloadTask(id, 1, "stage6-large", "", "MP4", null, title)
        val storage = DownloadStorage(context)
        try {
            RandomAccessFile(source, "rw").use { output ->
                output.setLength(length)
                output.seek(length - 1)
                output.write(42)
            }
            val receipt = storage.stage(task, source, OutputFormat.MP4)
            val saved = task.copy(state = TaskState.DONE, receiptUri = receipt.uri.toString(), receiptBytes = receipt.digest.bytes,
                receiptSha256 = receipt.digest.sha256)
            try {
                assertEquals(length, receipt.digest.bytes)
                storage.publish(receipt.uri, title, OutputFormat.MP4)
                assertEquals(SavedState.VERIFIED, storage.savedState(saved, verify = true))
                assertTrue(storage.savedLocation(saved).orEmpty().endsWith("$title.mp4"))
            } finally {
                check(storage.deleteSaved(saved)) { "Could not remove the Stage 6 media fixture" }
            }
        } finally {
            storage.clearPending(id)
            source.delete()
        }
    }

    @Test fun realLowSpaceKeepsTheSourceAndQueueAndAllowsRetry(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage6DisposableDisk") == "yes")
        check(context.packageName.endsWith(".stage6qa") && Build.HARDWARE in setOf("ranchu", "goldfish"))
        val free = StatFs(context.filesDir.path)
        val mib = 1024L * 1024
        check(free.availableBytes in 32 * mib..6 * 1024 * mib) { "A disposable partition with at most 6 GiB free is required" }
        val fixture = File.createTempFile("stage6-disk-fill-", ".bin", context.filesDir)
        val original = File.createTempFile("stage6-source-", ".bin", context.filesDir)
        val database = Room.inMemoryDatabaseBuilder(context, QueueDatabase::class.java).build()
        val id = UUID.randomUUID().toString()
        val task = DownloadTask(id, 1, "stage6-low-space", "", "MP4", null, "저장 공간 검증")
        val storage = DownloadStorage(context)
        try {
            original.writeText("stage6 untouched source")
            database.queue().insert(task)
            val block = ByteArray(mib.toInt())
            FileOutputStream(fixture).use { out ->
                while (true) {
                    free.restat(context.filesDir.path)
                    if (free.availableBytes <= 13 * mib) break
                    out.write(block)
                }
                out.fd.sync()
            }
            free.restat(context.filesDir.path)
            assertTrue(free.availableBytes < 16 * mib)
            assertTrue(runCatching { storage.prepare(id) }.exceptionOrNull() is InsufficientSpace)
            assertEquals(task, database.queue().task(id))
            assertEquals("stage6 untouched source", original.readText())
            check(fixture.delete())
            assertTrue(storage.prepare(id).isDirectory)
        } finally {
            fixture.delete()
            original.delete()
            storage.cleanWork(id)
            database.close()
        }
    }

    @Test fun sameTitlePublishesBothFilesWithoutOverwritingEither(): Unit = runBlocking {
        assumeTrue(context.packageName.endsWith(".stage6qa"))
        val storage = DownloadStorage(context)
        val receipts = mutableListOf<DownloadTask>()
        val title = "Stage6 이름 충돌 日本語 🎵 " + UUID.randomUUID()
        val source = File.createTempFile("stage6-duplicate-", ".bin", context.cacheDir)
        try {
            for (number in 1..2) {
                val id = UUID.randomUUID().toString()
                val task = DownloadTask(id, number.toLong(), "stage6-file", "", "MP4", null, title)
                source.writeText("isolated media fixture $number")
                val receipt = storage.stage(task, source, OutputFormat.MP4)
                receipts += task.copy(state = TaskState.DONE, receiptUri = receipt.uri.toString(),
                    receiptBytes = receipt.digest.bytes, receiptSha256 = receipt.digest.sha256)
                storage.publish(receipt.uri, title, OutputFormat.MP4)
            }
            assertEquals(2, receipts.map { it.receiptUri }.distinct().size)
            assertEquals(2, receipts.map { storage.savedLocation(it) }.distinct().size)
            for (task in receipts) assertEquals(SavedState.VERIFIED, storage.savedState(task, verify = true))
        } finally {
            for (task in receipts) storage.deleteSaved(task)
            source.delete()
        }
    }
}
