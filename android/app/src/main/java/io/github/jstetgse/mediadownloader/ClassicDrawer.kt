package io.github.jstetgse.mediadownloader

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.AnimationState
import androidx.compose.animation.core.animateTo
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

internal fun drawerTarget(progress: Float, velocity: Float, threshold: Float): Boolean =
    if (kotlin.math.abs(velocity) >= threshold) velocity > 0 else progress >= .5f

@Stable
internal class ClassicDrawerState(private val scope: CoroutineScope) {
    var progress by mutableFloatStateOf(0f)
        private set
    var targetOpen by mutableStateOf(false)
        private set
    var animating by mutableStateOf(false)
        private set
    val isOpen get() = targetOpen || progress > 0f
    private var transition: Job? = null

    fun open() = settle(true)
    fun close() = settle(false)

    fun startDrag() {
        transition?.cancel()
        animating = false
    }

    fun drag(delta: Float, width: Float) {
        progress = (progress + delta / width).coerceIn(0f, 1f)
    }

    fun finishDrag(velocity: Float, threshold: Float) = settle(drawerTarget(progress, velocity, threshold))

    private fun settle(open: Boolean) {
        transition?.cancel()
        targetOpen = open
        val end = if (open) 1f else 0f
        if (progress == end) {
            animating = false
            return
        }
        animating = true
        transition = scope.launch {
            AnimationState(progress).animateTo(end, classicTween(if (open) 250 else 200)) { progress = value }
            progress = end
            animating = false
        }
    }
}

@Composable
internal fun ClassicDrawer(
    state: ClassicDrawerState, allowOpen: Boolean,
    menu: @Composable ColumnScope.() -> Unit, content: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    val focus = remember { FocusRequester() }
    val visible = state.isOpen
    var draggingPanel by remember { mutableStateOf(false) }
    var hadDrawer by remember { mutableStateOf(false) }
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
        val dragStart = rememberDraggableState { state.drag(it, widthPx) }
        val dragOpen = rememberDraggableState { state.drag(it, widthPx) }
        Box(Modifier.fillMaxSize().then(if (visible) Modifier.clearAndSetSemantics {} else Modifier)) { content() }

        if (allowOpen) {
            Box(Modifier.offset { IntOffset(edge, 0) }.width(24.dp).fillMaxHeight()
                .draggable(dragStart, Orientation.Horizontal, enabled = !state.targetOpen,
                    startDragImmediately = state.animating,
                    onDragStarted = { state.startDrag() },
                    onDragStopped = { state.finishDrag(it, threshold) }))
        }

        if (visible) {
            Box(Modifier.fillMaxSize().draggable(dragOpen, Orientation.Horizontal, enabled = state.targetOpen || state.animating || draggingPanel || !allowOpen,
                startDragImmediately = state.animating,
                onDragStarted = { draggingPanel = true; state.startDrag() },
                onDragStopped = { draggingPanel = false; state.finishDrag(it, threshold) })) {
                Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .6f * state.progress))
                    .clickable(interactionSource = null, indication = null, onClick = state::close)
                    .semantics { contentDescription = "탐색 메뉴 닫기" })
                if (state.progress > 0f) {
                    CompositionLocalProvider(LocalElevationOverlay provides null) {
                    Surface(Modifier.offset { IntOffset(((state.progress - 1f) * widthPx).roundToInt(), 0) }
                        .width(width).fillMaxHeight(),
                        shape = RectangleShape, color = MaterialTheme.colors.surface,
                        elevation = 16.dp) {
                        Column(Modifier.fillMaxSize()
                            .windowInsetsPadding(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom))
                            .verticalScroll(rememberScrollState()), content = menu)
                    }
                    }
                }
            }
        }
        if (allowOpen) {
            Box(Modifier.align(Alignment.TopStart).offset { IntOffset(safeLeft, 0) }
                .windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top))
                .size(56.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.size(48.dp).focusRequester(focus).classicClick(role = androidx.compose.ui.semantics.Role.Button) {
                    if (state.targetOpen) state.close() else state.open()
                }, contentAlignment = Alignment.Center) {
                    Canvas(Modifier.size(24.dp).semantics {
                        contentDescription = if (visible) "메뉴 닫기" else "메뉴"
                    }) {
                        val p = state.progress
                        val unit = size.width / 24f
                        fun line(x1: Float, y1: Float, x2: Float, y2: Float) =
                            drawLine(Color.White, Offset(x1 * unit, y1 * unit), Offset(x2 * unit, y2 * unit),
                                strokeWidth = unit * 2, cap = StrokeCap.Square)
                        rotate(-180f * p) {
                            line(3f + 15f * p, 6f + 6f * p, 21f - 11f * p, 6f - 2f * p)
                            line(3f + 1f * p, 12f, 21f - 2f * p, 12f)
                            line(3f + 15f * p, 18f - 6f * p, 21f - 11f * p, 18f + 2f * p)
                        }
                    }
                }
            }
        }
    }
    BackHandler(visible, onBack = state::close)
}

@Composable
internal fun DrawerEntry(title: String, icon: Int, enabled: Boolean = true, action: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).classicClick(enabled = enabled, action = action)
        .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
        ClassicIcon(icon)
        Text(title, style = MaterialTheme.typography.body2, color = if (enabled) MaterialTheme.colors.onSurface else classicSecondary())
    }
}
