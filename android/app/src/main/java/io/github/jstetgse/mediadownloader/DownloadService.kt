package io.github.jstetgse.mediadownloader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.IBinder
import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.RandomAccessFile
import kotlin.math.roundToInt

internal enum class QueueCommand { START, RESUME, PAUSE, CANCEL_CURRENT, CANCEL_ALL }

class DownloadService : Service() {
    private sealed interface Event {
        data class Command(val value: QueueCommand, val startId: Int, val taskId: String?) : Event
        data class Finished(val id: String) : Event
    }

    private class Active(val task: DownloadTask) {
        lateinit var job: Job
        var cancelledByUser = false
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val events = Channel<Event>(Channel.UNLIMITED)
    private val queue by lazy { DownloadQueue.get(this) }
    private val notifications by lazy { getSystemService(NotificationManager::class.java) }
    private var active: Active? = null
    private var lastHandledStart = 0
    private var timedOut = false
    private var lastNotice = 0L

    override fun onCreate() {
        super.onCreate()
        notifications.createNotificationChannel(
            NotificationChannel(CHANNEL, "다운로드 진행", NotificationManager.IMPORTANCE_LOW),
        )
        scope.launch {
            try {
                queue.restore()
                for (event in events) {
                    when (event) {
                        is Event.Command -> handle(event)
                        is Event.Finished -> if (active?.task?.id == event.id) active = null
                    }
                    if (!timedOut && active == null) {
                        val task = queue.claim()
                        if (task != null) startTask(task)
                        else if (stopSelfResult(lastHandledStart)) stopForeground(STOP_FOREGROUND_REMOVE)
                    }
                }
            } catch (exception: Exception) {
                if (exception is CancellationException) throw exception
                Log.e(TAG, "대기열 서비스를 시작하지 못했습니다.", exception)
                stopSelf()
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val command = QueueCommand.entries.find { it.name == intent?.action }
        if (command == null || timedOut) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        val current = active?.task
        startForeground(NOTIFICATION_ID, notice("대기열 확인 중", current?.id, current?.title))
        events.trySend(Event.Command(command, startId, intent?.getStringExtra(TASK_ID)))
        return START_NOT_STICKY
    }

    private suspend fun handle(event: Event.Command) {
        lastHandledStart = event.startId
        when (event.value) {
            QueueCommand.START -> queue.beginFromDownload()
            QueueCommand.RESUME -> queue.activate(recoverInterrupted = true)
            QueueCommand.PAUSE -> queue.pause()
            QueueCommand.CANCEL_CURRENT -> {
                val current = active
                if (current != null && current.task.id == event.taskId) {
                    current.cancelledByUser = true
                    current.job.cancel()
                }
            }
            QueueCommand.CANCEL_ALL -> {
                queue.cancelWaiting()
                active?.let {
                    it.cancelledByUser = true
                    it.job.cancel()
                }
            }
        }
    }

    private fun startTask(task: DownloadTask) {
        val current = Active(task)
        active = current
        report(task, "영상 정보 확인 중", force = true)
        current.job = scope.launch {
            var result = TaskState.INTERRUPTED
            var error: String? = "작업이 중단되었습니다. 대기열 재개를 선택하세요."
            try {
                download(task)
                result = TaskState.DONE
                error = null
            } catch (_: CancellationException) {
                if (current.cancelledByUser) {
                    result = TaskState.CANCELLED
                    error = "작업을 취소했습니다."
                } else if (timedOut) {
                    error = "Android의 백그라운드 서비스 시간 제한에 도달했습니다. 대기열을 재개하세요."
                }
            } catch (exception: Exception) {
                val offline = exception is NetworkUnavailable || !networkAvailable()
                result = if (offline) TaskState.INTERRUPTED else TaskState.FAILED
                error = when {
                    offline -> "인터넷 연결을 확인한 뒤 대기열을 재개하세요."
                    exception is InsufficientSpace || exception.message.orEmpty().contains("No space left", true) ->
                        DownloadQueue.SPACE_ERROR
                    else -> exception.message?.trim()?.take(420) ?: "다운로드에 실패했습니다. 재시도하세요."
                }
                Log.w(TAG, "다운로드 작업 실패", exception)
            } finally {
                try {
                    withContext(NonCancellable) { queue.finish(task.id, result, error) }
                } finally {
                    queue.report(null)
                    events.trySend(Event.Finished(task.id))
                }
            }
        }
    }

    private suspend fun download(task: DownloadTask) {
        val storage = queue.storage
        val format = OutputFormat.valueOf(task.format)
        val work = storage.prepare(task.id)
        val ready = File(work, "ready." + format.extension)
        var title = task.title ?: task.videoId
        if (!ready.isFile) {
            if (!networkAvailable()) throw NetworkUnavailable()
            val info = queue.engine.inspect(task.url)
            title = info.title
            queue.setTitle(task.id, title)
            withContext(Dispatchers.IO) {
                // Only downloader continuation files are trusted after an unfinished post-processing step.
                work.listFiles()?.filter { file -> file.isFile && !isContinuationFile(file.name) }
                    ?.forEach { check(it.delete()) { "이전 임시 결과를 정리할 수 없습니다." } }
            }
            val checkedTask = task.copy(title = title)
            val source = queue.engine.download(info, format, task.quality, work) { update ->
                scope.launch {
                    if (active?.task?.id == task.id && !timedOut) {
                        report(
                            checkedTask, if (update.processing) "미디어 처리 중" else "다운로드 중",
                            update.percent?.div(100), update.etaSeconds,
                        )
                    }
                }
            }
            storage.validate(source, format)
            withContext(Dispatchers.IO) {
                RandomAccessFile(source, "rw").use { it.fd.sync() }
                coroutineContext.ensureActive()
                check(source.renameTo(ready)) { "검증한 임시 결과 파일을 보존할 수 없습니다." }
            }
        } else {
            storage.validate(ready, format)
        }
        report(task.copy(title = title), "파일 검증 및 저장 중", force = true)
        val receipt = storage.stage(task, ready, format)
        queue.recordReceipt(task.id, title, receipt)
        storage.publish(receipt.uri, title, format)
    }

    private fun report(task: DownloadTask, status: String, fraction: Float? = null, eta: Long? = null, force: Boolean = false) {
        queue.report(RunningDownload(task.id, status, fraction, eta))
        val now = SystemClock.elapsedRealtime()
        if (force || now - lastNotice >= 1000L) {
            lastNotice = now
            notifications.notify(NOTIFICATION_ID, notice(status, task.id, task.title, fraction, eta))
        }
    }

    private fun notice(status: String, id: String?, title: String?, fraction: Float? = null, eta: Long? = null): Notification {
        val launch = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val progressText = fraction?.let { " · " + (it * 100).roundToInt() + "%" }.orEmpty()
        val remaining = eta?.let { " · " + remainingTime(it) }.orEmpty()
        val builder = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title ?: "Media Downloader")
            .setContentText(status + progressText + remaining)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setContentIntent(launch)
            .setProgress(100, fraction?.let { (it * 100).roundToInt() } ?: 0, fraction == null)
        if (id != null) {
            val intent = commandIntent(this, QueueCommand.CANCEL_CURRENT, id).apply {
                data = android.net.Uri.fromParts("media-downloader-task", id, null)
            }
            val cancel = PendingIntent.getService(this, 1, intent, PendingIntent.FLAG_IMMUTABLE)
            builder.addAction(Notification.Action.Builder(null, "현재 작업 취소", cancel).build())
        }
        return builder.build()
    }

    private fun networkAvailable(): Boolean {
        val manager = getSystemService(ConnectivityManager::class.java)
        return manager.getNetworkCapabilities(manager.activeNetwork)
            ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        timedOut = true
        active?.job?.cancel()
        scope.launch {
            try {
                withTimeoutOrNull(1200) { queue.timeout() }
            } finally {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    override fun onDestroy() {
        events.close()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "active_downloads"
        private const val TAG = "MediaDownloader"
        private const val NOTIFICATION_ID = 101
        private const val TASK_ID = "task_id"

        internal fun commandIntent(context: Context, command: QueueCommand, id: String? = null): Intent =
            Intent(context, DownloadService::class.java).setAction(command.name).putExtra(TASK_ID, id)
    }
}

private class NetworkUnavailable : Exception()

internal fun isContinuationFile(name: String): Boolean =
    name.startsWith("result-") && (name.endsWith(".part") || name.endsWith(".ytdl") || ".part-Frag" in name)

internal fun remainingTime(seconds: Long): String =
    if (seconds < 60) "약 " + seconds + "초 남음" else "약 " + seconds / 60 + "분 " + seconds % 60 + "초 남음"
