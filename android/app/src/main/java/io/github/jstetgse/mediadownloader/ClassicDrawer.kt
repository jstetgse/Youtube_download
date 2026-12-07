package io.github.jstetgse.mediadownloader

import android.os.Trace
import android.view.ContextThemeWrapper
import androidx.activity.compose.BackHandler
import androidx.appcompat.graphics.drawable.DrawerArrowDrawable
import androidx.compose.animation.core.AnimationState
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateTo
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.*
import androidx.compose.runtime.*
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

internal fun drawerTarget(progress: Float, velocity: Float, threshold: Float): Boolean =
    if (kotlin.math.abs(velocity) >= threshold) velocity > 0 else progress >= .5f

internal fun drawerEasing(startTangent: Float): Easing = Easing { time ->
    val remainder = 1f - time
    FastOutSlowInEasing.transform(time) + startTangent * time * remainder * remainder * remainder
}

internal val DrawerHeaderAxis = 44.dp
private val DrawerToolbarHalfWidth = 28.dp

internal fun drawerIconOffset(progress: Float, panelWidth: Float, axisDifference: Float, blendHalfWidth: Float): Float {
    // Blend the fixed toolbar and translated header anchors where their paths meet.
    // The quadratic matches the position and slope of both straight segments.
    val header = axisDifference - (1f - progress) * panelWidth
    if (header <= -blendHalfWidth) return 0f
    if (header >= blendHalfWidth) return header
    val blend = header + blendHalfWidth
    return blend * blend / (4f * blendHalfWidth)
}

@Stable
internal class ClassicDrawerState(private val scope: CoroutineScope) {
    var progress by mutableFloatStateOf(0f)
        private set
    var targetOpen by mutableStateOf(false)
        private set
    var animating by mutableStateOf(false)
        private set
    var isOpen by mutableStateOf(false)
        private set
    var verticalMirror by mutableStateOf(false)
        private set
    private var progressVelocity = 0f
    private var transition: Job? = null
    private var traceName: String? = null
    private val traceCookie = System.identityHashCode(this)

    fun open() = settle(true)
    fun close() = settle(false)

    fun startDrag() {
        transition?.cancel()
        animating = false
        progressVelocity = 0f
        beginTrace("Drawer drag")
    }

    fun drag(delta: Float, width: Float) {
        progress = (progress + delta / width).coerceIn(0f, 1f)
        if (progress > 0f) isOpen = true
    }

    fun finishDrag(velocity: Float, threshold: Float, width: Float) {
        progressVelocity = velocity / width
        settle(drawerTarget(progress, velocity, threshold), fromDrag = true)
    }

    private fun settle(open: Boolean, fromDrag: Boolean = false) {
        val interrupted = animating && targetOpen != open
        transition?.cancel()
        targetOpen = open
        val end = if (open) 1f else 0f
        if (progress == end) {
            finish(open)
            return
        }
        isOpen = true
        if (!fromDrag) beginTrace(if (interrupted) "Drawer reverse" else if (open) "Drawer open" else "Drawer close")
        val duration = if (open) 300 else 250
        // Preserve the incoming tangent while leaving room to brake before the new target.
        val startTangent = (progressVelocity * (duration / 1000f) / (end - progress)).coerceIn(-2f, 2f)
        val initial = progress
        animating = true
        transition = scope.launch {
            AnimationState(initial).animateTo(end, tween(duration, easing = drawerEasing(startTangent))) {
                progress = value.coerceIn(0f, 1f)
                progressVelocity = if (progress == value) velocity else 0f
            }
            finish(open)
        }
    }

    private fun finish(open: Boolean) {
        progress = if (open) 1f else 0f
        progressVelocity = 0f
        verticalMirror = open
        isOpen = open
        animating = false
        endTrace()
    }

    private fun beginTrace(name: String) {
        endTrace()
        traceName = name
        Trace.beginAsyncSection(name, traceCookie)
    }

    fun endTrace() {
        traceName?.let { Trace.endAsyncSection(it, traceCookie) }
        traceName = null
    }
}

