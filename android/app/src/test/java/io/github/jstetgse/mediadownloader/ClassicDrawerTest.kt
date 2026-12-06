package io.github.jstetgse.mediadownloader

import org.junit.Assert.assertFalse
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
}
