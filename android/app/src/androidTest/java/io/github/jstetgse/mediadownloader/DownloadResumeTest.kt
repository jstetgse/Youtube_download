package io.github.jstetgse.mediadownloader

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

@RunWith(AndroidJUnit4::class)
class DownloadResumeTest {
    @Test fun keepsNetworkBytesOnlyWhenServerSupportsRanges(): Unit = runBlocking {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val root = File.createTempFile("resume-", ".test", context.cacheDir)
        check(root.delete() && root.mkdir())
        val bytes = ByteArray(768 * 1024) { (it xor (it ushr 10)).toByte() }
        val engine = DownloadEngine(context)
        try {
            for (supportsRange in listOf(true, false)) {
                val work = File(root, supportsRange.toString()).apply { check(mkdir()) }
                ResumeServer(bytes, supportsRange).use { server ->
                    val video = VideoInfo(server.mediaUrl, "범위 검사", "", emptyList(), true)
                    val started = CompletableDeferred<Unit>()
                    val transfer = launch {
                        engine.download(video, OutputFormat.MP4, null, work) {
                            if ((it.percent ?: 0f) in 10f..55f) started.complete(Unit)
                        }
                    }
                    try {
                        withTimeout(25_000) { started.await() }
                    } finally {
                        transfer.cancelAndJoin()
                    }
                    val partialBytes = work.listFiles().orEmpty().single { it.name.endsWith(".part") }.length()
                    assertTrue(partialBytes in 1 until bytes.size.toLong())
                    val firstFollowingRequest = server.responses.size
                    val result = withTimeout(30_000) { engine.download(video, OutputFormat.MP4, null, work) {} }
                    assertTrue(bytes.contentEquals(result.readBytes()))
                    val responses = server.responses.drop(firstFollowingRequest)
                    assertTrue(responses.any { it.requested == partialBytes })
                    assertTrue(responses.any { it.start == if (supportsRange) partialBytes else 0L })
                    println("STAGE6_RANGE supported=$supportsRange offset=$partialBytes responses=$responses")
                }
            }
        } finally {
            root.deleteRecursively()
        }
    }

    private data class RangeResponse(val requested: Long, val start: Long)

    private class ResumeServer(private val bytes: ByteArray, private val supportsRange: Boolean) : AutoCloseable {
        private val socket = ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))
        val mediaUrl = "http://127.0.0.1:${socket.localPort}/fixture.mp4"
        val responses = CopyOnWriteArrayList<RangeResponse>()
        private val worker = thread(name = "stage6-range-fixture", isDaemon = true) {
            while (!socket.isClosed) {
                try {
                    socket.accept().use { peer ->
                        peer.soTimeout = 3000
                        val reader = peer.getInputStream().bufferedReader(Charsets.US_ASCII)
                        val request = reader.readLine() ?: return@use
                        val headers = generateSequence(reader::readLine).takeWhile(String::isNotEmpty).toList()
                        val requested = headers.firstOrNull { it.startsWith("Range: bytes=", ignoreCase = true) }
                            ?.substringAfter('=')?.substringBefore('-')?.toLongOrNull() ?: 0L
                        val start = if (supportsRange) requested.toInt() else 0
                        val rangeHeader = if (start > 0) "Content-Range: bytes $start-${bytes.lastIndex}/${bytes.size}\r\n" else ""
                        val status = if (start > 0) "206 Partial Content" else "200 OK"
                        val output = peer.getOutputStream()
                        output.write(("HTTP/1.1 $status\r\nConnection: close\r\nContent-Type: video/mp4\r\n" +
                            "Content-Length: ${bytes.size - start}\r\n$rangeHeader\r\n").toByteArray(Charsets.US_ASCII))
                        if (!request.startsWith("HEAD ")) {
                            responses += RangeResponse(requested, start.toLong())
                            for (position in start until bytes.size step 8192) {
                                output.write(bytes, position, minOf(8192, bytes.size - position))
                                Thread.sleep(22)
                            }
                        }
                    }
                } catch (_: IOException) {
                    // The downloader closes probe and deliberately interrupted requests early.
                }
            }
        }

        override fun close() {
            socket.close()
            worker.join(3000)
        }
    }
}
