package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ClassicDrawerTest {
    @Test fun slowDragSettlesAccordingToItsDistance() {
        assertFalse(drawerTarget(.34f, 34f, 400f))
        assertTrue(drawerTarget(.66f, -34f, 400f))
    }

    @Test fun deliberateFlingOverridesThePreviousDirection() {
        assertTrue(drawerTarget(.2f, 450f, 400f))
        assertFalse(drawerTarget(.8f, -450f, 400f))
    }

    @Test fun retargetingCarriesTheIncomingDirectionAndFinishesAtTheTarget() {
        val continuing = drawerEasing(1f)
        val reversing = drawerEasing(-1f)
        assertEquals(0f, reversing.transform(0f), .001f)
        assertTrue(reversing.transform(.01f) < 0f)
        assertTrue(continuing.transform(.01f) > 0f)
        assertEquals(1f, reversing.transform(1f), .001f)
        assertEquals(1f, continuing.transform(1f), .001f)
    }

    @Test fun navigationButtonHandoffMatchesBothAnchorsAndTheirSpeeds() {
        fun offset(travel: Float) = drawerIconOffset(travel / 320f, 320f, 16f, 4f)
        assertEquals(0f, offset(0f), .001f)
        assertEquals(0f, offset(300f), .001f)
        assertEquals(1f, offset(304f), .001f)
        assertEquals(4f, offset(308f), .001f)
        assertEquals(16f, offset(320f), .001f)
        val step = .01f
        for ((knot, velocity) in listOf(300f to 0f, 308f to 1f)) {
            assertEquals(velocity, (offset(knot) - offset(knot - step)) / step, .004f)
            assertEquals(velocity, (offset(knot + step) - offset(knot)) / step, .004f)
        }
    }
}
