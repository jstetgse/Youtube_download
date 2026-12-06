package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertEquals
import org.junit.Test

class ClassicCropTest {
    @Test fun movingSelectionClampsToTheImageWithoutResizing() {
        val area = dragCrop(CoverWindow(.2f, .25f, .6f, .75f), -.8f, .8f, CropEdge.MOVE, CropEdge.MOVE)
        assertEquals(0f, area.left, .0001f)
        assertEquals(.4f, area.right, .0001f)
        assertEquals(.5f, area.top, .0001f)
        assertEquals(1f, area.bottom, .0001f)
    }

    @Test fun cornerDragCannotCrossOppositeEdge() {
        val area = dragCrop(CoverWindow(.2f, .25f, .6f, .75f), .8f, -.8f, CropEdge.START, CropEdge.END)
        assertEquals(.05f, area.right - area.left, .0001f)
        assertEquals(.05f, area.bottom - area.top, .0001f)
    }
}
