package io.github.jstetgse.mediadownloader

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import kotlin.math.roundToInt

internal fun Modifier.classicClick(enabled: Boolean = true, role: Role? = null, action: () -> Unit): Modifier =
    clickable(interactionSource = null, indication = ripple(bounded = true), enabled = enabled, role = role, onClick = action)

@Composable
internal fun ClassicPopup(expanded: Boolean, dismiss: () -> Unit, anchor: @Composable () -> Unit,
    content: @Composable ColumnScope.() -> Unit) {
    var press by remember { mutableStateOf<Offset?>(null) }
    val transition = updateTransition(expanded, label = "메뉴")
    val opacity by transition.animateFloat(transitionSpec = { classicTween(if (targetState) 150 else 100) },
        label = "메뉴 투명도") { if (it) 1f else 0f }
    val scale by transition.animateFloat(transitionSpec = { classicTween(if (targetState) 150 else 100) },
        label = "메뉴 크기") { if (it) 1f else .88f }
    Box(Modifier.pointerInput(Unit) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            press = down.position
        }
    }.onPreviewPopupKey { press = null }) {
        anchor()
        if (transition.currentState || transition.targetState) {
            var origin by remember { mutableStateOf(TransformOrigin(.5f, 0f)) }
            val gap = with(LocalDensity.current) { 8.dp.roundToPx() }
            val provider = remember(press, gap) {
                object : PopupPositionProvider {
                    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize,
                        layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
                        val maxX = (windowSize.width - popupContentSize.width - gap).coerceAtLeast(gap)
                        val x = (if (layoutDirection == LayoutDirection.Ltr) anchorBounds.left
                            else anchorBounds.right - popupContentSize.width).coerceIn(gap, maxX)
                        val maxY = (windowSize.height - popupContentSize.height - gap).coerceAtLeast(gap)
                        val below = anchorBounds.bottom
                        val above = anchorBounds.top - popupContentSize.height
                        val y = (if (below <= maxY) below else above).coerceIn(gap, maxY)
                        val px = anchorBounds.left + (press?.x ?: anchorBounds.width / 2f)
                        val py = anchorBounds.top + (press?.y ?: anchorBounds.height / 2f)
                        origin = TransformOrigin(((px - x) / popupContentSize.width.coerceAtLeast(1)).coerceIn(0f, 1f),
                            ((py - y) / popupContentSize.height.coerceAtLeast(1)).coerceIn(0f, 1f))
                        return IntOffset(x, y)
                    }
                }
            }
            Popup(provider, onDismissRequest = dismiss, properties = PopupProperties(focusable = true)) {
                val viewport = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp.dp
                Surface(Modifier.widthIn(min = 112.dp, max = 280.dp).heightIn(max = (viewport - 48.dp).coerceAtLeast(112.dp))
                    .graphicsLayer { alpha = opacity; scaleX = scale; scaleY = scale; transformOrigin = origin },
                    shape = MaterialTheme.shapes.small, elevation = 8.dp) {
                    Column(Modifier.width(IntrinsicSize.Max).verticalScroll(rememberScrollState()).padding(vertical = 8.dp),
                        content = content)
                }
            }
        }
    }
}

private fun Modifier.onPreviewPopupKey(clear: () -> Unit): Modifier = this.onPreviewKeyEvent {
    clear()
    false
}

@Composable
internal fun ClassicDialog(onDismissRequest: () -> Unit, confirmButton: @Composable () -> Unit,
    title: @Composable (() -> Unit)? = null, text: @Composable (() -> Unit)? = null,
    dismissButton: @Composable (() -> Unit)? = null) {
    Dialog(onDismissRequest, properties = DialogProperties()) {
        val visibility = remember { MutableTransitionState(false).apply { targetState = true } }
        AnimatedVisibility(visibility, enter = fadeIn(classicTween(200)) + scaleIn(classicTween(200), initialScale = .95f)) {
            Surface(shape = MaterialTheme.shapes.medium, elevation = 24.dp, modifier = Modifier.widthIn(max = 460.dp)) {
                Column(Modifier.fillMaxWidth().padding(top = 20.dp, bottom = 8.dp)) {
                    title?.let { Column(Modifier.padding(horizontal = 24.dp, vertical = 4.dp)) {
                        ProvideTextStyle(MaterialTheme.typography.h6, it)
                    } }
                    text?.let { Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())
                        .padding(horizontal = 24.dp, vertical = 12.dp)) {
                        ProvideTextStyle(MaterialTheme.typography.body2, it)
                    } }
                    FlowRow(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.End,
                        itemVerticalAlignment = Alignment.CenterVertically) {
                        dismissButton?.invoke()
                        confirmButton()
                    }
                }
            }
        }
    }
}

@Composable
internal fun ClassicSnackbar(state: SnackbarHostState, modifier: Modifier = Modifier) {
    val current = state.currentSnackbarData
    val accessibility = androidx.compose.ui.platform.LocalAccessibilityManager.current
    LaunchedEffect(current, accessibility) {
        val data = current ?: return@LaunchedEffect
        val duration = when (data.duration) {
            SnackbarDuration.Short -> 4000L
            SnackbarDuration.Long -> 10000L
            SnackbarDuration.Indefinite -> return@LaunchedEffect
        }
        kotlinx.coroutines.delay(accessibility?.calculateRecommendedTimeoutMillis(duration, containsText = true,
            containsControls = data.actionLabel != null) ?: duration)
        data.dismiss()
    }
    AnimatedContent(current, modifier = modifier, transitionSpec = {
        (fadeIn(classicTween(250)) + slideInVertically(classicTween(250)) { it / 3 }) togetherWith fadeOut(classicTween(150))
    }, label = "알림") { data -> if (data != null) Snackbar(data, Modifier.padding(8.dp)) }
}
