package io.github.jstetgse.mediadownloader

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.provider.MediaStore.MediaColumns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

internal class DownloadStorage(context: Context) {
    private val resolver = context.contentResolver
    private val packageName = context.packageName
    private val workRoot = File(context.cacheDir, "verification-jobs")
    private val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    private val relativePath = Environment.DIRECTORY_DOWNLOADS + "/Media Downloader/"
    private val pendingPrefix = "MediaDownloaderVerificationPending-"

    fun makeWorkDirectory(): File {
        workRoot.mkdirs()
        return File.createTempFile("job-", ".tmp", workRoot).apply {
            check(delete() && mkdir()) { "임시 작업 폴더를 만들 수 없습니다." }
        }
    }

    @Suppress("DEPRECATION")
    suspend fun removeInterruptedWork() = withContext(Dispatchers.IO) {
        resolver.query(
            MediaStore.setIncludePending(collection),
            arrayOf(MediaColumns._ID, MediaColumns.OWNER_PACKAGE_NAME, MediaColumns.DISPLAY_NAME, MediaColumns.IS_PENDING),
            null,
            null,
            null,
        )?.use { results ->
            while (results.moveToNext()) {
                val name = results.getString(2)
                if (results.getString(1) == packageName && results.getInt(3) == 1 &&
                    name?.startsWith(pendingPrefix) == true
                ) {
                    resolver.delete(Uri.withAppendedPath(collection, results.getLong(0).toString()), null, null)
                }
            }
        }
        workRoot.listFiles()?.forEach { it.deleteRecursively() }
    }

    suspend fun save(source: File, title: String, format: OutputFormat): Uri = withContext(Dispatchers.IO) {
        val values = ContentValues().apply {
            put(MediaColumns.DISPLAY_NAME, pendingPrefix + UUID.randomUUID() + "." + format.extension)
            put(MediaColumns.MIME_TYPE, format.mimeType)
            put(MediaColumns.RELATIVE_PATH, relativePath)
            put(MediaColumns.IS_PENDING, 1)
        }
        val uri = checkNotNull(resolver.insert(collection, values)) { "다운로드 폴더에 파일을 만들 수 없습니다." }
        var published = false
        try {
            val descriptor = checkNotNull(resolver.openFileDescriptor(uri, "w"))
            ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { output ->
                source.inputStream().use { input ->
                    val buffer = ByteArray(256 * 1024)
                    while (true) {
                        coroutineContext.ensureActive()
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                    }
                    output.fd.sync()
                }
            }
            coroutineContext.ensureActive()
            val complete = ContentValues().apply {
                put(MediaColumns.DISPLAY_NAME, safeTitle(title) + "." + format.extension)
                put(MediaColumns.IS_PENDING, 0)
            }
            check(resolver.update(uri, complete, null, null) == 1) { "파일 저장을 완료하지 못했습니다." }
            published = true
            uri
        } finally {
            if (!published) runCatching { resolver.delete(uri, null, null) }
        }
    }

    private fun safeTitle(title: String): String =
        title.replace(Regex("[\\p{Cntrl}/\\\\:*?\"<>|]"), "_")
            .take(72).trim().trim('.').ifBlank { "Media Downloader" }
}