@Composable
internal fun ClassicDrawer(
    state: ClassicDrawerState, allowOpen: Boolean,
    menu: @Composable ColumnScope.(Dp) -> Unit, content: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    val focus = remember { FocusRequester() }
    val visible = state.isOpen
    var hadDrawer by remember { mutableStateOf(false) }
    DisposableEffect(state) { onDispose { state.endTrace() } }
    LaunchedEffect(visible, allowOpen) {
        if (visible) hadDrawer = true
        else if (allowOpen && hadDrawer) {
            focus.requestFocus()
            hadDrawer = false
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val width = (maxWidth - 56.dp).coerceIn(1.dp, 320.dp)
        val widthPx = with(density) { width.toPx() }
        val threshold = with(density) { 400.dp.toPx() }
        val edge = WindowInsets.systemGestures.union(WindowInsets.safeDrawing).getLeft(density,
            androidx.compose.ui.unit.LayoutDirection.Ltr)
        val safeLeft = WindowInsets.safeDrawing.getLeft(density, androidx.compose.ui.unit.LayoutDirection.Ltr)
        val safeLeftDp = with(density) { safeLeft.toDp() }
        val axisDifference = with(density) { (DrawerHeaderAxis - DrawerToolbarHalfWidth).toPx() }
        val blendHalfWidth = with(density) { 4.dp.toPx() }
        val dragStart = rememberDraggableState { state.drag(it, widthPx) }
        val dragOpen = rememberDraggableState { state.drag(it, widthPx) }
        Box(Modifier.fillMaxSize().then(if (visible) Modifier.clearAndSetSemantics {} else Modifier)) { content() }

        if (allowOpen) {
            Box(Modifier.offset { IntOffset(edge, 0) }.width(24.dp).fillMaxHeight()
                .draggable(dragStart, Orientation.Horizontal, enabled = !state.targetOpen,
                    startDragImmediately = state.animating,
                    onDragStarted = { state.startDrag() },
                    onDragStopped = { state.finishDrag(it, threshold, widthPx) }))
        }

        val panelDrag = if (visible) {
            Modifier.draggable(dragOpen, Orientation.Horizontal,
                startDragImmediately = state.animating,
                onDragStarted = { state.startDrag() },
                onDragStopped = { state.finishDrag(it, threshold, widthPx) })
        } else Modifier
        Box(Modifier.fillMaxSize().then(panelDrag)) {
            if (visible) {
                Box(Modifier.fillMaxSize()
                    .graphicsLayer {
                        alpha = .6f * state.progress
                        compositingStrategy = CompositingStrategy.ModulateAlpha
                    }
                    .background(Color.Black)
                    .clickable(interactionSource = null, indication = null, onClick = state::close)
                    .semantics { contentDescription = "탐색 메뉴 닫기" })
            }
            CompositionLocalProvider(LocalElevationOverlay provides null) {
                Surface(
                    Modifier.align(AbsoluteAlignment.TopLeft).width(width).fillMaxHeight()
                        .graphicsLayer {
                            translationX = (state.progress - 1f) * widthPx
                            shadowElevation = if (visible) 16.dp.toPx() else 0f
                        }
                        .then(if (visible) Modifier else Modifier.clearAndSetSemantics {}),
                    shape = RectangleShape, color = MaterialTheme.colors.surface,
                ) {
                    val scroll = rememberScrollState()
                    Box(Modifier.fillMaxSize()) {
                        Column(Modifier.fillMaxSize()
                            .windowInsetsPadding(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom))
                            .verticalScroll(scroll)) {
                            menu(safeLeftDp)
                        }
                        Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars)
                            .drawBehind {
                                drawRect(ClassicStatus, alpha = (scroll.value / size.height.coerceAtLeast(1f))
                                    .coerceIn(0f, 1f))
                            })
                    }
                }
            }
        }
        if (allowOpen || visible) {
            val context = LocalContext.current
            val arrow = remember(context, density.density) { classicDrawerArrow(context) }
            Box(Modifier.align(AbsoluteAlignment.TopLeft).offset { IntOffset(safeLeft, 0) }
                .graphicsLayer {
                    translationX = drawerIconOffset(state.progress, widthPx, axisDifference, blendHalfWidth)
                }
                .windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top))
                .size(DrawerToolbarHalfWidth * 2), contentAlignment = Alignment.Center) {
                Box(Modifier.size(48.dp).focusRequester(focus).clickable(
                    interactionSource = null,
                    indication = ripple(bounded = false, radius = 24.dp),
                    role = androidx.compose.ui.semantics.Role.Button,
                    onClick = { if (!allowOpen || state.targetOpen) state.close() else state.open() },
                ), contentAlignment = Alignment.Center) {
                    Canvas(Modifier.size(24.dp).semantics {
                        contentDescription = if (visible) "메뉴 닫기" else "메뉴"
                    }) {
                        drawIntoCanvas {
                            drawClassicDrawerArrow(arrow, it.nativeCanvas, size.width.roundToInt(),
                                size.height.roundToInt(), state.progress, state.verticalMirror)
                        }
                    }
                }
            }
        }
    }
    BackHandler(visible, onBack = state::close)
}

internal fun classicDrawerArrow(context: android.content.Context): DrawerArrowDrawable =
    DrawerArrowDrawable(ContextThemeWrapper(context, androidx.appcompat.R.style.Theme_AppCompat)).apply {
        color = android.graphics.Color.WHITE
        direction = DrawerArrowDrawable.ARROW_DIRECTION_LEFT
    }

internal fun drawClassicDrawerArrow(arrow: DrawerArrowDrawable, canvas: android.graphics.Canvas,
    width: Int, height: Int, progress: Float, verticalMirror: Boolean) {
    arrow.setBounds(0, 0, width, height)
    arrow.setVerticalMirror(verticalMirror)
    arrow.progress = progress
    arrow.draw(canvas)
}

@Composable
internal fun DrawerEntry(title: String, icon: Int, leftInset: Dp, enabled: Boolean = true, action: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).classicClick(enabled = enabled, action = action)
        .absolutePadding(left = leftInset + 16.dp, right = 16.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
        ClassicIcon(icon)
        Text(title, style = MaterialTheme.typography.body2, color = if (enabled) MaterialTheme.colors.onSurface else classicSecondary())
    }
}
