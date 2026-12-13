package io.github.jstetgse.mediadownloader

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.os.StatFs
import android.provider.MediaStore
import android.provider.MediaStore.MediaColumns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.util.UUID

internal data class FileDigest(val bytes: Long, val sha256: String)
internal data class SaveReceipt(val uri: Uri, val digest: FileDigest)
internal enum class SavedState { MISSING, PENDING, VERIFIED, CHANGED }
internal class InsufficientSpace : Exception("저장 공간이 부족합니다. 공간을 확보한 뒤 재시도하세요.")

internal class DownloadStorage(private val context: Context) {
    private val resolver = context.contentResolver
    private val packageName = context.packageName
    private val workRoot = File(context.filesDir, "queue-work")
    private val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    private val relativePath = Environment.DIRECTORY_DOWNLOADS + "/Media Downloader/"
    private val pendingPrefix = "MediaDownloaderPending-"
    private val legacyPendingPrefix = "MediaDownloaderVerificationPending-"

    private fun workDirectory(id: String): File {
        require(UUID.fromString(id).toString() == id)
        return File(workRoot, id)
    }

    suspend fun prepare(id: String): File = withContext(Dispatchers.IO) {
        val directory = workDirectory(id)
        check(directory.mkdirs() || directory.isDirectory) { "임시 작업 폴더를 만들 수 없습니다." }
        if (StatFs(directory.absolutePath).availableBytes < 16L * 1024 * 1024) throw InsufficientSpace()
        directory
    }

    suspend fun cleanWork(id: String) = withContext(Dispatchers.IO) {
        workDirectory(id).deleteRecursively()
    }

    suspend fun workBytes(id: String): Long = withContext(Dispatchers.IO) {
        workDirectory(id).walkTopDown().filter { it.isFile }.sumOf { it.length() }
    }

    suspend fun deleteSaved(task: DownloadTask): Boolean = withContext(Dispatchers.IO) {
        val uri = task.savedUri() ?: return@withContext false
        resolver.delete(uri, null, null) == 1
    }

    suspend fun savedLocation(task: DownloadTask): String? = withContext(Dispatchers.IO) {
        val uri = task.savedUri() ?: return@withContext null
        resolver.query(uri, arrayOf(MediaColumns.RELATIVE_PATH, MediaColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0).orEmpty() + it.getString(1).orEmpty() else null
        }
    }

    suspend fun cleanStartup(keepWork: Set<String>) = withContext(Dispatchers.IO) {
        ownedPending().forEach { (uri, _) -> resolver.delete(uri, null, null) }
        File(context.cacheDir, "verification-jobs").deleteRecursively()
        File(context.cacheDir, "engine-process").deleteRecursively()
        workRoot.listFiles()?.filter { it.name !in keepWork }?.forEach { it.deleteRecursively() }
    }

    suspend fun clearPending(id: String) = withContext(Dispatchers.IO) {
        val prefix = pendingPrefix + UUID.fromString(id).toString() + "."
        ownedPending().filter { (_, name) -> name.startsWith(prefix) }.forEach { (uri, _) ->
            resolver.delete(uri, null, null)
        }
    }

    suspend fun validate(source: File, format: OutputFormat) = withContext(Dispatchers.IO) {
        check(source.isFile && source.length() > 0L) { "결과 파일이 비어 있습니다." }
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(source.absolutePath)
            val tracks = (0 until extractor.trackCount).map { extractor.getTrackFormat(it) }
            val audio = tracks.any {
                val mime = it.getString(MediaFormat.KEY_MIME)
                if (format == OutputFormat.MP3) mime == "audio/mpeg" else mime?.startsWith("audio/") == true
            }
            val video = tracks.any { it.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
            check(audio && (format == OutputFormat.MP3 || video)) { "저장할 미디어 스트림을 확인할 수 없습니다." }
        } finally {
            extractor.release()
        }
    }

    suspend fun stage(task: DownloadTask, source: File, format: OutputFormat): SaveReceipt = withContext(Dispatchers.IO) {
        if (StatFs(Environment.getExternalStorageDirectory().absolutePath).availableBytes < source.length()) {
            throw InsufficientSpace()
        }
        clearPending(task.id)
        val values = ContentValues().apply {
            put(MediaColumns.DISPLAY_NAME, pendingPrefix + task.id + "." + format.extension)
            put(MediaColumns.MIME_TYPE, format.mimeType)
            put(MediaColumns.RELATIVE_PATH, relativePath)
            put(MediaColumns.IS_PENDING, 1)
        }
        val uri = checkNotNull(resolver.insert(collection, values)) { "다운로드 폴더에 파일을 만들 수 없습니다." }
        try {
            val descriptor = checkNotNull(resolver.openFileDescriptor(uri, "w"))
            val digest = ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { output ->
                source.inputStream().use { input ->
                    fingerprint(input, output, coroutineContext::ensureActive).also { output.fd.sync() }
                }
            }
            val readBack = checkNotNull(resolver.openInputStream(uri)).use {
                fingerprint(it, checkActive = coroutineContext::ensureActive)
            }
            check(readBack == digest && digest.bytes > 0) { "저장 파일 무결성 검증에 실패했습니다." }
            SaveReceipt(uri, digest)
        } catch (exception: Exception) {
            runCatching { resolver.delete(uri, null, null) }
            throw exception
        }
    }

