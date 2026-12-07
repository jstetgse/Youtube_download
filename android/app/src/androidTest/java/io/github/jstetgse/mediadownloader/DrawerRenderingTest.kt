package io.github.jstetgse.mediadownloader

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.ContextThemeWrapper
import androidx.appcompat.graphics.drawable.DrawerArrowDrawable
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import kotlin.math.roundToInt
import org.junit.Assert.assertTrue
import org.junit.Test

class DrawerRenderingTest {
    @Test fun navigationIconMatchesAppCompatAcrossBothDirections() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val size = (24 * context.resources.displayMetrics.density).roundToInt()
        val actual = classicDrawerArrow(context)
        val reference = DrawerArrowDrawable(ContextThemeWrapper(context, androidx.appcompat.R.style.Theme_AppCompat))
        reference.color = android.graphics.Color.WHITE
        reference.direction = DrawerArrowDrawable.ARROW_DIRECTION_LEFT
        reference.setBounds(0, 0, size, size)
        val sheet = Bitmap.createBitmap(size * 5, size * 4, Bitmap.Config.ARGB_8888)
        val sheetCanvas = Canvas(sheet)
        sheetCanvas.drawColor(0xff394aa5.toInt())
        for ((direction, mirrored) in listOf(false, true).withIndex()) {
            for (step in 0..4) {
                val progress = step / 4f
                val mirror = step == 4 || (step != 0 && mirrored)
                val rendered = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
                val expected = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
                drawClassicDrawerArrow(actual, Canvas(rendered), size, size, progress, mirror)
                reference.setVerticalMirror(mirror)
                reference.progress = progress
                reference.draw(Canvas(expected))
                assertTrue("progress=$progress, closing=$mirrored", rendered.sameAs(expected))
                sheetCanvas.drawBitmap(rendered, (step * size).toFloat(), (direction * 2 * size).toFloat(), null)
                sheetCanvas.drawBitmap(expected, (step * size).toFloat(), ((direction * 2 + 1) * size).toFloat(), null)
                rendered.recycle()
                expected.recycle()
            }
        }
        File(context.cacheDir, "drawer-arrow-reference.png").outputStream().use {
            sheet.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
        sheet.recycle()
    }
}
