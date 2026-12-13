package io.github.jstetgse.mediadownloader

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import kotlinx.coroutines.launch

private val mainTabs = listOf(AppTab.DOWNLOAD, AppTab.CONVERT, AppTab.HISTORY)
private enum class Destination { HOME, QUEUE, MUSIC, SETTINGS, UPDATE, ABOUT }

@Composable
internal fun ClassicScreen(
    model: DownloadViewModel, openFile: (SavedDownload) -> Unit, shareFile: (SavedDownload) -> Unit,
    allowNotice: (() -> Unit) -> Unit, pickLocal: () -> Unit, pickImage: () -> Unit, saveArtist: () -> Unit,
    pickFolder: () -> Unit, pickTaskFolder: (String) -> Unit,
    restoreFolder: (String, android.net.Uri) -> Unit, installPermission: () -> Unit,
) {
    val state by model.state.collectAsState()
    val tasks by model.tasks.collectAsState()
    val status by model.queueStatus.collectAsState()
    val progress by model.progress.collectAsState()
    val reviews by model.reviews.collectAsState()
    val active = tasks.filter { it.state !in listOf(TaskState.DONE, TaskState.CANCELLED) }
    var destination by rememberSaveable { mutableStateOf(Destination.HOME) }
    var pageRequest by rememberSaveable { mutableIntStateOf(0) }
    var handledShare by rememberSaveable { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val drawer = remember(scope) { ClassicDrawerState(scope) }
    var darkEditor by remember { mutableStateOf(false) }
    val view = LocalView.current
    val lightNavigation = MaterialTheme.colors.isLight && !darkEditor
    SideEffect {
        val window = (view.context as? android.app.Activity)?.window ?: return@SideEffect
        WindowCompat.getInsetsController(window, view).isAppearanceLightNavigationBars = lightNavigation
    }
    val notices = remember { SnackbarHostState() }
    val focus = LocalFocusManager.current
    val pager = rememberPagerState { mainTabs.size }

    fun home() {
        if (state.musicOpen) model.closeMusicReviews()
        destination = Destination.HOME
    }
    fun downloadHome() {
        home()
        pageRequest++
        scope.launch { pager.scrollToPage(0) }
    }
    fun navigate(target: Destination) {
        drawer.close()
        focus.clearFocus()
        if (target == Destination.MUSIC) {
            model.openMusicReviews()
        } else {
            if (state.musicOpen) model.closeMusicReviews()
            if (target == Destination.SETTINGS) model.refreshUsage()
            destination = target
        }
    }
    BackHandler(destination == Destination.HOME && !drawer.isOpen && pager.currentPage != 0) { downloadHome() }
    LaunchedEffect(state.shareSequence) {
        if (state.shareSequence > 0 && state.shareSequence != handledShare) {
            handledShare = state.shareSequence
            destination = Destination.HOME
            drawer.close()
            pager.scrollToPage(0)
        }
    }
    LaunchedEffect(pager.settledPage) { model.tab(mainTabs[pager.settledPage]) }
    LaunchedEffect(state.musicOpen) { if (state.musicOpen) destination = Destination.MUSIC }
    LaunchedEffect(state.message) { state.message?.let { notices.showSnackbar(it) } }
    LaunchedEffect(state.error) { state.error?.let { notices.showSnackbar(it, duration = SnackbarDuration.Long) } }
    LaunchedEffect(Unit) {
        var previous: List<DownloadTask>? = null
        model.tasks.collect { current ->
            val old = previous
            previous = current
            if (old != null && old.isNotEmpty()) {
                val wasWorking = old.filter { it.state == TaskState.RUNNING }.map { it.id }.toSet()
                if (current.any { it.id in wasWorking && it.state == TaskState.DONE }) {
                    launch { notices.showSnackbar("파일을 저장했습니다.") }
                }
            }
        }
    }

    CompositionLocalProvider(LocalContentColor provides MaterialTheme.colors.onBackground,
        LocalClassicEditorChrome provides { darkEditor = it }) {
        ClassicDrawer(drawer, allowOpen = destination == Destination.HOME, menu = { leftInset ->
            val header = ImageBitmap.imageResource(R.drawable.drawer_header)
            LaunchedEffect(header) { header.asAndroidBitmap().prepareToDraw() }
            val shade = remember {
                Brush.verticalGradient(listOf(
                    Color.Black.copy(alpha = .42f), Color.Black.copy(alpha = .20f), Color.Black.copy(alpha = .54f),
                ))
            }
            Box(Modifier.fillMaxWidth().background(ClassicBar)) {
                Image(header, contentDescription = null,
                    modifier = Modifier.matchParentSize(), contentScale = ContentScale.Crop)
                Box(Modifier.matchParentSize().background(shade))
                Column(Modifier.fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top))
                    .absolutePadding(left = leftInset + DrawerHeaderAxis - 16.dp, right = 20.dp,
                        top = 56.dp, bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    BrandIcon()
                    Text("Media Downloader", color = Color.White, style = MaterialTheme.typography.h6)
                }
            }
            DrawerEntry("대기열", R.drawable.classic_queue, leftInset) { navigate(Destination.QUEUE) }
            DrawerEntry("음악 검토", R.drawable.classic_music, leftInset, enabled = !state.busy) { navigate(Destination.MUSIC) }
            Divider(color = classicDivider(), modifier = Modifier.padding(vertical = 8.dp))
            DrawerEntry("설정", R.drawable.classic_settings, leftInset) { navigate(Destination.SETTINGS) }
            DrawerEntry("업데이트", R.drawable.classic_refresh, leftInset) { navigate(Destination.UPDATE) }
            DrawerEntry("앱 정보", R.drawable.classic_info, leftInset) { navigate(Destination.ABOUT) }
        }) {
            Column(Modifier.fillMaxSize().background(MaterialTheme.colors.background)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)).imePadding()) {
                Box(Modifier.fillMaxWidth().background(ClassicStatus).windowInsetsTopHeight(WindowInsets.statusBars))
                Box(Modifier.weight(1f)) {
                    AnimatedContent(destination, transitionSpec = {
                        val back = targetState == Destination.HOME
                        val duration = if (back) 200 else 300
                        (fadeIn(classicTween(duration)) + slideInHorizontally(classicTween(duration)) { if (back) -it / 20 else it / 20 }) togetherWith
                            fadeOut(classicTween(duration))
                    }, label = "화면 전환") { route ->
                        when (route) {
                            Destination.HOME -> Column(Modifier.fillMaxSize()) {
                                var search by rememberSaveable { mutableStateOf(false) }
                                var filter by rememberSaveable { mutableStateOf(false) }
                                ClassicToolbar("Media Downloader", icon = null, back = drawer::open) {
                                    if (pager.currentPage == 2) {
                                        ClassicIconButton(R.drawable.classic_search, "기록 검색", { search = !search })
                                        ClassicIconButton(R.drawable.classic_filter, "기록 필터", { filter = !filter })
                                    } else ClassicIconButton(R.drawable.classic_queue, "대기열", { navigate(Destination.QUEUE) })
                                }
                                TabRow(pager.currentPage, backgroundColor = ClassicBar, contentColor = Color.White,
                                    indicator = { tabs ->
                                        val index = (pager.currentPage + pager.currentPageOffsetFraction).coerceIn(0f, tabs.lastIndex.toFloat())
                                        val width = tabs.first().width
                                        TabRowDefaults.Indicator(Modifier.wrapContentSize(Alignment.BottomStart)
                                            .offset(x = width * index).width(width), color = Color.White)
                                    }) {
                                    mainTabs.forEachIndexed { index, tab ->
                                        Tab(selected = pager.currentPage == index,
                                            onClick = { focus.clearFocus(); scope.launch { pager.animateScrollToPage(index, animationSpec = classicTween(250)) } },
                                            text = { Text(tab.label, maxLines = 1) })
                                    }
                                }
                                HorizontalPager(state = pager, modifier = Modifier.weight(1f), userScrollEnabled = !drawer.isOpen,
                                    flingBehavior = PagerDefaults.flingBehavior(pager, snapAnimationSpec = classicTween(250))) { page ->
                                    when (page) {
                                        0 -> key(pageRequest) {
                                            DownloadHome(state, model, active, tasks, progress, reviews.size, allowNotice,
                                                { navigate(Destination.QUEUE) }, { scope.launch { pager.animateScrollToPage(2, animationSpec = classicTween(250)) } }, openFile)
                                        }
                                        1 -> BoxWithConstraints(Modifier.fillMaxSize()) {
                                            if (maxWidth >= 700.dp) {
                                                Row(Modifier.fillMaxSize()) {
                                                    LazyColumn(Modifier.weight(3f).fillMaxHeight(),
                                                        contentPadding = PaddingValues(16.dp)) {
                                                        item { ConverterPanel(state, model, allowNotice, pickLocal) }
                                                    }
                                                    Divider(Modifier.fillMaxHeight().width(1.dp))
                                                    LazyColumn(Modifier.weight(2f).fillMaxHeight(),
                                                        contentPadding = PaddingValues(12.dp)) {
                                                        item { ClassicSection("변환 대기열") }
                                                        items(active.filter { it.isLocal }, key = { it.id }) { task ->
                                                            ClassicTaskRow(task, progress, status?.mode, model, pickTaskFolder)
                                                        }
                                                    }
                                                }
                                            } else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp)) {
                                                item { ConverterPanel(state, model, allowNotice, pickLocal) }
                                                state.error?.let { error -> item { Text(error, color = MaterialTheme.colors.error) } }
                                            }
                                        }
                                        else -> HistoryPanel(tasks, model, openFile, shareFile, search, filter, restoreFolder)
                                    }
                                }
                            }
                            Destination.QUEUE -> QueueScreen(active, progress, status?.mode, model, allowNotice, pickTaskFolder, ::home, ::downloadHome)
                            Destination.MUSIC -> MusicExperience(state, reviews, model, pickImage, saveArtist, allowNotice, ::home)
                            Destination.SETTINGS, Destination.UPDATE, Destination.ABOUT ->
                                SettingsPanel(model, pickFolder, installPermission, route == Destination.UPDATE, ::home, route == Destination.ABOUT)
                        }
                    }
                    ClassicSnackbar(notices, Modifier.align(Alignment.BottomCenter))
                }
                Box(Modifier.fillMaxWidth().background(if (darkEditor) Color.Black else MaterialTheme.colors.background)
                    .windowInsetsBottomHeight(WindowInsets.navigationBars))
            }
        }
    }
}