    suspend fun publish(uri: Uri, title: String, format: OutputFormat) = withContext(Dispatchers.IO) {
        val values = ContentValues().apply {
            put(MediaColumns.DISPLAY_NAME, mediaFileName(title, "." + format.extension, 72))
            put(MediaColumns.IS_PENDING, 0)
        }
        check(resolver.update(uri, values, null, null) == 1) { "파일 저장을 완료하지 못했습니다." }
    }

    suspend fun savedState(task: DownloadTask, verify: Boolean): SavedState = withContext(Dispatchers.IO) {
        val uri = task.receiptUri?.let(Uri::parse) ?: return@withContext SavedState.MISSING
        val status = checkNotNull(resolver.query(includingPending(uri), arrayOf(MediaColumns.IS_PENDING), null, null, null)) {
            "저장소에 접근할 수 없습니다."
        }.use { row ->
            when {
                !row.moveToFirst() -> SavedState.MISSING
                row.getInt(0) == 1 -> SavedState.PENDING
                else -> SavedState.VERIFIED
            }
        }
        if (status != SavedState.VERIFIED) return@withContext status
        val stream = try {
            resolver.openInputStream(uri) ?: return@withContext SavedState.MISSING
        } catch (_: FileNotFoundException) {
            return@withContext SavedState.MISSING
        }
        stream.use {
            if (!verify) return@withContext SavedState.VERIFIED
            val digest = fingerprint(it, checkActive = coroutineContext::ensureActive)
            if (digest.bytes == task.receiptBytes && digest.sha256 == task.receiptSha256) {
                SavedState.VERIFIED
            } else SavedState.CHANGED
        }
    }

    private fun ownedPending(): List<Pair<Uri, String>> {
        val columns = arrayOf(MediaColumns._ID, MediaColumns.OWNER_PACKAGE_NAME, MediaColumns.DISPLAY_NAME)
        val selection = MediaColumns.IS_PENDING + " = 1 AND " + MediaColumns.RELATIVE_PATH + " = ?"
        return checkNotNull(resolver.query(includingPending(collection), columns, selection, arrayOf(relativePath), null))
            .use { rows ->
                buildList {
                    while (rows.moveToNext()) {
                        val name = rows.getString(2) ?: continue
                        if (rows.getString(1) == packageName &&
                            (name.startsWith(pendingPrefix) || name.startsWith(legacyPendingPrefix))
                        ) add(ContentUris.withAppendedId(collection, rows.getLong(0)) to name)
                    }
                }
            }
    }

    @Suppress("DEPRECATION")
    private fun includingPending(uri: Uri) = MediaStore.setIncludePending(uri)

}

private val forbiddenFileNameCharacters = Regex("[\\p{Cntrl}/\\\\:*?\"<>|]")

internal fun mediaFileName(title: String, suffix: String, titleLimit: Int): String {
    val cleaned = title.replace(forbiddenFileNameCharacters, "_").trim()
    val byteLimit = 255 - suffix.toByteArray(Charsets.UTF_8).size
    var index = 0
    var bytes = 0
    while (index < cleaned.length) {
        val next = index + Character.charCount(cleaned.codePointAt(index))
        val size = cleaned.substring(index, next).toByteArray(Charsets.UTF_8).size
        if (next > titleLimit || bytes + size > byteLimit) break
        index = next
        bytes += size
    }
    return cleaned.substring(0, index).trim { it.isWhitespace() || it == '.' }
        .ifBlank { "Media Downloader" } + suffix
}

internal fun fingerprint(input: InputStream, output: OutputStream? = null, checkActive: () -> Unit = {}): FileDigest {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(256 * 1024)
    var bytes = 0L
    while (true) {
        checkActive()
        val count = input.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
        output?.write(buffer, 0, count)
        bytes += count
    }
    val alphabet = "0123456789abcdef"
    val hex = buildString(64) {
        for (byte in digest.digest()) {
            val value = byte.toInt() and 255
            append(alphabet[value ushr 4])
            append(alphabet[value and 15])
        }
    }
    return FileDigest(bytes, hex)
}
