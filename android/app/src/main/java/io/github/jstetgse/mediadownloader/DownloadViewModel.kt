package io.github.jstetgse.mediadownloader

import android.app.Application
import android.net.Uri
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

internal data class SavedDownload(val uri: Uri, val format: OutputFormat)

internal data class DownloadScreenState(
    val input: String = "",
    val info: VideoInfo? = null,
    val quality: Int? = null,
    val status: String? = null,
    val error: String? = null,
    val progress: Float? = null,
    val busy: Boolean = true,
    val canCancel: Boolean = false,
    val saved: SavedDownload? = null,
)

internal class DownloadViewModel(application: Application) : AndroidViewModel(application) {
    private val engine = DownloadEngine(application)
    private val storage = DownloadStorage(application)
    private val mutableState = MutableStateFlow(DownloadScreenState())
    val state = mutableState.asStateFlow()
    private var job: Job? = null
    private var pendingShare: String? = null

    init {
        viewModelScope.launch {
            try {
                storage.removeInterruptedWork()
            } catch (exception: Exception) {
                if (exception is CancellationException) throw exception
                Log.w("MediaDownloader", "Could not clean interrupted downloads", exception)
                mutableState.update { it.copy(error = "중단된 파일을 확인하지 못했습니다.") }
            } finally {
                finishOperation()
            }
        }
    }

    fun setInput(value: String) {
        mutableState.update {
            if (it.busy) it else it.copy(input = value, info = null, saved = null, status = null, error = null)
        }
    }

    fun share(value: String) {
        val link = YouTubeLink.fromShare(value) ?: return
        if (state.value.busy) pendingShare = link else setInput(link)
    }

    fun setQuality(quality: Int) {
        mutableState.update { if (!it.busy) it.copy(quality = quality) else it }
    }

    fun inspect() {
        val url = YouTubeLink.canonical(state.value.input)
        if (url == null) {
            mutableState.update { it.copy(error = "YouTube 또는 YouTube Music 영상 링크를 입력하세요.") }
            return
        }
        start("영상 정보 확인 중") { id ->
            val info = engine.inspect(url, id)
            mutableState.update {
                it.copy(info = info, quality = info.qualities.firstOrNull(), status = null)
            }
        }
    }

    fun download(format: OutputFormat) {
        val video = state.value.info ?: return
        val quality = state.value.quality
        start("다운로드 중") { id ->
            val work = withContext(Dispatchers.IO) { storage.makeWorkDirectory() }
            try {
                val result = engine.download(video, format, quality, work, id) { progress ->
                    mutableState.update {
                        if (it.canCancel) it.copy(
                            status = if (progress == null) "미디어 처리 중" else "다운로드 중",
                            progress = progress,
                        ) else it
                    }
                }
                mutableState.update { it.copy(status = "파일 저장 중", progress = null) }
                val uri = storage.save(result, video.title, format)
                mutableState.update {
                    it.copy(status = "다운로드 폴더에 저장했습니다.", saved = SavedDownload(uri, format))
                }
            } finally {
                withContext(NonCancellable + Dispatchers.IO) { work.deleteRecursively() }
            }
        }
    }

    fun cancel() {
        mutableState.update { it.copy(canCancel = false, status = "작업 취소 중", progress = null) }
        job?.cancel()
    }

    private fun start(label: String, operation: suspend (String) -> Unit) {
        if (state.value.busy) return
        mutableState.update { it.copy(busy = true, canCancel = true, status = label, error = null, saved = null) }
        job = viewModelScope.launch {
            try {
                operation(UUID.randomUUID().toString())
            } catch (exception: CancellationException) {
                mutableState.update { it.copy(status = "작업을 취소했습니다.") }
                throw exception
            } catch (exception: Exception) {
                Log.w("MediaDownloader", "Verification operation failed", exception)
                val detail = exception.message?.take(600)?.trim().orEmpty()
                mutableState.update {
                    it.copy(status = null, error = if (detail.isBlank()) "작업을 완료하지 못했습니다." else detail)
                }
            } finally {
                finishOperation()
            }
        }
    }

    private fun finishOperation() {
        mutableState.update { it.copy(busy = false, canCancel = false, progress = null) }
        job = null
        pendingShare?.let(::setInput)
        pendingShare = null
    }
}