@Composable
internal fun ClassicToolbar(
    title: String, icon: Int? = R.drawable.classic_back, label: String = "뒤로", back: () -> Unit,
    actions: @Composable RowScope.() -> Unit = {},
) {
    TopAppBar(title = { Text(title, maxLines = 1) }, navigationIcon = { if (icon != null) ClassicIconButton(icon, label, back) else Spacer(Modifier.width(56.dp)) },
        actions = actions, backgroundColor = ClassicBar, contentColor = Color.White, elevation = 4.dp)
}

@Composable
private fun DownloadHome(
    state: DownloadScreenState, model: DownloadViewModel, active: List<DownloadTask>, all: List<DownloadTask>,
    progress: RunningDownload?, reviewCount: Int, allowNotice: (() -> Unit) -> Unit,
    openQueue: () -> Unit, history: () -> Unit, openFile: (SavedDownload) -> Unit,
) {
    val clipboard = LocalClipboardManager.current
    val focus = LocalFocusManager.current
    var format by rememberSaveable(state.info?.url) { mutableStateOf(OutputFormat.MP4) }
    val video = state.info
    val recent = all.filter { it.state == TaskState.DONE && it.historyHidden != true }
        .sortedWith(compareByDescending<DownloadTask> { it.completedAt ?: 0L }.thenByDescending { it.position }).take(3)
    LaunchedEffect(video?.url) { if (video != null && video.qualities.isEmpty()) format = OutputFormat.MP3 }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 700.dp
        val entry: @Composable () -> Unit = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                TabRow(if (state.batch) 1 else 0, backgroundColor = MaterialTheme.colors.surface,
                    contentColor = MaterialTheme.colors.primary, divider = { Divider() }) {
                    Tab(!state.batch, { model.setMode(false) }, text = { Text("단일 링크") })
                    Tab(state.batch, { model.setMode(true) }, text = { Text("여러 링크") })
                }
                Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextField(
                        if (state.batch) state.batchInput else state.input,
                        if (state.batch) model::setBatchInput else model::setInput,
                        modifier = Modifier.weight(1f), enabled = !state.busy,
                        label = { Text(if (state.batch) "한 줄에 링크 하나씩 입력" else "YouTube 링크") },
                        singleLine = !state.batch, minLines = if (state.batch) 3 else 1,
                        maxLines = if (state.batch) 6 else 1,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                        colors = TextFieldDefaults.textFieldColors(backgroundColor = Color.Transparent),
                    )
                    TextButton(enabled = !state.busy, onClick = {
                        val input = clipboard.getText()?.text?.trim().orEmpty()
                        if (input.isNotEmpty()) {
                            if (state.batch) model.setBatchInput(listOf(state.batchInput.trimEnd(), input)
                                .filter { it.isNotBlank() }.joinToString("\n"))
                            else model.setInput(input.lineSequence().first())
                        }
                    }) { ClassicIcon(R.drawable.classic_paste); Spacer(Modifier.width(4.dp)); Text("붙여넣기") }
                }
                Column(Modifier.padding(horizontal = 16.dp)) {
                    if (state.batch) {
                        Row { for (option in OutputFormat.entries) ClassicOption(option.name, state.batchFormat == option,
                            !state.busy) { model.setBatchFormat(option) } }
                        Button(onClick = { focus.clearFocus(); model.registerBatch() },
                            enabled = !state.busy && state.batchInput.isNotBlank()) { Text("일괄 등록") }
                    } else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        Button(onClick = { focus.clearFocus(); model.inspect() },
                            enabled = !state.busy && state.input.isNotBlank()) { Text("분석") }
                    }
                    if (state.inspecting) {
                        LinearProgressIndicator(Modifier.fillMaxWidth())
                        TextButton(onClick = model::cancelInspection) { Text("조회 취소") }
                    }
                    state.error?.let { Text(it, color = MaterialTheme.colors.error) }
                }
            }
        }
        val preview: @Composable () -> Unit = {
            if (video != null && !state.batch) Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val id = video.url.substringAfter("?v=")
                val thumb = video.thumbnails.filter { validMusicThumbnail(it.url, id) }
                    .minByOrNull { kotlin.math.abs(it.width - 480) }?.url ?: youtubePreview(id)
                ClassicThumbnail(Modifier.fillMaxWidth().aspectRatio(16f / 9f), remote = thumb, large = true, label = "영상 미리보기")
                ClassicTextLine(video.title, listOfNotNull(video.channel.takeIf { it.isNotBlank() }, mediaTime(video.duration))
                    .joinToString(" · "))
                Row {
                    ClassicOption("MP4", format == OutputFormat.MP4, !state.busy && video.qualities.isNotEmpty()) { format = OutputFormat.MP4 }
                    ClassicOption("MP3", format == OutputFormat.MP3, !state.busy && video.hasAudio) { format = OutputFormat.MP3 }
                }
                if (format == OutputFormat.MP4 && video.qualities.isNotEmpty())
                    ClassicChoice("영상 화질", state.quality?.let { "${it}p" } ?: "최고 화질", video.qualities, { "${it}p" },
                        !state.busy, select = model::setQuality)
                val ready = !state.busy && if (format == OutputFormat.MP4) state.quality != null else video.hasAudio
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { allowNotice { model.download(format, true) } }, enabled = ready) { Text("다운로드") }
                    TextButton(onClick = { model.download(format, false) }, enabled = ready) { Text("대기열에 추가") }
                }
            }
            val mp3Selected = if (state.batch) state.batchFormat == OutputFormat.MP3 else video != null && format == OutputFormat.MP3
            if (mp3Selected || reviewCount > 0) Column(Modifier.padding(horizontal = 16.dp)) {
                MusicToggle(state, model, reviewCount, mp3Selected)
            }
        }
        val overview: @Composable () -> Unit = {
            ClassicSection("다운로드 대기열")
            if (active.isEmpty()) Column(Modifier.fillMaxWidth().padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ClassicIcon(R.drawable.classic_queue)
                Text("대기열이 비어 있습니다.", style = MaterialTheme.typography.body2)
            } else {
                val task = active.first()
                val detail = progress?.takeIf { it.id == task.id }
                Row(Modifier.fillMaxWidth().classicClick(action = openQueue).padding(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    ClassicThumbnail(mediaSize(task.format == "MP3"), remote = if (task.isLocal) null else youtubePreview(task.videoId), audio = task.format == "MP3")
                    Column(Modifier.weight(1f)) {
                        ClassicTextLine(task.title ?: task.videoId, listOfNotNull(task.format, task.quality?.let { "${it}p" }).joinToString(" · "))
                        detail?.let {
                            it.fraction?.let { fraction -> LinearProgressIndicator(fraction, Modifier.fillMaxWidth()) }
                            val status = listOfNotNull(it.fraction?.let { fraction -> "${(fraction * 100).toInt()}%" }, it.speed,
                                it.eta?.let(::remainingTime)).joinToString(" · ")
                            if (status.isNotEmpty()) Text(status, style = MaterialTheme.typography.caption)
                        }
                    }
                    Text(active.size.toString(), style = MaterialTheme.typography.caption)
                    ClassicIcon(R.drawable.classic_next)
                }
            }
            if (recent.isNotEmpty()) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 16.dp, end = 8.dp)) {
                    Text("최근 다운로드", Modifier.weight(1f), style = MaterialTheme.typography.subtitle2)
                    TextButton(onClick = history) { Text("더보기") }
                }
                recent.forEach { task ->
                    val location by produceState("저장 위치 확인 중", task) { value = model.historyLocation(task) }
                    val file = task.savedUri()?.takeIf { location !in UnavailableMedia }
                    Row(Modifier.fillMaxWidth().classicClick {
                        if (file != null) openFile(SavedDownload(file, OutputFormat.valueOf(task.format))) else history()
                    }.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        ClassicThumbnail(mediaSize(task.format == "MP3"), file, if (task.isLocal) null else youtubePreview(task.videoId),
                            audio = task.format == "MP3")
                        Column(Modifier.weight(1f)) { ClassicTextLine(task.title ?: task.videoId, task.format) }
                        ClassicIcon(if (file == null) R.drawable.classic_next else R.drawable.classic_play)
                    }
                    Divider()
                }
            }
        }
        if (wide) Row(Modifier.fillMaxSize()) {
            LazyColumn(Modifier.weight(3f).fillMaxHeight()) { item { entry(); preview() } }
            Divider(Modifier.fillMaxHeight().width(1.dp))
            LazyColumn(Modifier.weight(2f).fillMaxHeight()) { item { overview() } }
        } else LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = PaddingValues(bottom = 12.dp)) { item { entry() }; item { preview() }; item { overview() } }
    }
}

