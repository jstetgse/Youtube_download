package io.github.jstetgse.mediadownloader

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

internal enum class AppTheme(val label: String) { SYSTEM("시스템"), LIGHT("라이트"), DARK("다크") }
internal enum class AppTab(val label: String) { DOWNLOAD("다운로드"), CONVERT("파일 변환"), HISTORY("기록"), SETTINGS("설정") }

internal data class SettingsSnapshot(
    val theme: AppTheme = AppTheme.SYSTEM,
    val height: Int? = null,
    val mp3: Int? = null,
    val hardware: Boolean = true,
    val folder: String? = null,
    val folderLabel: String? = null,
)

internal class StageSettings(context: Context) {
    private val prefs = context.getSharedPreferences("preferences", Context.MODE_PRIVATE)
    private val current = MutableStateFlow(SettingsSnapshot(
        theme = AppTheme.entries.firstOrNull { it.name == prefs.getString("theme", null) } ?: AppTheme.SYSTEM,
        height = prefs.getInt("height", 0).takeIf { it > 0 },
        mp3 = prefs.getInt("mp3", 0).takeIf { it > 0 },
        hardware = prefs.getBoolean("hardware", true),
        folder = prefs.getString("folder", null),
        folderLabel = prefs.getString("folderLabel", null),
    ))
    val state = current.asStateFlow()
    val value get() = current.value

    @Synchronized
    fun change(update: (SettingsSnapshot) -> SettingsSnapshot) {
        val next = update(current.value)
        prefs.edit().putString("theme", next.theme.name).putInt("height", next.height ?: 0)
            .putInt("mp3", next.mp3 ?: 0).putBoolean("hardware", next.hardware).putString("folder", next.folder)
            .putString("folderLabel", next.folderLabel).apply()
        current.value = next
    }
}

internal data class StorageChoice(val uri: Uri? = null, val label: String = "다운로드 / Media Downloader")
internal data class StorageUsage(val working: Long, val cache: Long, val drafts: Long, val retained: Long)
