package io.github.jstetgse.mediadownloader

import android.app.Notification
import android.app.NotificationManager
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NotificationIntegrationTest {
    @Test
    fun postedNotificationActionCancelsOnlyTheActiveTask() = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val id = InstrumentationRegistry.getArguments().getString("notificationTaskId").orEmpty()
        assumeTrue("별도로 등록한 실기기 검증 작업이 필요합니다.", id.isNotBlank())
        val context = instrumentation.targetContext
        val queue = DownloadQueue.get(context)
        val notifications = context.getSystemService(NotificationManager::class.java)
        queue.restore()
        val queued = queue.tasks.first()
        assertEquals(listOf(id), queued.filter { it.state == TaskState.INTERRUPTED || it.state == TaskState.WAITING }.map { it.id })

        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                activity.startForegroundService(DownloadService.commandIntent(activity, QueueCommand.RESUME))
            }
            val notification = withTimeout(15_000) {
                var found: Notification? = null
                while (found == null) {
                    found = notifications.activeNotifications.map { it.notification }.firstOrNull {
                        it.channelId == "active_downloads" && it.actions?.any { action -> action.title == "현재 작업 취소" } == true
                    }
                    if (found == null) delay(50)
                }
                found
            }
            assertEquals(100, notification.extras.getInt(Notification.EXTRA_PROGRESS_MAX))
            val cancel = notification.actions.single { it.title == "현재 작업 취소" }
            cancel.actionIntent.send()
            cancel.actionIntent.send()
            val result = withTimeout(15_000) {
                queue.tasks.first { rows -> rows.any { it.id == id && it.state == TaskState.CANCELLED } }
            }.single { it.id == id }
            assertNull(result.savedUri())
        }
    }
}
