package io.github.jstetgse.mediadownloader

import android.accessibilityservice.AccessibilityService
import android.app.UiAutomation
import android.os.SystemClock
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TalkBackNavigationTest {
    @Test fun touchExplorationCanFocusAndActivateTheClassicMenu() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("stage6TalkBack") == "yes")
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val manager = instrumentation.targetContext.getSystemService(AccessibilityManager::class.java)
        val automation = instrumentation.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
        check(manager.isTouchExplorationEnabled) { "TalkBack touch exploration must be enabled" }
        ActivityScenario.launch(MainActivity::class.java).use {
            val menu = waitForNode(automation, "메뉴")
            assertTrue(menu.isAccessibilityFocused || menu.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS))
            assertTrue(waitForNode(automation, "메뉴").isAccessibilityFocused)
            assertTrue(activate(menu))
            val settings = waitForNode(automation, "설정")
            assertTrue(settings.isAccessibilityFocused || settings.performAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS))
            assertTrue(waitForNode(automation, "설정").isAccessibilityFocused)
            assertTrue(automation.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK))
            waitForNode(automation, "메뉴")
        }
    }

    private fun waitForNode(automation: UiAutomation, label: String): AccessibilityNodeInfo {
        repeat(40) {
            find(automation.rootInActiveWindow, label)?.let { return it }
            SystemClock.sleep(100)
        }
        error("Could not find accessibility node $label")
    }

    private fun find(node: AccessibilityNodeInfo?, label: String): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isVisibleToUser && (node.text?.toString() == label || node.contentDescription?.toString() == label)) return node
        return (0 until node.childCount).firstNotNullOfOrNull { find(node.getChild(it), label) }
    }

    private fun activate(node: AccessibilityNodeInfo?): Boolean {
        if (node == null) return false
        return if (node.isClickable) node.performAction(AccessibilityNodeInfo.ACTION_CLICK) else activate(node.parent)
    }
}
