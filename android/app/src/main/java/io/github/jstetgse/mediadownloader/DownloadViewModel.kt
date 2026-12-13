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
    val tab: AppTab = AppTab.DOWNLOAD,
    val input: String = "",
    val shareSequence: Int = 0,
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
    val autoMusic: Boolean = false,
    val musicOpen: Boolean = false,
    val musicId: String? = null,
    val musicDetails: MusicDetails = MusicDetails(),
    val musicResult: MusicResult? = null,
    val musicBytes: Long = 0L,
)

internal class DownloadViewModel(private val application: Application) : AndroidViewModel(application) {
    private val queue = DownloadQueue.get(application)
    private val musicPreferences = application.getSharedPreferences("music", Application.MODE_PRIVATE)
    private val mutableState = MutableStateFlow(DownloadScreenState(autoMusic = musicPreferences.getBoolean("auto", false)))
    val state = mutableState.asStateFlow()
    val tasks = queue.tasks.stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())
    val queueStatus = queue.status.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    val progress = queue.progress
    val settings = queue.settings.state
    private val storageUsage = MutableStateFlow(StorageUsage(0, 0, 0, 0))
    val usage = storageUsage.asStateFlow()
    private val accessChanges = MutableStateFlow(0)
    val historyAccessChanges = accessChanges.asStateFlow()
    private val updates = UpdateManager(application)
    private val updateState = MutableStateFlow(UpdateScreenState(engineVersion = queue.engine.activeVersion(),
        message = queue.engine.lastEngineResult()))
    val update = updateState.asStateFlow()
    val appVersion: String get() = application.packageManager.getPackageInfo(application.packageName, 0).versionName.orEmpty()
    val appUpdateAvailableInBuild: Boolean get() = updates.appUpdatesConfigured
    val reviews = queue.reviews.stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())
    val artwork = queue.artwork
    private val videoCache = LinkedHashMap<String, VideoInfo>()
    private val resultCache = LinkedHashMap<String, MusicResult>()
    private var startAfterMusicReview = false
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

    fun setMode(batch: Boolean) = mutableState.update { if (it.busy) it else it.copy(batch = batch, local = false, musicOpen = false) }
    fun tab(value: AppTab) {
        mutableState.update { it.copy(tab = value, local = value == AppTab.CONVERT) }
        if (value == AppTab.SETTINGS) refreshUsage()
    }
    fun openConverter() = mutableState.update { if (it.busy) it else it.copy(local = true, musicOpen = false, message = null, error = null) }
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
        tab(AppTab.DOWNLOAD)
        setMode(false)
        setInput(link)
        mutableState.update { it.copy(shareSequence = it.shareSequence + 1) }
    }

    fun inspect() {
        val url = YouTubeLink.canonical(state.value.input)
        if (url == null) {
            mutableState.update { it.copy(error = "YouTube 또는 YouTube Music 영상 링크를 입력하세요.") }
            return
        }
        runOperation(inspecting = true) {
            val info = queue.engine.inspect(url)
            val preferred = queue.settings.value.height
            val height = if (preferred == null) info.qualities.firstOrNull()
            else info.qualities.filter { it <= preferred }.maxOrNull() ?: info.qualities.minOrNull()
            mutableState.update { it.copy(info = info, quality = height) }
        }
    }

    fun cancelInspection() {
        if (state.value.inspecting) operation?.cancel()
    }

    fun download(format: OutputFormat, start: Boolean) {
        val current = state.value
        val video = current.info ?: return
        if (format == OutputFormat.MP3 && current.autoMusic) {
            videoCache[video.url] = video
            startAfterMusicReview = start
            beginMusicReview(video.url)
            return
        }
        val quality = if (format == OutputFormat.MP4) current.quality ?: return else null
        register(video.url, format, quality, video.title, start)
    }

    fun registerBatch() {
        val value = state.value
        if (value.batchFormat == OutputFormat.MP3 && value.autoMusic) {
            startAfterMusicReview = false
            beginMusicReview(value.batchInput)
            return
        }
        register(value.batchInput, value.batchFormat, null, null, start = false)
    }

    fun setAutoMusic(enabled: Boolean) {
        musicPreferences.edit().putBoolean("auto", enabled).apply()
        mutableState.update { it.copy(autoMusic = enabled) }
    }

    private fun beginMusicReview(input: String) = runOperation(inspecting = true) {
        val errors = queue.createMusicReviews(input)
        val candidates = queue.reviewRows()
        mutableState.update { it.copy(musicOpen = true, error = errors.joinToString("\n").ifBlank { null }) }
        candidates.firstOrNull { it.url == YouTubeLink.canonical(input) }?.let { loadMusicReview(it) }
        for (row in candidates.filter { it.metadata == null && !it.confirmed }) {
            lookupMusic(row.id)
        }
    }

    fun openMusicReviews() = runOperation {
        startAfterMusicReview = false
        mutableState.update { it.copy(musicOpen = true) }
        if (state.value.musicId == null) queue.reviewRows().firstOrNull()?.let { loadMusicReview(it) }
    }

    fun closeMusicReviews() {
        cancelInspection()
        mutableState.update { it.copy(musicOpen = false) }
    }

    fun selectMusicReview(id: String) = runOperation {
        queue.review(id)?.let { loadMusicReview(it) }
    }

    private suspend fun loadMusicReview(row: MusicReview) {
        val details = MusicDetails.decode(row.metadata)
        val size = artwork.reviewSize(row.id)
        mutableState.update { it.copy(musicId = row.id, musicDetails = details, musicResult = resultCache[row.id], musicBytes = size) }
    }

    private suspend fun musicVideo(url: String): VideoInfo = videoCache[url] ?: queue.engine.inspect(url).also {
        if (videoCache.size >= 100) videoCache.remove(videoCache.keys.first())
        videoCache[url] = it
    }

    fun searchMusic(id: String, edition: String? = null) = runOperation(inspecting = true) { lookupMusic(id, edition) }

    private suspend fun lookupMusic(id: String, edition: String? = null) {
        val row = queue.review(id) ?: return
        if (row.confirmed && edition == null) return
        val video = optional { musicVideo(row.url) }
        if (video == null || !video.hasAudio) {
            resultCache[id] = MusicResult(emptyMap(), status = "영상 정보를 읽지 못했습니다 · 직접 입력하거나 다시 검색하세요.")
            if (state.value.musicId == id) loadMusicReview(row)
            return
        }
        val result = queue.music.lookup(video, edition)
        resultCache[id] = result
        val existing = MusicDetails.decode(row.metadata)
        if (edition != null && result.edition != edition) {
            if (state.value.musicId == id) loadMusicReview(row)
            return
        }
        val newEdition = result.edition
        val changed = existing.edition != newEdition && newEdition != null
        val previous = if (changed) existing.tags - setOf("album", "albumArtist", "year", "track") else existing.tags
        val cover = when {
            existing.coverDisabled || existing.untagged -> null
            existing.cover?.source == "사용자 이미지" -> existing.cover
            existing.cover != null && !changed -> existing.cover
            newEdition != null -> optional { artwork.official(id, newEdition) }
            else -> null
        }
        val manuallyEditedArtist = existing.artistId == null && existing.tags["artist"] != null &&
            existing.tags["artist"] != result.tags["artist"]
        val details = existing.copy(tags = result.tags + previous, edition = newEdition ?: existing.edition,
            artistId = (result.artistId ?: existing.artistId).takeUnless { manuallyEditedArtist },
            cover = cover ?: existing.cover.takeUnless { changed })
        queue.saveMusicReview(id, details, video.title)
        if (state.value.musicId == id || state.value.musicId == null) queue.review(id)?.let { loadMusicReview(it) }
    }

    fun editMusicTag(key: String, value: String) {
        if (state.value.busy || key !in musicTagLabels) return
        val id = state.value.musicId ?: return
        val details = state.value.musicDetails.let { it.copy(tags = it.tags + (key to value.take(256)),
            artistId = it.artistId.takeUnless { key == "artist" && value != state.value.musicDetails.tags[key] }, untagged = false) }
        mutableState.update { it.copy(musicDetails = details) }
        viewModelScope.launch { queue.saveMusicReview(id, details) }
    }

    fun saveMusicTags(tags: Map<String, String>) = runOperation {
        val id = state.value.musicId ?: return@runOperation
        val current = state.value.musicDetails
        val edited = tags.filterKeys { it in musicTagLabels }.mapValues { it.value.take(256) }
        val details = current.copy(tags = current.tags + edited,
            artistId = current.artistId.takeIf { current.tags["artist"].orEmpty() == edited["artist"].orEmpty() },
            untagged = false)
        queue.saveMusicReview(id, details)
        queue.review(id)?.let { loadMusicReview(it) }
    }

    private fun changeMusic(inspecting: Boolean = false, block: suspend (String, MusicDetails) -> MusicDetails) = runOperation(inspecting) {
        val id = state.value.musicId ?: return@runOperation
        val updated = block(id, state.value.musicDetails)
        queue.saveMusicReview(id, updated)
        queue.review(id)?.let { loadMusicReview(it) }
    }

    fun allowCoverFallback(enabled: Boolean) = changeMusic(inspecting = enabled) { id, details ->
        val row = queue.review(id)
        val cover = if (enabled && details.cover == null && !details.coverDisabled && row != null) {
            optional { artwork.youtube(id, musicVideo(row.url)) }
        } else details.cover
        details.copy(allowFallback = enabled, cover = cover)
    }

    fun noMusicEdition() = changeMusic { _, details ->
        details.copy(edition = null, tags = details.tags - setOf("album", "albumArtist", "year", "track"),
            cover = details.cover?.takeUnless { it.source == "정식 앨범 커버" })
    }
    fun noMusicCover() = changeMusic { _, details -> details.copy(cover = null, coverDisabled = true) }
    fun selectMusicImage(uri: Uri) = changeMusic { id, details ->
        details.copy(cover = artwork.custom(id, uri), coverDisabled = false, untagged = false)
    }

    fun chooseMusicCover(source: String) = changeMusic(inspecting = true) { id, details ->
        val row = checkNotNull(queue.review(id))
        val cover = when (source) {
            "archive" -> artwork.official(id, checkNotNull(details.edition))
            "frame" -> {
                check(details.allowFallback)
                artwork.frames(id, musicVideo(row.url))
            }
            else -> {
                check(details.allowFallback)
                artwork.youtube(id, musicVideo(row.url))
            }
        }
        checkNotNull(cover) { "적합한 커버를 찾지 못했습니다. 다른 이미지 또는 커버 제외를 선택하세요." }
        details.copy(cover = cover, coverDisabled = false, untagged = false)
    }

    fun cropMusicCover(mode: String, window: CoverWindow? = null) = changeMusic { id, details ->
        details.copy(cover = artwork.edit(id, checkNotNull(details.cover), mode, window))
    }

    fun confirmMusic(untagged: Boolean = false) = runOperation {
        val id = state.value.musicId ?: return@runOperation
        val details = state.value.musicDetails
        check(untagged || details.cover != null || details.tags.values.any(String::isNotBlank)) {
            "태그나 커버를 입력하거나 태그 없이 확정하세요."
        }
        queue.saveMusicReview(id, details.copy(untagged = untagged), confirmed = true)
        queue.review(id)?.let { loadMusicReview(it) }
    }

    fun removeMusicReview(id: String) = runOperation {
        queue.deleteMusicReview(id)
        resultCache.remove(id)
        if (state.value.musicId == id) mutableState.update { it.copy(musicId = null, musicResult = null, musicBytes = 0) }
    }

    fun registerConfirmedMusic() = runOperation {
        val result = queue.registerMusic()
        mutableState.update { it.copy(musicId = null, musicResult = null,
            message = result.added.toString() + "곡을 대기열에 등록했습니다.", error = result.issues.joinToString("\n").ifBlank { null }) }
        if (result.added > 0 && startAfterMusicReview) command(QueueCommand.START)
        startAfterMusicReview = false
    }

    fun exportMusicArtist(tree: Uri) = runOperation {
        val id = checkNotNull(state.value.musicDetails.artistId)
        val photo = checkNotNull(artistPhoto(queue.music, id)) { "출처와 라이선스를 확인한 사진이 없습니다." }
        saveArtistPhoto(application, tree, photo)
        mutableState.update { it.copy(message = "아티스트 사진과 출처를 저장했습니다.") }
    }

    fun decideMusicTask(id: String, original: Boolean) = runOperation {
        val error = queue.edit(id, if (original) QueueEdit.SAVE_ORIGINAL else QueueEdit.RETRY_TAG)
        mutableState.update { it.copy(error = error) }
        if (error == null) command(QueueCommand.START)
    }

    fun selectLocal(uri: Uri) = runOperation(inspecting = true) {
        mutableState.update { it.copy(localSource = null) }
        application.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val selection = queue.converter.sources.inspect(uri)
        mutableState.update {
            it.copy(localSource = selection, localOptions = LocalOptions(hardware = queue.settings.value.hardware,
                audioKbps = queue.settings.value.mp3),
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

    fun setTheme(value: AppTheme) = queue.settings.change { it.copy(theme = value) }
    fun setDefaultHeight(value: Int?) = queue.settings.change { it.copy(height = value) }
    fun setDefaultMp3(value: Int?) = queue.settings.change { it.copy(mp3 = value) }
    fun setDefaultHardware(value: Boolean) = queue.settings.change { it.copy(hardware = value) }

    fun saveFolder(id: String?, uri: Uri?) = runOperation {
        val choice = if (uri == null) StorageChoice() else queue.saf.remember(uri)
        queue.setFolder(id, choice)
        mutableState.update { it.copy(message = "저장 위치를 변경했습니다.") }
    }

    suspend fun historyLocation(task: DownloadTask): String = queue.fileState(task)

    fun restoreHistoryAccess(id: String, uri: Uri) = runOperation {
        val result = queue.restoreHistoryAccess(id, uri)
        accessChanges.update { it + 1 }
        mutableState.update { it.copy(message = when (result) {
            "파일을 찾을 수 없음", "저장소 접근 권한 없음", "저장 위치 확인 불가" -> result
            else -> "기록의 파일 접근 권한을 복원했습니다."
        }) }
    }
    fun hideHistory(id: String) = runOperation { queue.hideHistory(id) }
    fun deleteHistoryFile(id: String) = runOperation { queue.deleteHistoryFile(id) }

    fun refreshUsage() {
        viewModelScope.launch { optional { queue.usage() }?.let { storageUsage.value = it } }
    }

    fun cleanCaches() = runOperation {
        queue.clearCaches()
        storageUsage.value = queue.usage()
        mutableState.update { it.copy(message = "검색 캐시와 완료된 작업의 임시 파일을 정리했습니다.") }
    }

    fun checkAppUpdate() = updateOperation {
        val candidate = updates.findApp()
        it.copy(app = candidate, apk = null, appCheckedAt = System.currentTimeMillis(),
            message = if (candidate == null) "설치할 새 앱 버전이 없습니다." else "새 앱 버전이 있습니다.")
    }

    fun downloadAppUpdate() = updateOperation {
        val candidate = checkNotNull(it.app)
        it.copy(apk = updates.fetchApp(candidate), message = "APK 검증 완료. 설치를 선택하세요.")
    }

    fun installAppUpdate() = updateOperation {
        queue.whileQueueIdle { updates.installationSource(checkNotNull(it.apk), checkNotNull(it.app)) }
        it.copy(message = "Android 설치 화면에서 승인하세요.")
    }

    fun checkEngineUpdate() = updateOperation {
        val candidate = updates.findEngine(queue.engine.activeVersion())
        it.copy(engine = candidate, engineCheckedAt = System.currentTimeMillis(),
            message = if (candidate == null) "현재 yt-dlp가 최신입니다." else "새 엔진 버전이 있습니다.")
    }

    fun applyEngineUpdate() = updateOperation {
        val candidate = checkNotNull(it.engine)
        val binary = updates.fetchEngine(candidate)
        try {
            queue.whileQueueIdle { queue.engine.activateEngine(binary, candidate.version) }
        } finally {
            binary.delete()
        }
        it.copy(engineVersion = queue.engine.activeVersion(), engine = null, message = queue.engine.lastEngineResult())
    }

    fun rollbackEngineUpdate() = updateOperation {
        queue.whileQueueIdle { queue.engine.rollbackEngine() }
        it.copy(engineVersion = queue.engine.activeVersion(), engine = null, message = queue.engine.lastEngineResult())
    }

    private fun updateOperation(action: suspend (UpdateScreenState) -> UpdateScreenState) {
        if (updateState.value.busy) return
        updateState.update { it.copy(busy = true, message = null) }
        viewModelScope.launch {
            try {
                updateState.update { it.copy(message = "확인 중") }
                updateState.value = action(updateState.value).copy(busy = false)
            } catch (failure: CancellationException) {
                throw failure
            } catch (failure: Exception) {
                updateState.update {
                    it.copy(message = safeFailureText(failure.message, "업데이트 확인을 완료하지 못했습니다."), busy = false)
                }
            } finally {
                updateState.update { it.copy(busy = false) }
            }
        }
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
        Log.w("MediaDownloader", "요청 처리 실패 (${exception.javaClass.simpleName})")
        mutableState.update { it.copy(error = safeFailureText(exception.message, "요청을 처리하지 못했습니다.")) }
    }

    private fun finishOperation() {
        mutableState.update { it.copy(busy = false, inspecting = false) }
        pendingShare?.let(::useShare)
        pendingShare = null
    }
}
