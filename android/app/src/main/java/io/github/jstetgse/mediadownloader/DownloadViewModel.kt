package io.github.jstetgse.mediadownloader

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class SavedDownload(val uri: Uri, val format: OutputFormat)

internal data class DownloadScreenState(
    val input: String = "",
    val batchInput: String = "",
    val batch: Boolean = false,
    val batchFormat: OutputFormat = OutputFormat.MP4,
    val info: VideoInfo? = null,
    val quality: Int? = null,
    val message: String? = null,
    val error: String? = null,
    val busy: Boolean = true,
    val inspecting: Boolean = false,
    val local: Boolean = false,
    val localSource: LocalSelection? = null,
    val localFormat: OutputFormat = OutputFormat.MP4,
    val localOptions: LocalOptions = LocalOptions(),
)

internal class DownloadViewModel(private val application: Application) : AndroidViewModel(application) {
    private val queue = DownloadQueue.get(application)
    private val mutableState = MutableStateFlow(DownloadScreenState())
    val state = mutableState.asStateFlow()
    val tasks = queue.tasks.stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())
    val queueStatus = queue.status.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val progress = queue.progress
    private var operation: Job? = null
    private var pendingShare: String? = null

    init {
        viewModelScope.launch {
            try {
                queue.restore()
            } catch (exception: Exception) {
                showFailure(exception)
            } finally {
                finishOperation()
            }
        }
    }

    fun setMode(batch: Boolean) = mutableState.update { if (it.busy) it else it.copy(batch = batch, local = false) }
    fun openConverter() = mutableState.update { if (it.busy) it else it.copy(local = true, message = null, error = null) }
    fun setBatchFormat(format: OutputFormat) = mutableState.update { it.copy(batchFormat = format) }
    fun setBatchInput(value: String) = mutableState.update { it.copy(batchInput = value.take(65536), error = null) }
    fun setQuality(quality: Int) = mutableState.update { it.copy(quality = quality) }

    fun setInput(value: String) = mutableState.update {
        if (it.busy) it else it.copy(input = value.take(2048), info = null, message = null, error = null)
    }

    fun share(value: String) {
        val link = YouTubeLink.fromShare(value) ?: return
        if (state.value.busy) pendingShare = link else useShare(link)
    }

    private fun useShare(link: String) {
        setMode(false)
        setInput(link)
    }

    fun inspect() {
        val url = YouTubeLink.canonical(state.value.input)
        if (url == null) {
            mutableState.update { it.copy(error = "YouTube 또는 YouTube Music 영상 링크를 입력하세요.") }
            return
        }
        runOperation(inspecting = true) {
            val info = queue.engine.inspect(url)
            mutableState.update { it.copy(info = info, quality = info.qualities.firstOrNull()) }
        }
    }

    fun cancelInspection() {
        if (state.value.inspecting) operation?.cancel()
    }

    fun download(format: OutputFormat, start: Boolean) {
        val current = state.value
        val video = current.info ?: return
        val quality = if (format == OutputFormat.MP4) current.quality ?: return else null
        register(video.url, format, quality, video.title, start)
    }

    fun registerBatch() {
        val value = state.value
        register(value.batchInput, value.batchFormat, null, null, start = false)
    }

    fun selectLocal(uri: Uri) = runOperation(inspecting = true) {
        mutableState.update { it.copy(localSource = null) }
        application.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val selection = queue.converter.sources.inspect(uri)
        mutableState.update {
            it.copy(localSource = selection, localOptions = LocalOptions(),
                localFormat = if (selection.info.video == null) OutputFormat.MP3 else OutputFormat.MP4)
        }
    }

    fun setLocalOptions(options: LocalOptions) = mutableState.update { it.copy(localOptions = options, error = null) }
    fun setLocalFormat(format: OutputFormat) = mutableState.update { it.copy(localFormat = format, error = null) }

    fun registerConversion(start: Boolean) = runOperation {
        val value = state.value
        val source = value.localSource ?: return@runOperation
        val added = queue.registerLocal(source, value.localFormat, value.localOptions)
        mutableState.update {
            it.copy(message = if (added.added > 0) "변환 작업을 대기열에 등록했습니다." else null,
                error = added.issues.joinToString("\n").ifBlank { null })
        }
        if (start && added.added > 0) command(QueueCommand.START, localHint = true)
    }

    private fun register(input: String, format: OutputFormat, quality: Int?, title: String?, start: Boolean) {
        runOperation {
            queue.restore()
            val added = queue.register(input, format, quality, title)
            val message = if (added.added > 0) added.added.toString() + "개 작업을 등록했습니다." else null
            mutableState.update { it.copy(message = message, error = added.issues.joinToString("\n").ifBlank { null }) }
            if (start && added.added > 0) command(QueueCommand.START)
        }
    }

    fun command(command: QueueCommand, taskId: String? = null, localHint: Boolean = false) {
        try {
            val first = tasks.value.firstOrNull {
                it.state == TaskState.RUNNING || it.state == TaskState.WAITING ||
                    command == QueueCommand.RESUME && it.state == TaskState.INTERRUPTED
            }
            ContextCompat.startForegroundService(application, DownloadService.commandIntent(
                application, command, taskId, first?.isLocal ?: localHint,
            ))
        } catch (exception: Exception) {
            showFailure(exception)
        }
    }

    fun edit(id: String, action: QueueEdit) = runOperation {
        val error = queue.edit(id, action)
        mutableState.update { it.copy(error = error) }
    }

    private fun runOperation(inspecting: Boolean = false, block: suspend () -> Unit) {
        if (state.value.busy) return
        mutableState.update { it.copy(busy = true, inspecting = inspecting, message = null, error = null) }
        operation = viewModelScope.launch {
            try {
                if (inspecting) queue.restore()
                block()
            } catch (exception: Exception) {
                showFailure(exception)
            } finally {
                finishOperation()
            }
        }
    }

    private fun showFailure(exception: Exception) {
        if (exception is CancellationException) throw exception
        Log.w("MediaDownloader", "요청을 처리하지 못했습니다.", exception)
        mutableState.update { it.copy(error = exception.message?.take(500) ?: "요청을 처리하지 못했습니다.") }
    }

    private fun finishOperation() {
        mutableState.update { it.copy(busy = false, inspecting = false) }
        pendingShare?.let(::useShare)
        pendingShare = null
    }
}
