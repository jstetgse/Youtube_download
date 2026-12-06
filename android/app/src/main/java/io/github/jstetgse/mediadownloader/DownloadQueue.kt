package io.github.jstetgse.mediadownloader

import android.content.Context
import android.net.Uri
import androidx.room.Room
import androidx.room.withTransaction
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

internal data class Registration(val added: Int, val issues: List<String>)
internal data class RunningDownload(val id: String, val status: String, val fraction: Float?, val eta: Long?, val speed: String? = null)

internal class DownloadQueue internal constructor(
    context: Context,
    private val database: QueueDatabase = Room.databaseBuilder(context, QueueDatabase::class.java, "downloads.db")
        .addMigrations(QUEUE_1_TO_2).build(),
) {
    private val dao = database.queue()
    private val commands = Mutex()
    val storage = DownloadStorage(context)
    val engine = DownloadEngine(context)
    val converter = LocalConverter(context, engine)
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
        restored = true
    }

    suspend fun register(input: String, format: OutputFormat, quality: Int?, title: String? = null): Registration =
        commands.withLock {
            if (input.length > 65536 || input.lineSequence().count() > 250) {
                return@withLock Registration(0, listOf("한 번에 250줄, 최대 65,536자까지 등록할 수 있습니다."))
            }
            var added = 0
            val issues = mutableListOf<String>()
            for ((index, line) in input.lineSequence().withIndex()) {
                if (line.isBlank()) continue
                val url = line.takeIf { it.length <= 2048 }?.let(YouTubeLink::canonical)
                if (url == null) {
                    issues += (index + 1).toString() + "행: 유효한 단일 YouTube 영상 링크를 입력하세요."
                    continue
                }
                val videoId = url.substringAfter("?v=")
                if (hasEquivalent(videoId, format.name, quality)) {
                    issues += (index + 1).toString() + "행: 같은 옵션의 작업이나 완료 파일이 있습니다."
                    continue
                }
                if (dao.tasks().count { it.state == TaskState.WAITING || it.state == TaskState.RUNNING } >= 100) {
                    issues += "대기 중인 작업은 최대 100개입니다."
                    break
                }
                dao.insert(DownloadTask(UUID.randomUUID().toString(), dao.lastPosition() + 1, videoId, url, format.name, quality, title))
                added++
            }
            Registration(added, issues)
        }

    private suspend fun hasEquivalent(videoId: String, format: String, quality: Int?, except: String? = null): Boolean {
        for (row in dao.equivalents(videoId, format, quality)) {
            if (row.id == except) continue
            if (isLive(row.state) || (row.receiptUri != null && row.state != TaskState.DONE)) return true
            if (row.state == TaskState.DONE && storage.savedState(row, verify = false) != SavedState.MISSING) return true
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
            dao.insert(DownloadTask(UUID.randomUUID().toString(), dao.lastPosition() + 1, uri, uri,
                format.name, null, title, localOptions = encoded))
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
            settle(row, TaskState.CANCELLED, null)
        }
        database.withTransaction {
            dao.cancelWaiting()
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
            QueueEdit.RETRY -> {
                if (isLive(row.state) || row.state == TaskState.DONE) return@withLock "이미 대기 중이거나 완료된 작업입니다."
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
            next.copy(state = TaskState.RUNNING, error = null).also { dao.update(it) }
        }
    }

    suspend fun recordReceipt(id: String, title: String, receipt: SaveReceipt) = commands.withLock {
        val row = checkNotNull(dao.task(id))
        check(row.state == TaskState.RUNNING)
        dao.update(row.copy(title = title, receiptUri = receipt.uri.toString(),
            receiptBytes = receipt.digest.bytes, receiptSha256 = receipt.digest.sha256))
    }

    suspend fun finish(id: String, outcome: String, error: String? = null) = commands.withLock {
        val row = dao.task(id) ?: return@withLock
        if (row.state != TaskState.RUNNING) return@withLock
        val result = if (outcome == TaskState.DONE) row.copy(state = TaskState.DONE) else resolve(row, outcome, error)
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
            when (storage.savedState(row, verify = true)) {
                SavedState.VERIFIED -> return row.copy(state = TaskState.DONE, error = null)
                SavedState.CHANGED -> return row.copy(
                    state = TaskState.INTERRUPTED,
                    error = "게시된 파일의 내용이 달라 복구를 중단했습니다.",
                )
                SavedState.MISSING, SavedState.PENDING -> storage.clearPending(row.id)
            }
            row.copy(state = outcome, error = error, receiptUri = null, receiptBytes = null, receiptSha256 = null)
        } catch (exception: Exception) {
            if (exception is kotlinx.coroutines.CancellationException) throw exception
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

internal enum class QueueEdit { RETRY, REMOVE, UP, DOWN }

internal fun DownloadTask.savedUri(): Uri? = receiptUri?.let(Uri::parse)?.takeIf { state == TaskState.DONE }
