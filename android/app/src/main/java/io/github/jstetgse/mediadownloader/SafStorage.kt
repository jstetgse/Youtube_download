package io.github.jstetgse.mediadownloader

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File

internal class StoragePermissionLost(cause: Throwable? = null) :
    Exception("저장 폴더에 접근할 수 없습니다. 작업에서 저장 위치를 다시 선택하세요.", cause)

internal class SafStorage(context: Context) {
    private val resolver = context.contentResolver

    fun sameTree(first: Uri, second: Uri): Boolean =
        first.authority == second.authority && DocumentsContract.isTreeUri(first) &&
            DocumentsContract.isTreeUri(second) && DocumentsContract.getTreeDocumentId(first) == DocumentsContract.getTreeDocumentId(second)

    fun hasReadAccess(tree: Uri): Boolean =
        resolver.persistedUriPermissions.any { it.isReadPermission && sameTree(it.uri, tree) }

    suspend fun remember(tree: Uri): StorageChoice = withContext(Dispatchers.IO) {
        val parent = parent(tree)
        val existing = resolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission && it.isWritePermission }
        val mode = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try {
            resolver.takePersistableUriPermission(tree, mode)
            val folder = info(parent) ?: throw StoragePermissionLost()
            check(folder.flags and Document.FLAG_DIR_SUPPORTS_CREATE != 0) { "파일을 만들 수 있는 폴더를 선택하세요." }
            StorageChoice(tree, folder.name)
        } catch (failure: Exception) {
            if (!existing) runCatching { resolver.releasePersistableUriPermission(tree, mode) }
            if (failure is SecurityException) throw StoragePermissionLost(failure)
            throw failure
        }
    }

    suspend fun stage(task: DownloadTask, source: File, format: OutputFormat): SaveReceipt = withContext(Dispatchers.IO) {
        val tree = Uri.parse(checkNotNull(task.folderUri))
        val folder = checkedParent(tree)
        val name = temporaryName(task)
        val old = child(folder, tree, name)
        if (old != null && !DocumentsContract.deleteDocument(resolver, old)) throw StoragePermissionLost()
        val file = try {
            DocumentsContract.createDocument(resolver, folder, format.mimeType, name) ?: throw StoragePermissionLost()
        } catch (failure: SecurityException) { throw StoragePermissionLost(failure) }
        try {
            val row = checkNotNull(info(file))
            check(row.name == name && row.flags and Document.FLAG_SUPPORTS_RENAME != 0 &&
                row.flags and Document.FLAG_SUPPORTS_DELETE != 0) { "이 폴더는 안전한 임시 저장과 이름 변경을 지원하지 않습니다." }
            val descriptor = resolver.openFileDescriptor(file, "w") ?: throw StoragePermissionLost()
            val digest = ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { output ->
                source.inputStream().use { input ->
                    fingerprint(input, output, coroutineContext::ensureActive)
                }.also { output.fd.sync() }
            }
            val read = resolver.openInputStream(file)?.use { fingerprint(it, checkActive = coroutineContext::ensureActive) }
            check(digest == read && digest.bytes > 0) { "저장 파일 무결성 검증에 실패했습니다." }
            SaveReceipt(file, digest)
        } catch (failure: Exception) {
            runCatching { DocumentsContract.deleteDocument(resolver, file) }
            if (failure is SecurityException) throw StoragePermissionLost(failure)
            throw failure
        }
    }

    suspend fun publish(task: DownloadTask, receipt: SaveReceipt, finalName: String): Uri = withContext(Dispatchers.IO) {
        val tree = Uri.parse(checkNotNull(task.folderUri))
        val directory = checkedParent(tree)
        check(child(directory, tree, finalName) == null) { "저장 폴더에 같은 이름의 파일이 있습니다." }
        val published = DocumentsContract.renameDocument(resolver, receipt.uri, finalName) ?: throw StoragePermissionLost()
        check(info(published)?.name == finalName) { "저장 공급자가 최종 이름을 변경했습니다." }
        val verify = resolver.openInputStream(published)?.use { fingerprint(it, checkActive = coroutineContext::ensureActive) }
        check(verify == receipt.digest) { "최종 저장 파일이 원본과 일치하지 않습니다." }
        published
    }

    suspend fun recover(task: DownloadTask): Pair<SavedState, Uri?> = withContext(Dispatchers.IO) {
        val tree = Uri.parse(checkNotNull(task.folderUri))
        val folder = checkedParent(tree)
        val name = task.safFinalName ?: return@withContext SavedState.MISSING to null
        // A rename can invalidate the temporary document ID, including on ExternalStorageProvider.
        val saved = child(folder, tree, name)
        if (saved != null) {
            val current = resolver.openInputStream(saved)?.use { fingerprint(it, checkActive = coroutineContext::ensureActive) }
            val intact = current?.bytes == task.receiptBytes && current?.sha256 == task.receiptSha256
            return@withContext if (intact) SavedState.VERIFIED to saved else SavedState.CHANGED to null
        }
        SavedState.MISSING to null
    }

    suspend fun clearPending(task: DownloadTask) = withContext(Dispatchers.IO) {
        val tree = Uri.parse(checkNotNull(task.folderUri))
        val folder = checkedParent(tree)
        val pending = child(folder, tree, temporaryName(task))
        if (pending != null && !DocumentsContract.deleteDocument(resolver, pending)) throw StoragePermissionLost()
    }

    suspend fun exists(task: DownloadTask): Boolean = withContext(Dispatchers.IO) {
        val uri = task.receiptUri?.let(Uri::parse) ?: return@withContext false
        try {
            info(uri) != null && resolver.openInputStream(uri)?.use { true } == true
        } catch (_: java.io.FileNotFoundException) { false }
    }

    suspend fun location(task: DownloadTask): String? = withContext(Dispatchers.IO) {
        val uri = task.savedUri() ?: return@withContext null
        val file = info(uri) ?: return@withContext null
        val name = task.folderLabel ?: "사용자 지정 폴더"
        name + " / " + file.name
    }

    suspend fun delete(task: DownloadTask): Boolean = withContext(Dispatchers.IO) {
        val uri = task.savedUri() ?: return@withContext false
        DocumentsContract.deleteDocument(resolver, uri)
    }

    private data class Entry(val name: String, val flags: Int)
    private fun info(uri: Uri): Entry? = try {
        resolver.query(uri, arrayOf(Document.COLUMN_DISPLAY_NAME, Document.COLUMN_FLAGS), null, null, null)
            ?.use { if (it.moveToFirst()) Entry(it.getString(0).orEmpty(), it.getInt(1)) else null }
    } catch (_: java.io.FileNotFoundException) {
        null
    } catch (failure: IllegalArgumentException) {
        // ExternalStorageProvider may include the missing-file cause in a Binder exception message.
        if (failure.message?.contains("java.io.FileNotFoundException") == true) null else throw failure
    }

    private fun parent(tree: Uri) = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))

    private fun checkedParent(tree: Uri): Uri {
        if (resolver.persistedUriPermissions.none { it.uri == tree && it.isReadPermission && it.isWritePermission }) {
            throw StoragePermissionLost()
        }
        val uri = parent(tree)
        try {
            if (info(uri) == null) throw StoragePermissionLost()
        } catch (failure: SecurityException) { throw StoragePermissionLost(failure) }
        return uri
    }

    private fun child(folder: Uri, tree: Uri, name: String): Uri? {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(folder, DocumentsContract.getDocumentId(folder))
        return resolver.query(children, arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME), null, null, null)
            ?.use { rows ->
                var match: Uri? = null
                while (rows.moveToNext()) if (rows.getString(1) == name) {
                    check(match == null) { "저장 폴더에 동일한 이름이 여러 개 있습니다." }
                    match = DocumentsContract.buildDocumentUriUsingTree(tree, rows.getString(0))
                }
                match
            }
    }

    private fun temporaryName(task: DownloadTask) = "MediaDownloaderPending-" + task.id + "." + task.format.lowercase()
}

internal fun safFileName(title: String, task: DownloadTask, format: OutputFormat): String =
    title.replace(Regex("[\\p{Cntrl}/\\\\:*?\"<>|]"), "_").trim().take(115).ifBlank { "Media Downloader" } +
        " [" + task.id + "]." + format.extension
