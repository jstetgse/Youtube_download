package io.github.jstetgse.mediadownloader

import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.min

private fun fitted(view: Size, image: Bitmap): Rect {
    val scale = min(view.width / image.width, view.height / image.height)
    val w = image.width * scale
    val h = image.height * scale
    return Rect((view.width - w) / 2f, (view.height - h) / 2f, (view.width + w) / 2f, (view.height + h) / 2f)
}

internal enum class CropEdge { START, END, MOVE, NONE }

internal fun dragCrop(window: CoverWindow, dx: Float, dy: Float, x: CropEdge, y: CropEdge): CoverWindow {
    fun axis(start: Float, end: Float, delta: Float, edge: CropEdge): Pair<Float, Float> = when (edge) {
        CropEdge.START -> (start + delta).coerceIn(0f, (end - .05f).coerceAtLeast(0f)) to end
        CropEdge.END -> start to (end + delta).coerceIn((start + .05f).coerceAtMost(1f), 1f)
        CropEdge.MOVE -> delta.coerceIn(-start, 1f - end).let { start + it to end + it }
        CropEdge.NONE -> start to end
    }
    val horizontal = axis(window.left, window.right, dx, x)
    val vertical = axis(window.top, window.bottom, dy, y)
    return CoverWindow(horizontal.first, vertical.first, horizontal.second, vertical.second)
}

@OptIn(ExperimentalMaterialApi::class)
@Composable
internal fun ClassicCropScreen(id: String, cover: MusicCover, model: DownloadViewModel,
    back: () -> Unit, apply: (CoverWindow) -> Unit) {
    val editorChrome = LocalClassicEditorChrome.current
    DisposableEffect(Unit) {
        editorChrome(true)
        onDispose { editorChrome(false) }
    }
    val preview by produceState<Pair<Boolean, Bitmap?>>(false to null, id, cover.original) {
        value = true to optional { model.artwork.preview(id, cover.original) }
    }
    val bitmap = preview.second
    var values by rememberSaveable(id, cover.original) { mutableStateOf(floatArrayOf(.08f, .08f, .92f, .92f)) }
    var compare by rememberSaveable { mutableStateOf(false) }
    var sliders by rememberSaveable { mutableStateOf(false) }
    val state by model.state.collectAsState()
    fun window() = CoverWindow(values[0], values[1], values[2], values[3])
    fun update(value: CoverWindow) { values = floatArrayOf(value.left, value.top, value.right, value.bottom) }

    Column(Modifier.fillMaxSize().background(Color(0xff151515))) {
        ClassicToolbar("커버 편집", back = back) {
            TextButton(onClick = { apply(window()) }, enabled = bitmap != null && !state.busy) {
                Text("적용", color = Color.White)
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth().padding(12.dp), contentAlignment = Alignment.Center) {
            val image = bitmap
            if (image != null) {
                Image(image.asImageBitmap(), "크롭 원본", Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                if (!compare) Canvas(Modifier.fillMaxSize().pointerInput(image) {
                    var x = CropEdge.NONE
                    var y = CropEdge.NONE
                    val fitted = fitted(Size(size.width.toFloat(), size.height.toFloat()), image)
                    val margin = 24.dp.toPx()
                    detectDragGestures(onDragStart = { touch ->
                        val w = window()
                        val l = fitted.left + w.left * fitted.width
                        val r = fitted.left + w.right * fitted.width
                        val t = fitted.top + w.top * fitted.height
                        val b = fitted.top + w.bottom * fitted.height
                        x = CropEdge.NONE
                        y = CropEdge.NONE
                        if (touch.x in (l - margin)..(r + margin) && touch.y in (t - margin)..(b + margin)) {
                            x = when {
                                abs(touch.x - l) <= margin -> CropEdge.START
                                abs(touch.x - r) <= margin -> CropEdge.END
                                else -> CropEdge.NONE
                            }
                            y = when {
                                abs(touch.y - t) <= margin -> CropEdge.START
                                abs(touch.y - b) <= margin -> CropEdge.END
                                else -> CropEdge.NONE
                            }
                            if (x == CropEdge.NONE && y == CropEdge.NONE && touch.x in l..r && touch.y in t..b) {
                                x = CropEdge.MOVE
                                y = CropEdge.MOVE
                            }
                        }
                    }) { event, delta ->
                        if (x != CropEdge.NONE || y != CropEdge.NONE) {
                            event.consume()
                            update(dragCrop(window(), delta.x / fitted.width, delta.y / fitted.height, x, y))
                        }
                    }
                }) {
                    val imageBounds = fitted(size, image)
                    val w = window()
                    val l = imageBounds.left + w.left * imageBounds.width
                    val r = imageBounds.left + w.right * imageBounds.width
                    val t = imageBounds.top + w.top * imageBounds.height
                    val b = imageBounds.top + w.bottom * imageBounds.height
                    val scrim = Color.Black.copy(alpha = .56f)
                    drawRect(scrim, imageBounds.topLeft, Size(imageBounds.width, t - imageBounds.top))
                    drawRect(scrim, Offset(imageBounds.left, b), Size(imageBounds.width, imageBounds.bottom - b))
                    drawRect(scrim, Offset(imageBounds.left, t), Size(l - imageBounds.left, b - t))
                    drawRect(scrim, Offset(r, t), Size(imageBounds.right - r, b - t))
                    drawRect(Color.White, Offset(l, t), Size(r - l, b - t), style = Stroke(1.5.dp.toPx()))
                    for (index in 1..2) {
                        val x = l + (r - l) * index / 3f
                        val y = t + (b - t) * index / 3f
                        drawLine(Color.White.copy(alpha = .65f), Offset(x, t), Offset(x, b), 1.dp.toPx())
                        drawLine(Color.White.copy(alpha = .65f), Offset(l, y), Offset(r, y), 1.dp.toPx())
                    }
                    val handle = min(16.dp.toPx(), min(r - l, b - t) / 3f)
                    for ((x, signX) in listOf(l to 1, r to -1)) for ((y, signY) in listOf(t to 1, b to -1)) {
                        drawLine(Color.White, Offset(x, y), Offset(x + handle * signX, y), 3.dp.toPx())
                        drawLine(Color.White, Offset(x, y), Offset(x, y + handle * signY), 3.dp.toPx())
                    }
                }
            } else if (!preview.first) CircularProgressIndicator(color = Color.White)
            else Text("원본 이미지를 열 수 없습니다.", color = Color.White)
        }
        if (sliders) Column(Modifier.padding(horizontal = 16.dp)) {
            Text("좌우 범위", color = Color.White)
            RangeSlider(values[0]..values[2], { if (it.endInclusive - it.start >= .05f) update(window().copy(left = it.start, right = it.endInclusive)) })
            Text("상하 범위", color = Color.White)
            RangeSlider(values[1]..values[3], { if (it.endInclusive - it.start >= .05f) update(window().copy(top = it.start, bottom = it.endInclusive)) })
        }
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            TextButton(onClick = { compare = !compare }) { Text(if (compare) "편집 영역 보기" else "원본 비교", color = Color.White) }
            TextButton(onClick = { update(CoverWindow(0f, 0f, 1f, 1f)); compare = false }) { Text("영역 초기화", color = Color.White) }
            TextButton(onClick = { sliders = !sliders; compare = false }) { Text("범위 조절", color = Color.White) }
        }
    }
}