@Composable
private fun QueueScreen(
    tasks: List<DownloadTask>, progress: RunningDownload?, mode: String?, model: DownloadViewModel,
    allowNotice: (() -> Unit) -> Unit, folder: (String) -> Unit, back: () -> Unit, newLink: () -> Unit,
) {
    BackHandler(onBack = back)
    var menu by remember { mutableStateOf(false) }
    var confirm by rememberSaveable { mutableStateOf(false) }
    val running = tasks.firstOrNull { it.state == TaskState.RUNNING }
    val waiting = tasks.any { it.state in listOf(TaskState.WAITING, TaskState.INTERRUPTED) }
    Scaffold(topBar = {
        ClassicToolbar("대기열", back = back) {
            if (mode == QueueMode.ACTIVE.name || waiting || mode == QueueMode.PAUSE_AFTER_CURRENT.name) TextButton(
                onClick = {
                    if (mode == QueueMode.ACTIVE.name) model.command(QueueCommand.PAUSE)
                    else allowNotice { model.command(QueueCommand.RESUME) }
                }) { Text(if (mode == QueueMode.ACTIVE.name) "일시정지 예약" else "재개", color = Color.White) }
            ClassicPopup(menu, { menu = false }, anchor = {
                ClassicIconButton(R.drawable.classic_more, "대기열 메뉴", { menu = true })
            }) {
                DropdownMenuItem(text = { Text("전체 취소") }, onClick = { menu = false; confirm = true })
            }
        }
    }, floatingActionButton = {
        val fab = remember { androidx.compose.animation.core.MutableTransitionState(false).apply { targetState = true } }
        AnimatedVisibility(fab, enter = fadeIn(classicTween(200)) + scaleIn(classicTween(200), initialScale = .88f)) {
            FloatingActionButton(onClick = newLink) { ClassicIcon(R.drawable.classic_plus, "새 링크 입력") }
        }
    }) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(bottom = 76.dp)) {
            if (mode == QueueMode.PAUSE_AFTER_CURRENT.name) item { ClassicSection("일시정지 예약 · 현재 작업이 끝나면 정지합니다") }
            if (tasks.isEmpty()) item { ClassicSection("대기열이 비어 있습니다.") }
            if (running != null) {
                item { ClassicSection("진행 중") }
                item(key = running.id) { ClassicTaskRow(running, progress, mode, model, folder) }
            }
            val rest = tasks.filter { it.id != running?.id }
            if (rest.isNotEmpty()) item { ClassicSection("대기 및 중단된 작업 · " + rest.size) }
            items(rest, key = { it.id }) { ClassicTaskRow(it, progress, mode, model, folder) }
        }
    }
    if (confirm) ClassicDialog(onDismissRequest = { confirm = false }, title = { Text("현재 작업과 대기 작업을 취소할까요?") },
        text = { Text("완료된 파일은 보존됩니다.") }, confirmButton = {
            TextButton(onClick = { confirm = false; model.command(QueueCommand.CANCEL_ALL) },
                enabled = waiting || running != null) { Text("전체 취소") }
        }, dismissButton = { TextButton(onClick = { confirm = false }) { Text("닫기") } })
}

