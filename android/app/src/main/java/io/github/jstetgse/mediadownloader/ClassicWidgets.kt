package io.github.jstetgse.mediadownloader

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

@Composable
internal fun ClassicIcon(id: Int, label: String? = null) {
    Icon(painterResource(id), contentDescription = label, modifier = Modifier.size(24.dp))
}

@Composable
internal fun ClassicIconButton(icon: Int, label: String, action: () -> Unit, enabled: Boolean = true) {
    Box(Modifier.size(48.dp).classicClick(enabled, androidx.compose.ui.semantics.Role.Button, action),
        contentAlignment = Alignment.Center) { ClassicIcon(icon, label) }
}

@Composable
internal fun ClassicSection(label: String) {
    Text(label, Modifier.fillMaxWidth().background(MaterialTheme.colors.onSurface.copy(alpha = .055f))
        .padding(horizontal = 16.dp, vertical = 8.dp), style = MaterialTheme.typography.subtitle2)
}

@Composable
internal fun ClassicPreference(
    title: String, summary: String? = null, icon: Int? = null,
    enabled: Boolean = true, next: Boolean = true, action: () -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).classicClick(enabled = enabled, action = action)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        icon?.let { ClassicIcon(it) }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.body1,
                color = MaterialTheme.colors.onSurface.copy(alpha = if (enabled) 1f else .45f))
            summary?.let { Text(it, style = MaterialTheme.typography.body2,
                color = classicSecondary()) }
        }
        if (next) ClassicIcon(R.drawable.classic_next)
    }
    Divider(Modifier.padding(start = if (icon != null) 56.dp else 16.dp), color = classicDivider(), thickness = 1.dp)
}

@Composable
internal fun <T> ClassicChoice(
    title: String, selected: String, values: List<T>, format: (T) -> String, enabled: Boolean = true,
    radioDialog: Boolean = false, icon: Int? = null, select: (T) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    val anchor: @Composable () -> Unit = {
        ClassicPreference(title, selected, icon, enabled = enabled, next = false) { expanded = true }
    }
    if (radioDialog) {
        anchor()
        if (expanded) ClassicDialog({ expanded = false }, title = { Text(title) },
            text = { Column { for (value in values) ClassicOption(format(value), format(value) == selected, true) {
                expanded = false
                select(value)
            } } }, confirmButton = { TextButton(onClick = { expanded = false }) { Text("취소") } })
    } else {
        ClassicPopup(expanded, { expanded = false }, anchor = anchor) {
            for (value in values) DropdownMenuItem(text = { Text(format(value)) }, onClick = {
                expanded = false
                select(value)
            })
        }
    }
}

@Composable
internal fun ClassicOption(label: String, selected: Boolean, enabled: Boolean, action: () -> Unit) {
    Row(Modifier.heightIn(min = 48.dp).classicClick(enabled, androidx.compose.ui.semantics.Role.RadioButton, action),
        verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected, onClick = null, modifier = Modifier.padding(12.dp), enabled = enabled)
        Text(label)
        Spacer(Modifier.width(12.dp))
    }
}

internal fun mediaSize(audio: Boolean) = if (audio) Modifier.size(52.dp) else Modifier.size(88.dp, 49.5.dp)

internal fun mediaTime(seconds: Double): String? {
    val total = seconds.takeIf { it.isFinite() && it > 0 }?.toLong() ?: return null
    val hours = total / 3600
    return if (hours > 0) String.format(java.util.Locale.ROOT, "%d:%02d:%02d", hours, total / 60 % 60, total % 60)
    else String.format(java.util.Locale.ROOT, "%d:%02d", total / 60, total % 60)
}

private val images = object : LruCache<String, Bitmap>(6 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap): Int = value.allocationByteCount
}
private val thumbnailSlots = Semaphore(3)
private val previewHttp = MusicHttp()

internal fun cachedClassicArtwork(key: String): Bitmap? = images.get("artwork|" + key)

internal suspend fun loadClassicArtwork(key: String, load: suspend () -> Bitmap?): Bitmap? =
    cachedClassicArtwork(key) ?: load()?.also { images.put("artwork|" + key, it) }

private fun decodePreview(bytes: ByteArray, width: Int): Bitmap? {
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    if (opts.outWidth !in 1..8192 || opts.outHeight !in 1..8192) return null
    var sample = 1
    while (maxOf(opts.outWidth, opts.outHeight) / sample > width * 2) sample *= 2
    opts.inSampleSize = sample
    opts.inJustDecodeBounds = false
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
}

private fun fileThumbnail(context: Context, uri: Uri, width: Int): Bitmap? =
    MediaMetadataRetriever().use { reader ->
        reader.setDataSource(context, uri)
        val art = reader.embeddedPicture
        if (art != null && art.size <= 2 * 1024 * 1024) return@use decodePreview(art, width)
        reader.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, width, width)
    }

internal suspend fun loadClassicThumbnail(
    context: Context, file: Uri?, remote: String?, size: Int, refresh: Int = 0,
): Bitmap? {
    val key = (file?.toString() ?: remote ?: return null) + "|" + size + "|" + refresh
    images.get(key)?.let { return it }
    return thumbnailSlots.withPermit {
        val bitmap = if (file != null) optional { withContext(Dispatchers.IO) { fileThumbnail(context, file, size) } }
        else if (remote != null) optional {
            val bytes = previewHttp.get(remote, 768 * 1024) { it == "i.ytimg.com" || it == "yt3.googleusercontent.com" }
            withContext(Dispatchers.Default) { decodePreview(bytes, size) }
        } else null
        bitmap?.also { images.put(key, it) }
    }
}

internal fun youtubePreview(id: String): String? = id.takeIf { Regex("[A-Za-z0-9_-]{11}").matches(it) }
    ?.let { "https://i.ytimg.com/vi/" + it + "/mqdefault.jpg" }

@Composable
internal fun ClassicThumbnail(
    modifier: Modifier, file: Uri? = null, remote: String? = null, audio: Boolean = false,
    large: Boolean = false, refresh: Int = 0, label: String? = null, fit: Boolean = false,
) {
    val context = LocalContext.current
    val source = file?.toString() ?: remote
    val size = if (large) 480 else 160
    val fallback = source?.let { images.get("$it|$size|$refresh") ?: images.get("$it|160|$refresh") }
    val bitmap by key(source, refresh, large) { produceState(fallback) {
        value = loadClassicThumbnail(context, file, remote, size, refresh) ?: value
    } }
    Box(modifier.background(MaterialTheme.colors.onSurface.copy(alpha = .075f)), contentAlignment = Alignment.Center) {
        bitmap?.let { Image(it.asImageBitmap(), label, Modifier.fillMaxSize(), contentScale = if (audio || fit) ContentScale.Fit else ContentScale.Crop) }
            ?: ClassicIcon(if (audio) R.drawable.classic_music else R.drawable.classic_file, label)
    }
}

@Composable
internal fun ClassicTextLine(text: String, detail: String?) {
    Text(text, style = MaterialTheme.typography.subtitle1, maxLines = 2, overflow = TextOverflow.Ellipsis)
    detail?.let { Text(it, style = MaterialTheme.typography.body2,
        color = classicSecondary()) }
}
