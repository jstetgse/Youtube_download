package io.github.jstetgse.mediadownloader

import android.content.Context
import android.net.Uri
import androidx.room.Room
import androidx.room.withTransaction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID
import java.io.File
import java.io.FileOutputStream

internal data class Registration(val added: Int, val issues: List<String>)
internal data class RunningDownload(val id: String, val status: String, val fraction: Float?, val eta: Long?, val speed: String? = null)

internal class DownloadQueue internal constructor(
    context: Context,
    private val database: QueueDatabase = Room.databaseBuilder(context, QueueDatabase::class.java, "downloads.db")
        .addMigrations(QUEUE_1_TO_2, QUEUE_2_TO_3, QUEUE_3_TO_4).build(),
) {
    private val dao = database.queue()
    private val commands = Mutex()
    val storage = DownloadStorage(context)
    val settings = StageSettings(context)
    val saf = SafStorage(context)
    val engine = DownloadEngine(context)
    val converter = LocalConverter(context, engine)
    private val musicHttp = MusicHttp()
    val music = MusicBrainzClient(musicHttp)
    val artwork = MusicArtwork(context, engine, musicHttp)
    val reviews = dao.observeReviews()
    val tasks = dao.observeTasks()
    val status = dao.observeStatus()
    private val mutableProgress = MutableStateFlow<RunningDownload?>(null)
    val progress = mutableProgress.asStateFlow()
    private var restored = false

    suspend fun restore() = commands.withLock {
        if (restored) return@withLock
        val previous = dao.status()?.mode
        val mode = if (previous == null || previous == QueueMode.IDLE.name) QueueMode.IDLE else QueueMode.PAUSED
        dao.putStatus(QueueStatus(mode = mode.name))
        for (task in dao.tasks()) {
            if (task.state == TaskState.RUNNING || task.state == TaskState.INTERRUPTED) {
                settle(task, TaskState.INTERRUPTED, "작업이 중단되었습니다. 대기열 재개를 선택하세요.")
            }
        }
        val keepWork = dao.tasks().filter { it.state !in listOf(TaskState.DONE, TaskState.CANCELLED) }
        storage.cleanStartup(keepWork.mapTo(mutableSetOf()) { it.id })
        artwork.clean(dao.reviews().mapTo(mutableSetOf()) { it.id })
        restored = true
    }

    suspend fun createMusicReviews(input: String): List<String> = commands.withLock {
        val rows = dao.reviews()
        val issues = mutableListOf<String>()
        val known = rows.mapTo(mutableSetOf()) { it.url }
        var position = rows.lastOrNull()?.position ?: 0
        for ((index, line) in input.lineSequence().take(250).withIndex()) {
            if (line.isBlank()) continue
            val link = YouTubeLink.canonical(line)
            if (link == null) {
                issues += (index + 1).toString() + "행: 유효한 영상 링크를 입력하세요."
                continue
            }
            if (link in known) continue
            if (known.size >= 100) {
                issues += "검토 초안은 최대 100곡까지 저장할 수 있습니다."
                break
            }
            known.add(link)
            dao.saveReview(MusicReview(UUID.randomUUID().toString(), link, ++position, null, null, false))
        }
        issues
    }

    suspend fun review(id: String) = dao.review(id)
    suspend fun reviewRows() = dao.reviews()

    suspend fun saveMusicReview(id: String, details: MusicDetails, title: String? = null, confirmed: Boolean = false) =
        commands.withLock {
            val row = dao.review(id) ?: return@withLock
            dao.saveReview(row.copy(metadata = details.encode(), title = title ?: row.title, confirmed = confirmed))
            artwork.prune(id, details.cover)
        }

    suspend fun deleteMusicReview(id: String) = commands.withLock {
        dao.deleteReview(id)
        artwork.remove(id)
    }

    suspend fun registerMusic(): Registration = commands.withLock {
        var count = 0
        val issues = mutableListOf<String>()
        val format = OutputFormat.MP3.name
        val defaults = settings.value
        for (review in dao.reviews().filter { it.confirmed }) {
            val details = MusicDetails.decode(review.metadata)
            val video = review.url.substringAfter("?v=")
            if (hasEquivalent(video, format, null)) {
                issues += (review.title ?: video) + ": 이미 작업이나 완료 파일이 있습니다."
                continue
            }
            if (dao.tasks().count { isLive(it.state) } >= 100) {
                issues += "대기 중인 작업은 최대 100개입니다."
                break
            }
            val id = UUID.randomUUID().toString()
            try {
                if (!details.untagged) details.cover?.let { cover ->
                    val bytes = artwork.bytes(review.id, cover)
                    val folder = storage.prepare(id)
                    withContext(Dispatchers.IO) {
                        FileOutputStream(File(folder, "music-cover")).use { it.write(bytes); it.fd.sync() }
                    }
                }
                database.withTransaction {
                    dao.insert(DownloadTask(id, dao.lastPosition() + 1, video, review.url, format, null, review.title,
                        music = details.takeUnless { it.untagged }?.encode(), folderUri = defaults.folder,
                        folderLabel = defaults.folderLabel, audioKbps = defaults.mp3))
                    dao.deleteReview(review.id)
                }
            } catch (failure: Exception) {
                if (failure is kotlinx.coroutines.CancellationException) throw failure
                storage.cleanWork(id)
                issues += (review.title ?: video) + ": " + safeFailureText(failure.message, "등록에 실패했습니다.")
                continue
            }
            artwork.remove(review.id)
            count++
        }
        Registration(count, issues)
    }

    suspend fun markMusicOriginal(id: String, bytes: Long) = commands.withLock {
        val row = dao.task(id) ?: return@withLock
        if (row.music != null && row.state == TaskState.RUNNING && row.musicOriginalBytes == null) {
            dao.update(row.copy(musicOriginalBytes = bytes))
        }
    }

    suspend fun register(input: String, format: OutputFormat, quality: Int?, title: String? = null): Registration =
        commands.withLock {
            if (input.length > 65536 || input.lineSequence().count() > 250) {
                return@withLock Registration(0, listOf("한 번에 250줄, 최대 65,536자까지 등록할 수 있습니다."))
            }
            var added = 0
            val defaults = settings.value
            val selectedQuality = if (format == OutputFormat.MP4) quality ?: defaults.height else null
            val issues = mutableListOf<String>()
            for ((index, line) in input.lineSequence().withIndex()) {
                if (line.isBlank()) continue
                val url = line.takeIf { it.length <= 2048 }?.let(YouTubeLink::canonical)
                if (url == null) {
                    issues += (index + 1).toString() + "행: 유효한 단일 YouTube 영상 링크를 입력하세요."
                    continue
                }
                val videoId = url.substringAfter("?v=")
                if (hasEquivalent(videoId, format.name, selectedQuality)) {
                    issues += (index + 1).toString() + "행: 같은 옵션의 작업이나 완료 파일이 있습니다."
                    continue
                }
                if (dao.tasks().count { it.state == TaskState.WAITING || it.state == TaskState.RUNNING } >= 100) {
                    issues += "대기 중인 작업은 최대 100개입니다."
                    break
                }
                dao.insert(DownloadTask(UUID.randomUUID().toString(), dao.lastPosition() + 1, videoId, url,
                    format.name, selectedQuality, title, folderUri = defaults.folder, folderLabel = defaults.folderLabel,
                    audioKbps = defaults.mp3.takeIf { format == OutputFormat.MP3 }))
                added++
            }
            Registration(added, issues)
        }

    private suspend fun hasEquivalent(videoId: String, format: String, quality: Int?, except: String? = null): Boolean {
        for (row in dao.equivalents(videoId, format, quality)) {
            if (row.id == except) continue
            if (isLive(row.state) || row.state == TaskState.TAG_REVIEW ||
                (row.receiptUri != null && row.state != TaskState.DONE)) return true
            if (row.state == TaskState.DONE && (if (row.folderUri == null) storage.savedState(row, verify = false) != SavedState.MISSING
                else try { saf.exists(row) } catch (_: SecurityException) { true })) return true
        }
        return false
    }

    suspend fun registerLocal(selection: LocalSelection, format: OutputFormat, options: LocalOptions): Registration =
        commands.withLock {
            conversionPlan(selection.info, format, options)
            val uri = selection.uri.toString()
            val encoded = options.encode()
            val rows = dao.tasks()
            if (rows.any { it.url == uri && it.format == format.name && it.localOptions == encoded && isLive(it.state) }) {
                return@withLock Registration(0, listOf("같은 원본과 설정의 변환 작업이 이미 있습니다."))
            }
            if (rows.count { isLive(it.state) } >= 100) {
                return@withLock Registration(0, listOf("대기 중인 작업은 최대 100개입니다."))
            }
            val title = selection.name.substringBeforeLast('.', selection.name)
            val defaults = settings.value
            dao.insert(DownloadTask(UUID.randomUUID().toString(), dao.lastPosition() + 1, uri, uri,
                format.name, null, title, localOptions = encoded, folderUri = defaults.folder, folderLabel = defaults.folderLabel))
            Registration(1, emptyList())
        }

    suspend fun setEncoder(id: String, encoder: String) = commands.withLock {
        val row = dao.task(id) ?: return@withLock
        if (row.state == TaskState.RUNNING) dao.update(row.copy(encoderLabel = encoder))
    }

    suspend fun activate(recoverInterrupted: Boolean) = commands.withLock {
        database.withTransaction {
            if (recoverInterrupted) dao.resumeInterrupted()
            dao.putStatus(QueueStatus(mode = QueueMode.ACTIVE.name))
        }
    }

    suspend fun beginFromDownload() = commands.withLock {
        if (dao.status()?.mode in listOf(QueueMode.IDLE.name, QueueMode.ACTIVE.name)) {
            dao.putStatus(QueueStatus(mode = QueueMode.ACTIVE.name))
        }
    }

    suspend fun setTitle(id: String, title: String) = commands.withLock {
        val row = dao.task(id) ?: return@withLock
        if (row.state == TaskState.RUNNING) dao.update(row.copy(title = title))
    }

    suspend fun pause() = commands.withLock {
        database.withTransaction {
            val mode = if (dao.active() == null) QueueMode.PAUSED else QueueMode.PAUSE_AFTER_CURRENT
            dao.putStatus(QueueStatus(mode = mode.name))
        }
    }

    suspend fun timeout() = commands.withLock {
        dao.putStatus(QueueStatus(mode = QueueMode.PAUSED.name))
    }

    suspend fun cancelWaiting() = commands.withLock {
        for (row in dao.tasks().filter { it.state == TaskState.INTERRUPTED && it.receiptUri != null }) {
            settle(row, if (row.musicOriginalBytes == null) TaskState.CANCELLED else TaskState.TAG_REVIEW, null)
        }
        database.withTransaction {
            dao.cancelWaiting()
            dao.cancelPendingTags()
            dao.putStatus(QueueStatus(mode = QueueMode.PAUSED.name))
        }
        for (row in dao.tasks().filter { it.state == TaskState.CANCELLED }) storage.cleanWork(row.id)
    }

    suspend fun edit(id: String, action: QueueEdit): String? = commands.withLock {
        var row = dao.task(id) ?: return@withLock "작업을 찾을 수 없습니다."
        if (row.state == TaskState.RUNNING) return@withLock "실행 중인 작업은 현재 작업 취소를 사용하세요."
        if (row.state != TaskState.DONE && row.receiptUri != null) {
            settle(row, TaskState.INTERRUPTED, row.error)
            row = dao.task(id) ?: return@withLock "작업을 찾을 수 없습니다."
            if (row.state != TaskState.DONE && row.receiptUri != null) return@withLock "이전 저장 결과를 확인할 수 없습니다."
        }
        when (action) {
            QueueEdit.RETRY_TAG, QueueEdit.SAVE_ORIGINAL -> {
                if (row.state != TaskState.TAG_REVIEW || row.musicOriginalBytes == null) {
                    return@withLock "보존된 MP3 작업만 선택할 수 있습니다."
                }
                dao.update(row.copy(state = TaskState.WAITING, error = null, position = dao.lastPosition() + 1,
                    originalOnly = action == QueueEdit.SAVE_ORIGINAL))
            }
            QueueEdit.RETRY -> {
                if (isLive(row.state) || row.state in listOf(TaskState.DONE, TaskState.TAG_REVIEW)) {
                    return@withLock "이미 대기 중이거나 완료된 작업입니다."
                }
                val duplicate = if (row.isLocal) {
                    dao.equivalents(row.videoId, row.format, row.quality).any {
                        it.id != row.id && it.localOptions == row.localOptions && isLive(it.state)
                    }
                } else hasEquivalent(row.videoId, row.format, row.quality, row.id)
                if (duplicate) return@withLock "같은 옵션의 작업이나 완료 파일이 있습니다."
                if (dao.tasks().count { isLive(it.state) } >= 100) return@withLock "대기 중인 작업은 최대 100개입니다."
                dao.update(row.copy(state = TaskState.WAITING, error = null, position = dao.lastPosition() + 1))
            }
            QueueEdit.REMOVE -> {
                if (row.state == TaskState.DONE) return@withLock "완료한 파일은 다운로드 폴더에서 관리하세요."
                storage.cleanWork(id)
                dao.delete(id)
            }
            QueueEdit.UP, QueueEdit.DOWN -> {
                val waiting = dao.tasks().filter { it.state == TaskState.WAITING }
                val index = waiting.indexOfFirst { it.id == id }
                if (index < 0) return@withLock "대기 중인 작업만 이동할 수 있습니다."
                val neighbor = waiting.getOrNull(index + if (action == QueueEdit.UP) -1 else 1) ?: return@withLock null
                database.withTransaction {
                    dao.update(row.copy(position = neighbor.position))
                    dao.update(neighbor.copy(position = row.position))
                }
            }
        }
        null
    }

    suspend fun claim(): DownloadTask? = commands.withLock {
        database.withTransaction {
            if (dao.status()?.mode != QueueMode.ACTIVE.name || dao.active() != null) return@withTransaction null
            val next = dao.next()
            if (next == null) {
                dao.putStatus(QueueStatus(mode = QueueMode.IDLE.name))
                return@withTransaction null
            }
            next.copy(state = TaskState.RUNNING, error = null, startedAt = next.startedAt ?: System.currentTimeMillis()).also { dao.update(it) }
        }
    }

    suspend fun recordReceipt(id: String, title: String, receipt: SaveReceipt, finalName: String? = null) = commands.withLock {
        val row = checkNotNull(dao.task(id))
        check(row.state == TaskState.RUNNING)
        dao.update(row.copy(title = title, receiptUri = receipt.uri.toString(),
            receiptBytes = receipt.digest.bytes, receiptSha256 = receipt.digest.sha256, safFinalName = finalName))
    }

    suspend fun updatePublishedUri(id: String, uri: Uri) = commands.withLock {
        val row = checkNotNull(dao.task(id))
        check(row.state == TaskState.RUNNING)
        dao.update(row.copy(receiptUri = uri.toString()))
    }

    suspend fun canUpdate() = commands.withLock { dao.active() == null && dao.status()?.mode != QueueMode.ACTIVE.name }

    suspend fun <T> whileQueueIdle(action: suspend () -> T): T = commands.withLock {
        check(dao.active() == null && dao.status()?.mode != QueueMode.ACTIVE.name) { "작업을 마치거나 대기열을 일시정지한 뒤 다시 시도하세요." }
        action()
    }

    suspend fun setFolder(id: String?, choice: StorageChoice) = commands.withLock {
        if (id == null) {
            settings.change { it.copy(folder = choice.uri?.toString(), folderLabel = choice.label.takeIf { _ -> choice.uri != null }) }
            return@withLock
        }
        val task = checkNotNull(dao.task(id))
        val recovery = task.state == TaskState.FAILED && task.error?.contains("저장 폴더") == true
        check(task.state == TaskState.WAITING && task.startedAt == null || recovery) {
            "실행 전 작업 또는 저장 폴더 접근에 실패한 작업만 변경할 수 있습니다."
        }
        if (recovery && task.receiptUri != null) {
            check(task.folderUri == choice.uri?.toString()) { "저장 결과 확인을 위해 기존 폴더 접근 권한을 먼저 복원하세요." }
            settle(task, TaskState.FAILED, null)
        } else {
            dao.update(task.copy(folderUri = choice.uri?.toString(), folderLabel = choice.label, error = null))
        }
    }

    suspend fun hideHistory(id: String) = commands.withLock {
        val task = checkNotNull(dao.task(id))
        check(task.state in listOf(TaskState.DONE, TaskState.FAILED, TaskState.CANCELLED))
        dao.update(task.copy(historyHidden = true))
    }

    suspend fun deleteHistoryFile(id: String) = commands.withLock {
        val task = checkNotNull(dao.task(id))
        check(task.savedUri() != null)
        val deleted = if (task.folderUri == null) storage.deleteSaved(task) else saf.delete(task)
        check(deleted) { "파일을 삭제할 수 없습니다." }
        dao.update(task.copy(receiptUri = null, receiptBytes = null, receiptSha256 = null))
    }

    suspend fun fileState(task: DownloadTask): String = try {
        if (task.receiptUri == null) "파일을 찾을 수 없음"
        else if (task.folderUri != null) {
            if (!saf.hasReadAccess(Uri.parse(task.folderUri))) "저장소 접근 권한 없음"
            else if (saf.exists(task)) saf.location(task) ?: "파일을 찾을 수 없음" else "파일을 찾을 수 없음"
        } else storage.savedLocation(task) ?: "파일을 찾을 수 없음"
    } catch (_: SecurityException) {
        "저장소 접근 권한 없음"
    } catch (_: Exception) {
        "저장 위치 확인 불가"
    }

    suspend fun restoreHistoryAccess(id: String, selected: Uri): String = commands.withLock {
        val task = checkNotNull(dao.task(id))
        val tree = task.folderUri?.let(Uri::parse)
        check(task.state == TaskState.DONE && task.receiptUri != null && tree != null) { "복원할 저장 기록을 찾지 못했습니다." }
        check(saf.sameTree(tree, selected)) { "이 파일을 저장한 기존 폴더를 선택하세요." }
        saf.remember(selected)
        fileState(task)
    }

    suspend fun usage(): StorageUsage = commands.withLock {
        val rows = dao.tasks()
        val active = rows.filter { it.state !in listOf(TaskState.DONE, TaskState.CANCELLED, TaskState.TAG_REVIEW) }
        val pending = rows.filter { it.state == TaskState.TAG_REVIEW }
        StorageUsage(active.sumOf { storage.workBytes(it.id) }, music.cacheBytes(),
            dao.reviews().sumOf { artwork.reviewSize(it.id) }, pending.sumOf { storage.workBytes(it.id) })
    }

    suspend fun clearCaches() = commands.withLock {
        music.clearCache()
        for (row in dao.tasks().filter { it.state == TaskState.DONE || it.state == TaskState.CANCELLED }) storage.cleanWork(row.id)
    }

    suspend fun finish(id: String, outcome: String, error: String? = null) = commands.withLock {
        val row = dao.task(id) ?: return@withLock
        if (row.state != TaskState.RUNNING) return@withLock
        val result = when {
            outcome == TaskState.DONE -> row.copy(state = TaskState.DONE, completedAt = System.currentTimeMillis())
            outcome == TaskState.CANCELLED && row.musicOriginalBytes != null ->
                resolve(row, TaskState.TAG_REVIEW, "음악 처리를 취소했습니다. 원본 MP3가 보존되었습니다.")
            else -> resolve(row, outcome, error)
        }
        database.withTransaction {
            dao.update(result)
            if (dao.status()?.mode == QueueMode.PAUSE_AFTER_CURRENT.name ||
                result.state == TaskState.INTERRUPTED || error == SPACE_ERROR
            ) dao.putStatus(QueueStatus(mode = QueueMode.PAUSED.name))
        }
        if (result.state == TaskState.DONE || result.state == TaskState.CANCELLED) storage.cleanWork(id)
    }

    fun report(value: RunningDownload?) {
        mutableProgress.value = value
    }

    private suspend fun settle(row: DownloadTask, outcome: String, error: String?) {
        val result = resolve(row, outcome, error)
        dao.update(result)
        if (result.state == TaskState.DONE || result.state == TaskState.CANCELLED) storage.cleanWork(row.id)
    }

    private suspend fun resolve(row: DownloadTask, outcome: String, error: String?): DownloadTask {
        return try {
            if (row.folderUri != null) {
                val (status, uri) = saf.recover(row)
                if (status == SavedState.VERIFIED) return row.copy(state = TaskState.DONE, error = null,
                    receiptUri = uri.toString(), completedAt = row.completedAt ?: System.currentTimeMillis())
                if (status == SavedState.CHANGED) return row.copy(state = TaskState.FAILED,
                    error = "저장 폴더의 게시 파일이 변경되었습니다. 원본 MP3 또는 변환 파일을 보존했습니다.")
                saf.clearPending(row)
                return row.copy(state = outcome, error = error, receiptUri = null, receiptBytes = null,
                    receiptSha256 = null, safFinalName = null)
            }
            when (storage.savedState(row, verify = true)) {
                SavedState.VERIFIED -> return row.copy(state = TaskState.DONE, error = null,
                    completedAt = row.completedAt ?: System.currentTimeMillis())
                SavedState.CHANGED -> return row.copy(
                    state = TaskState.INTERRUPTED,
                    error = "게시된 파일의 내용이 달라 복구를 중단했습니다.",
                )
                SavedState.MISSING, SavedState.PENDING -> storage.clearPending(row.id)
            }
            row.copy(state = outcome, error = error, receiptUri = null, receiptBytes = null, receiptSha256 = null)
        } catch (exception: Exception) {
            if (exception is kotlinx.coroutines.CancellationException) throw exception
            if (exception is StoragePermissionLost || exception is SecurityException)
                return row.copy(state = TaskState.FAILED, error = StoragePermissionLost().message)
            row.copy(state = TaskState.INTERRUPTED, error = "이전 저장 결과를 확인하지 못했습니다.")
        }
    }

    private fun isLive(state: String): Boolean = state == TaskState.WAITING || state == TaskState.RUNNING ||
        state == TaskState.INTERRUPTED

    companion object {
        const val SPACE_ERROR = "저장 공간이 부족합니다. 공간을 확보한 뒤 재시도하세요."
        @Volatile private var instance: DownloadQueue? = null

        fun get(context: Context): DownloadQueue = instance ?: synchronized(this) {
            instance ?: DownloadQueue(context.applicationContext).also { instance = it }
        }
    }
}

internal enum class QueueEdit { RETRY, REMOVE, UP, DOWN, RETRY_TAG, SAVE_ORIGINAL }

internal fun DownloadTask.savedUri(): Uri? = receiptUri?.let(Uri::parse)?.takeIf { state == TaskState.DONE }
