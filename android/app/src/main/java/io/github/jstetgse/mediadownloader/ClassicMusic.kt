package io.github.jstetgse.mediadownloader

import android.graphics.Bitmap
import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp

private enum class TrackPage(val title: String) {
    LIST("음악 검토"), DETAILS("곡 정보"), TAGS("태그 편집"), COVER("커버 편집"), CROP("크롭"),
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
internal fun MusicExperience(
    state: DownloadScreenState, reviews: List<MusicReview>, model: DownloadViewModel, chooseImage: () -> Unit,
    saveArtist: () -> Unit, allowNotice: (() -> Unit) -> Unit, back: () -> Unit,
) {
    var page by rememberSaveable { mutableStateOf(TrackPage.LIST) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    val row = reviews.firstOrNull { it.id == selected }
    val loaded = row != null && row.id == state.musicId
    val persisted = remember(row?.metadata) { MusicDetails.decode(row?.metadata) }
    val details = if (loaded) state.musicDetails else persisted
    val enabled = loaded && !state.busy
    fun goBack() {
        when (page) {
            TrackPage.LIST -> back()
            TrackPage.DETAILS -> page = TrackPage.LIST
            TrackPage.TAGS, TrackPage.COVER -> page = TrackPage.DETAILS
            TrackPage.CROP -> page = TrackPage.COVER
        }
    }
    BackHandler(onBack = ::goBack)
    LaunchedEffect(row, page, state.busy) {
        if (page != TrackPage.LIST && row == null && !state.busy) page = TrackPage.LIST
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 700.dp
        SharedTransitionLayout(Modifier.fillMaxSize()) {
                AnimatedContent(page, transitionSpec = {
                val duration = if (targetState.ordinal < initialState.ordinal) 200 else 300
                fadeIn(classicTween(duration)) togetherWith fadeOut(classicTween(duration))
            }, label = "음악 검토 화면") { current ->
                val motionScope = this
                if (current == TrackPage.TAGS && row != null && loaded) {
                    TrackTags(row.id, details, enabled, ::goBack) { tags ->
                        model.saveMusicTags(tags)
                        page = TrackPage.DETAILS
                    }
                } else if (current == TrackPage.CROP && row != null && details.cover != null) {
                    ClassicCropScreen(row.id, details.cover, model, ::goBack) { window ->
                        model.cropMusicCover("manual", window)
                        page = TrackPage.COVER
                    }
                } else {
                    Column(Modifier.fillMaxSize()) {
                        ClassicToolbar(current.title, back = ::goBack)
                        if (state.inspecting) LinearProgressIndicator(Modifier.fillMaxWidth())
                        state.error?.let { Text(it, Modifier.padding(12.dp), color = MaterialTheme.colors.error) }
                        when (current) {
                            TrackPage.LIST -> {
                                val confirmed = reviews.count { it.confirmed }
                                LazyColumn(Modifier.weight(1f)) {
                                    if (reviews.isEmpty()) item { ClassicSection("저장된 검토 초안이 없습니다.") }
                                    else item { ClassicSection("${confirmed} / ${reviews.size}곡 확정") }
                                    items(reviews, key = { it.id }) { draft ->
                                        val saved = remember(draft.metadata) { MusicDetails.decode(draft.metadata) }
                                        Row(Modifier.fillMaxWidth().classicClick(enabled = !state.busy) {
                                            selected = draft.id
                                            model.selectMusicReview(draft.id)
                                            page = TrackPage.DETAILS
                                        }.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                            val image = if (wide || saved.cover == null) Modifier else
                                                Modifier.sharedBounds(rememberSharedContentState(draft.id), motionScope,
                                                    boundsTransform = { _, _ -> classicTween(300) })
                                            ArtworkImage(draft.id, saved.cover?.output, model, image.size(50.dp))
                                            Column(Modifier.weight(1f)) {
                                                ClassicTextLine(saved.tags["title"] ?: draft.title ?: draft.url.substringAfter("?v="), saved.tags["artist"])
                                            }
                                            Text(if (draft.confirmed) "확정" else "검토 필요", style = MaterialTheme.typography.caption)
                                            ClassicIcon(R.drawable.classic_next)
                                        }
                                        Divider()
                                    }
                                }
                                Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.End) {
                                    if (state.inspecting) TextButton(onClick = model::cancelInspection) { Text("검색 취소") }
                                    Button(onClick = { allowNotice(model::registerConfirmedMusic) },
                                        enabled = !state.busy && confirmed > 0) { Text("확정한 곡 등록") }
                                }
                            }
                            TrackPage.DETAILS -> if (row != null) {
                                val image = if (wide || details.cover == null) Modifier else
                                    Modifier.sharedBounds(rememberSharedContentState(row.id), motionScope,
                                        boundsTransform = { _, _ -> classicTween(200) })
                                TrackDetails(row, details, state, model, saveArtist,
                                    { page = TrackPage.TAGS }, { page = TrackPage.COVER }, image)
                            }
                            TrackPage.COVER -> if (row != null && loaded) CoverOptions(row.id, details, model, enabled, chooseImage) { page = TrackPage.CROP }
                            else -> Unit
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun ArtworkImage(id: String, key: String?, model: DownloadViewModel, modifier: Modifier) {
    val assetKey = "$id|$key"
    val bitmap by androidx.compose.runtime.key(assetKey) {
        produceState<Bitmap?>(cachedClassicArtwork(assetKey)) {
            if (key != null) value = loadClassicArtwork(assetKey) { optional { model.artwork.preview(id, key) } }
        }
    }
    Box(modifier.background(MaterialTheme.colors.onSurface.copy(alpha = .075f)), contentAlignment = Alignment.Center) {
        bitmap?.let { Image(it.asImageBitmap(), "앨범 커버", Modifier.fillMaxSize(), contentScale = ContentScale.Fit) }
            ?: ClassicIcon(R.drawable.classic_music)
    }
}

@Composable
private fun TrackDetails(row: MusicReview, details: MusicDetails, state: DownloadScreenState, model: DownloadViewModel,
    saveArtist: () -> Unit, tags: () -> Unit, cover: () -> Unit, sharedImage: Modifier) {
    var editions by rememberSaveable { mutableStateOf(false) }
    var remove by rememberSaveable { mutableStateOf(false) }
    val enabled = !state.busy
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 12.dp)) {
        item {
            ArtworkImage(row.id, details.cover?.output, model, sharedImage.fillMaxWidth().height(190.dp))
            Column(Modifier.padding(16.dp)) {
                Text(details.tags["title"] ?: row.title ?: row.url.substringAfter("?v="), style = MaterialTheme.typography.h5)
                details.tags["artist"]?.let { Text(it) }
                details.tags["album"]?.let { Text(it, style = MaterialTheme.typography.body2) }
                if (row.confirmed) Text(if (details.untagged) "확정 · 태그 없이 저장" else "확정 완료", style = MaterialTheme.typography.caption)
                state.musicResult?.status?.let { Text(it, style = MaterialTheme.typography.caption) }
            }
        }
        item { ClassicPreference("태그 편집", enabled = enabled, action = tags) }
        item { ClassicPreference("음악 검색", "곡명, 아티스트와 재생 시간을 MusicBrainz로 검색", R.drawable.classic_search,
            enabled = enabled && !row.confirmed) { model.searchMusic(row.id) } }
        item {
            ClassicPopup(editions, { editions = false }, anchor = {
                ClassicPreference("앨범 판본 선택", enabled = enabled && state.musicResult?.editions?.isNotEmpty() == true,
                    next = false) { editions = true }
            }) {
                    DropdownMenuItem(text = { Text("앨범 정보 제외") }, onClick = { editions = false; model.noMusicEdition() })
                    for (edition in state.musicResult?.editions.orEmpty()) {
                        DropdownMenuItem(text = { Text(edition.label) }, onClick = { editions = false; model.searchMusic(row.id, edition.id) })
                    }
            }
        }
        item { ClassicPreference("커버 편집", details.cover?.source, enabled = enabled, action = cover) }
        if (details.artistId != null) item { ClassicPreference("아티스트 사진과 출처 저장", enabled = enabled, action = saveArtist) }
        item {
            Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { model.confirmMusic() }, enabled = enabled) { Text("이 곡 확정") }
                TextButton(onClick = { model.confirmMusic(true) }, enabled = enabled) { Text("태그 없이 확정") }
            }
            TextButton(onClick = { remove = true }, enabled = enabled) {
                Text("초안과 이미지 삭제", color = MaterialTheme.colors.error)
            }
        }
    }
    if (remove) ClassicDialog(onDismissRequest = { remove = false }, title = { Text("검토 초안을 삭제할까요?") },
        text = { Text("이 곡의 임시 태그 정보와 이미지를 삭제합니다.") }, confirmButton = {
            TextButton(onClick = { remove = false; model.removeMusicReview(row.id) }) { Text("삭제") }
        }, dismissButton = { TextButton(onClick = { remove = false }) { Text("닫기") } })
}

@Composable
private fun TrackTags(id: String, details: MusicDetails, enabled: Boolean, back: () -> Unit, save: (Map<String, String>) -> Unit) {
    val keys = musicTagLabels.keys.toList()
    var values by rememberSaveable(id) { mutableStateOf(ArrayList(keys.map { details.tags[it].orEmpty() })) }
    var advanced by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        ClassicToolbar("태그 편집", back = back) {
            TextButton(onClick = { save(keys.zip(values).toMap()) }, enabled = enabled) {
                Text("저장", color = androidx.compose.ui.graphics.Color.White)
            }
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(keys.withIndex().filter { advanced || it.value in listOf("title", "artist", "album") }, key = { it.value }) { (index, key) ->
                TextField(values[index], onValueChange = { edit -> values = ArrayList(values).also { it[index] = edit.take(256) } },
                    Modifier.fillMaxWidth(), enabled = enabled, singleLine = true, label = { Text(musicTagLabels.getValue(key)) },
                    colors = TextFieldDefaults.textFieldColors(backgroundColor = androidx.compose.ui.graphics.Color.Transparent))
            }
            item { ClassicPreference(if (advanced) "추가 태그 접기" else "추가 태그") { advanced = !advanced } }
        }
    }
}

@Composable
private fun CoverOptions(id: String, details: MusicDetails, model: DownloadViewModel, enabled: Boolean,
    choose: () -> Unit, crop: () -> Unit) {
    var original by rememberSaveable { mutableStateOf(false) }
    val cover = details.cover
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 12.dp)) {
        item {
            ArtworkImage(id, if (original) cover?.original else cover?.output, model, Modifier.fillMaxWidth().height(250.dp))
            if (cover != null) Text(cover.source + " · " + cover.width + " × " + cover.height, Modifier.padding(16.dp))
        }
        if (cover != null) {
            item { ClassicPreference("수동 크롭", icon = R.drawable.classic_crop, enabled = enabled, action = crop) }
            item { ClassicPreference(if (original) "편집 결과 보기" else "원본 비교", icon = R.drawable.classic_image, next = false) { original = !original } }
            item { ClassicPreference("자동 여백 제거", next = false, enabled = enabled) { model.cropMusicCover("auto") } }
            item { ClassicPreference("원본으로 복원", next = false, enabled = enabled) { model.cropMusicCover("original") } }
            item { ClassicPreference("정사각형", next = false, enabled = enabled) { model.cropMusicCover("square") } }
        }
        item { ClassicPreference("사용자 이미지", icon = R.drawable.classic_image, enabled = enabled, action = choose) }
        item { ClassicPreference("커버 제외", next = false, enabled = enabled) { model.noMusicCover() } }
        if (details.edition != null) item { ClassicPreference("정식 앨범 커버", next = false, enabled = enabled) { model.chooseMusicCover("archive") } }
        item {
            Row(Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(details.allowFallback, model::allowCoverFallback, enabled = enabled)
                Text("썸네일 및 영상 프레임 대체 허용")
            }
        }
        if (details.allowFallback) {
            item { ClassicPreference("썸네일 가져오기", next = false, enabled = enabled) { model.chooseMusicCover("youtube") } }
            item { ClassicPreference("영상 프레임 추출", next = false, enabled = enabled) { model.chooseMusicCover("frame") } }
        }
    }
}
