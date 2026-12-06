package io.github.jstetgse.mediadownloader

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.TweenSpec
import androidx.compose.animation.core.tween
import androidx.compose.material.MaterialTheme
import androidx.compose.material.Shapes
import androidx.compose.material.Typography
import androidx.compose.material.darkColors
import androidx.compose.material.lightColors
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat

internal val ClassicBar = Color(0xff394aa5)
internal val ClassicStatus = Color(0xff283579)
internal val LocalClassicEditorChrome = staticCompositionLocalOf<(Boolean) -> Unit> { {} }

internal fun <T> classicTween(millis: Int): TweenSpec<T> = tween(millis, easing = FastOutSlowInEasing)

@Composable
internal fun classicSecondary() = if (MaterialTheme.colors.isLight) Color(0xff757575) else Color(0xffbdbdbd)

@Composable
internal fun classicDivider() = if (MaterialTheme.colors.isLight) Color(0xffe0e0e0) else Color(0xff424242)

private val light = lightColors(
    primary = Color(0xff394aa5), primaryVariant = Color(0xff2c3b89), secondary = Color(0xff394aa5),
    secondaryVariant = Color(0xff2c3b89), onSecondary = Color.White,
    background = Color(0xfffafafa), surface = Color.White, onPrimary = Color.White,
    onBackground = Color(0xff212121), onSurface = Color(0xff212121), error = Color(0xff9d332f),
)
private val dark = darkColors(
    primary = Color(0xffaab8ff), primaryVariant = Color(0xffc0cbff), secondary = Color(0xffaab8ff),
    secondaryVariant = Color(0xffc0cbff), onSecondary = Color(0xff151c42),
    background = Color(0xff202124), surface = Color(0xff303030), onPrimary = Color(0xff151c42),
    onBackground = Color.White, onSurface = Color.White, error = Color(0xffffb0af),
)

@Composable
internal fun MediaTheme(theme: AppTheme, content: @Composable () -> Unit) {
    val night = theme == AppTheme.DARK || (theme == AppTheme.SYSTEM && isSystemInDarkTheme())
    val view = LocalView.current
    SideEffect {
        val window = (view.context as? Activity)?.window ?: return@SideEffect
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = false
        }
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
    }
    val corner = RoundedCornerShape(2.dp)
    MaterialTheme(
        colors = if (night) dark else light,
        typography = Typography(defaultFontFamily = FontFamily.SansSerif),
        shapes = Shapes(small = corner, medium = corner, large = corner),
        content = content,
    )
}

@Composable
internal fun DropdownMenuItem(text: @Composable () -> Unit, onClick: () -> Unit) {
    androidx.compose.material.DropdownMenuItem(onClick = onClick) { text() }
}