@Composable
internal fun ClassicTaskRow(task: DownloadTask, allProgress: RunningDownload?, mode: String?,
    model: DownloadViewModel, folder: (String) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    var details by remember { mutableStateOf(false) }
    val progress = allProgress?.takeIf { it.id == task.id }
    val label = when (task.state) {
        TaskState.RUNNING -> progress?.status ?: "처리 중"
        TaskState.WAITING -> if (mode == QueueMode.ACTIVE.name) "대기 중" else "일시정지"
        TaskState.INTERRUPTED -> "중단됨"
        TaskState.TAG_REVIEW -> "태그 결정 대기"
        else -> "실패"
    }
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, top = 10.dp, bottom = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        ClassicThumbnail(mediaSize(task.format == "MP3"), remote = if (task.isLocal) null else youtubePreview(task.videoId),
            audio = task.format == "MP3")
        Column(Modifier.weight(1f)) {
            ClassicTextLine(task.title ?: task.videoId,
                listOfNotNull(task.format, task.quality?.let { "${it}p" }, label).joinToString(" · "))
            if (task.state == TaskState.RUNNING) {
                val fraction = progress?.fraction
                if (fraction == null) LinearProgressIndicator(Modifier.fillMaxWidth()) else LinearProgressIndicator(fraction, Modifier.fillMaxWidth())
                Text(listOfNotNull(fraction?.let { "${(it * 100).toInt()}%" }, progress?.speed, progress?.eta?.let(::remainingTime))
                    .joinToString(" · "), style = MaterialTheme.typography.caption)
            }
            task.encoderLabel?.let { Text(it, style = MaterialTheme.typography.caption) }
        }
        ClassicPopup(menu, { menu = false }, anchor = {
            ClassicIconButton(R.drawable.classic_more, "작업 메뉴", { menu = true })
        }) {
                DropdownMenuItem(text = { Text("작업 상세") }, onClick = { menu = false; details = true })
                if (task.state == TaskState.RUNNING) DropdownMenuItem(text = { Text("현재 작업 취소") }, onClick = {
                    menu = false; model.command(QueueCommand.CANCEL_CURRENT, task.id)
                })
                if ((task.state == TaskState.WAITING && task.startedAt == null) ||
                    (task.state == TaskState.FAILED && task.error?.contains("저장 폴더") == true))
                    DropdownMenuItem(text = { Text("저장 위치 변경") }, onClick = { menu = false; folder(task.id) })
                val commands = when (task.state) {
                    TaskState.WAITING -> listOf("위로" to QueueEdit.UP, "아래로" to QueueEdit.DOWN, "목록에서 제거" to QueueEdit.REMOVE)
                    TaskState.FAILED, TaskState.INTERRUPTED -> listOf("재시도" to QueueEdit.RETRY, "목록에서 제거" to QueueEdit.REMOVE)
                    else -> emptyList()
                }
                for ((title, command) in commands) DropdownMenuItem(text = { Text(title) }, onClick = {
                    menu = false; model.edit(task.id, command)
                })
        }
    }
    if (task.state == TaskState.TAG_REVIEW) Column(Modifier.padding(horizontal = 16.dp)) { PendingMusicActions(task, model) }
    Divider()
    if (details) ClassicDialog(onDismissRequest = { details = false }, title = { Text(task.title ?: task.videoId) },
        text = {
            Column {
                Text(task.folderLabel ?: "다운로드 / Media Downloader")
                task.error?.let { Text(safeFailureText(it, "작업에 실패했습니다.")) }
            }
        }, confirmButton = { TextButton(onClick = { details = false }) { Text("닫기") } })
}
