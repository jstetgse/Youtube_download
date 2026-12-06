package io.github.jstetgse.mediadownloader

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue

class MainActivity : ComponentActivity() {
    private val model: DownloadViewModel by viewModels()
    private val localPicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(model::selectLocal)
    }
    private val imagePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(model::selectMusicImage)
    }
    private val artistDestination = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        uri?.let(model::exportMusicArtist)
    }
    private val defaultDestination = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        uri?.let { model.saveFolder(null, it) }
    }
    private val taskDestination = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        val id = pendingFolderTask
        pendingFolderTask = null
        if (uri != null && id != null) model.saveFolder(id, uri)
    }
    private var pendingFolderTask: String? = null
    private var pendingHistoryTask: String? = null
    private val historyDestination = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        val id = pendingHistoryTask
        pendingHistoryTask = null
        if (uri != null && id != null) model.restoreHistoryAccess(id, uri)
    }
    private var afterNotificationPermission: (() -> Unit)? = null
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        val action = afterNotificationPermission
        afterNotificationPermission = null
        action?.invoke()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pendingFolderTask = savedInstanceState?.getString("folderTask")
        pendingHistoryTask = savedInstanceState?.getString("historyFolderTask")
        enableEdgeToEdge()
        if (savedInstanceState == null) handleShare(intent)
        setContent {
            val settings by model.settings.collectAsState()
            MediaTheme(settings.theme) {
                ClassicScreen(model, ::openFile, ::shareFile, ::withNotificationPermission,
                    { localPicker.launch(arrayOf("video/*", "audio/*", "application/octet-stream")) },
                    { imagePicker.launch(arrayOf("image/jpeg", "image/png", "image/webp")) },
                    { artistDestination.launch(null) },
                    { defaultDestination.launch(null) },
                    { id -> pendingFolderTask = id; taskDestination.launch(null) },
                    { id, tree -> pendingHistoryTask = id; historyDestination.launch(tree) },
                    { startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        android.net.Uri.parse("package:" + packageName))) })
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("folderTask", pendingFolderTask)
        outState.putString("historyFolderTask", pendingHistoryTask)
        super.onSaveInstanceState(outState)
    }

    private fun withNotificationPermission(action: () -> Unit) {
        val permission = android.Manifest.permission.POST_NOTIFICATIONS
        val preferences = getPreferences(MODE_PRIVATE)
        if (afterNotificationPermission != null) return
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED &&
            !preferences.getBoolean("notification_request_shown", false)
        ) {
            preferences.edit().putBoolean("notification_request_shown", true).apply()
            afterNotificationPermission = action
            notificationPermission.launch(permission)
        } else action()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShare(intent)
    }

    private fun handleShare(intent: Intent) {
        if (intent.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.let(model::share)
        }
    }

    private fun openFile(file: SavedDownload) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(file.uri, file.format.mimeType)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            })
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "이 파일을 열 수 있는 앱을 찾지 못했습니다.", Toast.LENGTH_LONG).show()
        } catch (_: SecurityException) {
            Toast.makeText(this, "파일에 접근할 수 없습니다.", Toast.LENGTH_LONG).show()
        }
    }

    private fun shareFile(file: SavedDownload) {
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
            type = file.format.mimeType
            putExtra(Intent.EXTRA_STREAM, file.uri)
            clipData = android.content.ClipData.newRawUri("Media Downloader", file.uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }, "파일 공유"))
    }
}
