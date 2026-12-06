package io.github.jstetgse.mediadownloader

import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import android.content.pm.PackageManager
import androidx.test.core.app.ActivityScenario
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.security.SecureRandom
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class StageFiveTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun historyRecoveryDistinguishesRevokedGrantAndRejectsAnotherFolder(): Unit = runBlocking {
        val database = Room.inMemoryDatabaseBuilder(context, QueueDatabase::class.java).build()
        try {
            val queue = DownloadQueue(context, database)
            val folder = "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FMD-alpha07-history-test"
            val task = DownloadTask(UUID.randomUUID().toString(), 1, "test-media", "", "MP3", null, "확인용",
                state = TaskState.DONE,
                receiptUri = folder + "/document/primary%3ADocuments%2FMD-alpha07-history-test%2Ftest.mp3", folderUri = folder)
            database.queue().insert(task)
            val preferences = queue.settings.value
            assertEquals("저장소 접근 권한 없음", queue.fileState(task))
            assertEquals("파일을 찾을 수 없음", queue.fileState(task.copy(receiptUri = null)))
            val wrongFolder = android.net.Uri.parse("content://com.android.externalstorage.documents/tree/primary%3AMusic")
            assertTrue(runCatching { queue.restoreHistoryAccess(task.id, wrongFolder) }.isFailure)
            assertEquals(task, database.queue().task(task.id))
            assertEquals(preferences, queue.settings.value)
        } finally {
            database.close()
        }
    }

    @Test fun optionalVideoFrameCoverIsEmbeddedWithoutChangingMp3Audio(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage5Frame") == "live")
        val queue = DownloadQueue.get(context)
        val video = queue.engine.inspect("https://music.youtube.com/watch?v=NPdgPZ0u3zQ")
        val id = UUID.randomUUID().toString()
        val work = java.io.File(context.cacheDir, "stage5-frame-" + id).apply { mkdirs() }
        try {
            val cover = checkNotNull(queue.artwork.frames(id, video)) { "공개 영상에서 반복되는 앨범 커버 후보가 없습니다." }
            assertEquals("영상 프레임", cover.source)
            val bytes = queue.artwork.bytes(id, cover)
            val raw = java.io.File(work, "original.mp3")
            queue.engine.ffmpeg(listOf("-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                "-c:a", "libmp3lame", raw.absolutePath))
            val result = writeMusicTags(raw, java.io.File(work, "tagged.mp3"), MusicDetails(mapOf("title" to "영상 프레임 검증")), bytes)
            assertEquals(musicAudioHash(raw), musicAudioHash(result))
            android.media.MediaMetadataRetriever().use {
                it.setDataSource(result.absolutePath)
                assertTrue(bytes.contentEquals(it.embeddedPicture))
            }
            println("STAGE5_FRAME " + cover.width + "x" + cover.height + " SHA-256 " + cover.output)
        } finally {
            queue.artwork.remove(id)
            work.deleteRecursively()
        }
    }

    @Test fun optionalArtistPhotoAndAttributionReachSelectedFolder(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage5Artist") == "live")
        val queue = DownloadQueue.get(context)
        val folder = android.net.Uri.parse(checkNotNull(queue.settings.value.folder))
        assertTrue(folder.toString().contains("MD-Stage5-SAF"))
        val edition = queue.music.request("release/58a1c084-332d-4012-86af-88b0cf8e47a7", "inc" to "artist-credits")
        val artist = checkNotNull(edition.optJSONArray("artist-credit").musicObjects().firstOrNull()
            ?.optJSONObject("artist")?.musicText("id"))
        val photo = checkNotNull(artistPhoto(queue.music, artist))
        saveArtistPhoto(context, folder, photo)
        val rootId = android.provider.DocumentsContract.getTreeDocumentId(folder)
        val children = android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(folder, rootId)
        val result = mutableListOf<Pair<String, String>>()
        val resolver = context.contentResolver
        resolver.query(children, arrayOf(android.provider.DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            android.provider.DocumentsContract.Document.COLUMN_MIME_TYPE), null, null, null)!!.use { cursor ->
            while (cursor.moveToNext()) {
                val uri = android.provider.DocumentsContract.buildDocumentUriUsingTree(folder, cursor.getString(0))
                val bytes = resolver.openInputStream(uri)!!.use { it.readBytes() }
                result += cursor.getString(1) to musicSha(bytes)
            }
        }
        assertTrue((photo.mime to musicSha(photo.bytes)) in result)
        assertTrue(("text/plain" to musicSha(photo.attribution.toByteArray(Charsets.UTF_8))) in result)
        println("STAGE5_ARTIST image and attribution verified via persisted SAF")
    }

    @Test fun optionalOfficialEngineUpdateAndRollback(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage5Engine") == "live")
        val queue = DownloadQueue.get(context)
        queue.restore()
        assertTrue(queue.canUpdate())
        val initial = queue.engine.activeVersion()
        val installer = UpdateManager(context)
        val available = installer.findEngine(initial)
        if (available == null) {
            val published = checkNotNull(installer.findEngine("2026.11.23"))
            assertEquals(initial, published.version)
            val binary = installer.fetchEngine(published)
            try {
                val video = queue.engine.inspect("https://www.youtube.com/watch?v=lqiN98z6Dak")
                assertTrue(video.title.contains("Glass Half", ignoreCase = true))
            } finally {
                binary.delete()
            }
            println("STAGE5_YTDLP 최신 버전 및 공식 서명 확인 " + initial)
            return@runBlocking
        }
        val candidate = available
        val binary = installer.fetchEngine(candidate)
        val invalid = java.io.File(context.cacheDir, "stage5-invalid-engine.py").apply { writeText("raise SystemExit(1)") }
        try {
            assertTrue(runCatching { queue.whileQueueIdle { queue.engine.activateEngine(invalid, candidate.version) } }.isFailure)
            assertEquals(initial, queue.engine.activeVersion())
            queue.whileQueueIdle { queue.engine.activateEngine(binary, candidate.version) }
            assertEquals(candidate.version, queue.engine.activeVersion())
            val video = queue.engine.inspect("https://www.youtube.com/watch?v=lqiN98z6Dak")
            assertTrue(video.title.contains("Glass Half", ignoreCase = true))
        } finally {
            invalid.delete()
            binary.delete()
            if (queue.engine.activeVersion() != initial) queue.whileQueueIdle { queue.engine.rollbackEngine() }
        }
        assertEquals(initial, queue.engine.activeVersion())
        println("STAGE5_YTDLP " + initial + " -> " + candidate.version + " -> " + queue.engine.activeVersion())
    }

    @Test fun optionalLiveDownloadReportsTransferSpeed(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage51Speed") == "live")
        val queue = DownloadQueue.get(context)
        queue.restore()
        val video = queue.engine.inspect("https://www.youtube.com/watch?v=lqiN98z6Dak")
        val folder = java.io.File(context.cacheDir, "classic-speed-" + UUID.randomUUID()).apply { mkdirs() }
        var bytesPerSecond: Long? = null
        try {
            val result = queue.engine.download(video, OutputFormat.MP4, 360, folder) { progress ->
                progress.bytesPerSecond?.let { bytesPerSecond = it }
            }
            assertTrue(result.length() > 0)
            assertTrue(bytesPerSecond?.let { it > 0 } == true)
            println("STAGE51_SPEED " + checkNotNull(bytesPerSecond) + " B/s")
        } finally {
            folder.deleteRecursively()
        }
    }

    @Test fun optionalRealFolderKeepsPermissionAndRecoversPublishedFile(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage5Saf") == "live")
        val queue = DownloadQueue.get(context)
        queue.restore()
        val folder = checkNotNull(queue.settings.value.folder)
        assertTrue(folder.contains("MD-Stage5-SAF"))
        assertTrue(context.contentResolver.persistedUriPermissions.any {
            it.uri.toString() == folder && it.isReadPermission && it.isWritePermission
        })
        check(queue.tasks.first().none { it.state in listOf(TaskState.WAITING, TaskState.RUNNING, TaskState.INTERRUPTED) })
        val idPart = UUID.randomUUID().toString().replace("-", "").take(11)
        assertEquals(1, queue.register("https://youtu.be/" + idPart, OutputFormat.MP3, null, "Stage5 SAF 검증").added)
        queue.activate(false)
        val task = checkNotNull(queue.claim())
        assertEquals(idPart, task.videoId)
        assertEquals(folder, task.folderUri)
        val work = queue.storage.prepare(task.id)
        val raw = java.io.File(work, "ready.mp3")
        queue.engine.ffmpeg(listOf("-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
            "-c:a", "libmp3lame", raw.absolutePath))
        val name = safFileName("Stage5 SAF 검증", task, OutputFormat.MP3)
        val staged = queue.saf.stage(task, raw, OutputFormat.MP3)
        queue.recordReceipt(task.id, "Stage5 SAF 검증", staged, name)
        val published = queue.saf.publish(task, staged, name)
        // Simulate recovery between the provider rename and the journal URI update.
        queue.finish(task.id, TaskState.INTERRUPTED)
        val done = queue.tasks.first().single { it.id == task.id }
        assertEquals(TaskState.DONE, done.state)
        assertEquals(published, done.savedUri())
        assertEquals(staged.digest.sha256, done.receiptSha256)
        queue.hideHistory(done.id)
        assertTrue(queue.saf.exists(done))
        queue.deleteHistoryFile(done.id)
        assertEquals(null, queue.tasks.first().single { it.id == done.id }.receiptUri)
        assertTrue(!queue.saf.exists(done))
        queue.claim()
        println("STAGE5_SAF verified grant, final URI recovery, hidden record and separate file deletion")
    }

    @Test fun validateOptionalLocalUpgradeApk(): Unit = runBlocking {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage5Install") != null)
        val apk = java.io.File(context.filesDir, "stage5-update-fixture.apk")
        val manager = UpdateManager(context)
        val info = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        val signer = checkNotNull(info.signingInfo?.apkContentsSigners?.singleOrNull())
        val certificate = musicSha(signer.toByteArray())
        val digest = apk.inputStream().use { fingerprint(it) }
        val key = Ed25519PrivateKeyParameters(SecureRandom())
        val bytes = JSONObject().put("schema", 1).put("tag", "android-v1.0.1").put("versionName", "1.0.1")
            .put("packageName", context.packageName).put("versionCode", info.longVersionCode + 1)
            .put("name", "Media-Downloader-Android-arm64.apk").put("bytes", digest.bytes)
            .put("sha256", digest.sha256).put("certificateSha256", certificate).toString().toByteArray()
        val signature = Ed25519Signer().apply {
            init(true, key)
            update(bytes, 0, bytes.size)
        }.generateSignature()
        val update = decodeAppUpdate(key.generatePublicKey().encoded, bytes, signature, "android-v1.0.1",
            context.packageName, info.longVersionCode, certificate, digest.bytes)
        manager.validateApk(apk, update)
        for (invalid in listOf(update.copy(sha256 = "0".repeat(64)), update.copy(cert = "0".repeat(64)),
            update.copy(packageName = "example.invalid"), update.copy(code = 4))) {
            assertTrue(runCatching { manager.validateApk(apk, invalid) }.isFailure)
        }
        if (InstrumentationRegistry.getArguments().getString("stage5Install") == "prompt") {
            ActivityScenario.launch(MainActivity::class.java).use {
                manager.installationSource(apk, update)
                // The user approval activity is displayed asynchronously by PackageInstaller.
                kotlinx.coroutines.delay(10_000)
            }
        }
    }

    @Test fun prepareOptionalScreenshotCover(): Unit = runBlocking {
        val mode = InstrumentationRegistry.getArguments().getString("stage5Screenshot")
        assumeTrue(mode == "prepare" || mode == "live")
        val queue = DownloadQueue.get(context)
        queue.restore()
        if (mode == "live") {
            val video = queue.engine.inspect("https://music.youtube.com/watch?v=NPdgPZ0u3zQ")
            queue.createMusicReviews(video.url)
            val draft = queue.reviewRows().single { it.url == video.url }
            if (MusicDetails.decode(draft.metadata).cover == null) {
                val match = queue.music.lookup(video)
                val cover = match.edition?.let { optional { queue.artwork.official(draft.id, it) } }
                    ?: queue.artwork.youtube(draft.id, video) ?: queue.artwork.frames(draft.id, video)
                assertTrue(cover != null)
                val tags = mapOf("title" to (video.track ?: video.title), "artist" to (video.artist ?: video.channel)) + match.tags
                queue.saveMusicReview(draft.id, MusicDetails(tags, edition = match.edition, artistId = match.artistId,
                    cover = cover), video.title)
            }
            return@runBlocking
        }
        val link = "https://www.youtube.com/watch?v=MDReviewS05"
        queue.createMusicReviews(link)
        val draft = queue.reviewRows().single { it.url == link }
        val file = java.io.File(context.cacheDir, "md-stage5-cover.png")
        val picture = android.graphics.Bitmap.createBitmap(360, 360, android.graphics.Bitmap.Config.ARGB_8888)
        try {
            val canvas = android.graphics.Canvas(picture)
            val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
            canvas.drawColor(android.graphics.Color.rgb(34, 43, 99))
            paint.color = android.graphics.Color.rgb(170, 184, 255)
            canvas.drawCircle(180f, 180f, 110f, paint)
            paint.color = android.graphics.Color.rgb(57, 74, 165)
            canvas.drawCircle(180f, 180f, 78f, paint)
            paint.color = android.graphics.Color.WHITE
            canvas.drawCircle(180f, 180f, 19f, paint)
            file.outputStream().use { picture.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
            val cover = queue.artwork.custom(draft.id, android.net.Uri.fromFile(file))
            queue.saveMusicReview(draft.id, MusicDetails(mapOf("title" to "푸른 밤 · 星の歌", "artist" to "검증 샘플",
                "album" to "Media Downloader"), cover = cover), "앨범 커버 검증 샘플")
        } finally {
            picture.recycle()
            file.delete()
        }
    }

    @Test fun settingsAndNewQueueDestinationAreFrozenAtRegistration(): Unit = runBlocking {
        val prefix = "stage5-test-" + UUID.randomUUID()
        val isolated = object : ContextWrapper(context) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences =
                super.getSharedPreferences(prefix + name, mode)
        }
        val db = Room.inMemoryDatabaseBuilder(context, QueueDatabase::class.java).build()
        try {
            val queue = DownloadQueue(isolated, db)
            queue.settings.change { it.copy(theme = AppTheme.DARK, folder = "content://example/tree/A", folderLabel = "A", mp3 = 192) }
            assertEquals(1, queue.register("https://youtu.be/HOfdboHvshg", OutputFormat.MP3, null).added)
            queue.settings.change { it.copy(folder = "content://example/tree/B", folderLabel = "B", mp3 = 320, height = 720) }
            assertEquals(1, queue.register("https://youtu.be/lqiN98z6Dak", OutputFormat.MP4, null).added)
            val rows = queue.tasks.first()
            assertEquals("A", rows[0].folderLabel)
            assertEquals(192, rows[0].audioKbps)
            assertEquals("B", rows[1].folderLabel)
            assertEquals(720, rows[1].quality)
            assertEquals(AppTheme.DARK, StageSettings(isolated).value.theme)
            queue.setFolder(rows[1].id, StorageChoice())
            assertNull(queue.tasks.first()[1].folderUri)
            queue.activate(false)
            assertEquals(rows[0].id, queue.claim()?.id)
            assertTrue(runCatching { queue.setFolder(rows[0].id, StorageChoice()) }.isFailure)
        } finally {
            db.close()
            context.deleteSharedPreferences(prefix + "preferences")
        }
    }

    @Test fun signedManifestRejectsTamperingAndMismatchedPlatformIdentity() {
        val key = Ed25519PrivateKeyParameters(SecureRandom())
        val cert = "1".repeat(64)
        val hash = "2".repeat(64)
        val data = JSONObject().put("schema", 1).put("tag", "android-v1.1.0").put("versionName", "1.1.0")
            .put("packageName", context.packageName).put("versionCode", 10)
            .put("name", "Media-Downloader-Android-arm64.apk").put("bytes", 456)
            .put("sha256", hash).put("certificateSha256", cert).toString().toByteArray()
        val signer = Ed25519Signer()
        signer.init(true, key)
        signer.update(data, 0, data.size)
        val signature = signer.generateSignature()
        val public = key.generatePublicKey().encoded
        fun read(pkg: String = context.packageName, ver: Long = 5, fp: String = cert, size: Long = 456, bytes: ByteArray = data) =
            decodeAppUpdate(public, bytes, signature, "android-v1.1.0", pkg, ver, fp, size)
        assertEquals(hash, read().sha256)
        assertTrue(runCatching { read(bytes = data.copyOf().apply { set(3, 3) }) }.isFailure)
        assertTrue(runCatching { read(size = 455) }.isFailure)
        assertTrue(runCatching { read(ver = 10) }.isFailure)
        assertTrue(runCatching { read(pkg = "com.invalid") }.isFailure)
        assertTrue(runCatching { read(fp = "0".repeat(64)) }.isFailure)
    }
}
