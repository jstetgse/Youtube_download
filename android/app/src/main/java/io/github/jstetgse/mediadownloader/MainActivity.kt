package io.github.jstetgse.mediadownloader

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    private val model: DownloadViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) handleShare(intent)
        setContent {
            val colors = if (isSystemInDarkTheme()) darkColorScheme(primary = Color(0xFFABC7FF))
            else lightColorScheme(primary = Color(0xFF285AAA))
            MaterialTheme(colorScheme = colors) {
                DownloadScreen(model, ::openFile)
            }
        }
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
        }
    }
}

@Composable
private fun DownloadScreen(model: DownloadViewModel, openFile: (SavedDownload) -> Unit) {
    val state by model.state.collectAsState()
    Scaffold { insets ->
        Column(
            Modifier.fillMaxSize().padding(insets).verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Media Downloader", style = MaterialTheme.typography.headlineMedium)
            Text("다운로드 관리자", style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(
                value = state.input,
                onValueChange = model::setInput,
                modifier = Modifier.fillMaxWidth(),
                enabled = !state.busy,
                label = { Text("YouTube 링크") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            )
            Button(onClick = model::inspect, enabled = !state.busy && state.input.isNotBlank()) {
                Text("영상 정보 확인")
            }
            state.info?.let { video ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(video.title, style = MaterialTheme.typography.titleLarge)
                        if (video.channel.isNotBlank()) Text(video.channel)
                        if (video.qualities.isNotEmpty()) {
                            QualitySelector(video.qualities, state.quality, !state.busy, model::setQuality)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { model.download(OutputFormat.MP4) },
                                enabled = !state.busy && state.quality != null,
                            ) { Text("MP4 저장") }
                            OutlinedButton(
                                onClick = { model.download(OutputFormat.MP3) },
                                enabled = !state.busy && video.hasAudio,
                            ) { Text("MP3 저장") }
                        }
                    }
                }
            }
            state.status?.let { Text(it) }
            if (state.busy) {
                val progress = state.progress
                if (progress == null) LinearProgressIndicator(Modifier.fillMaxWidth())
                else LinearProgressIndicator(progress = { progress / 100f }, modifier = Modifier.fillMaxWidth())
            }
            if (state.canCancel) OutlinedButton(onClick = model::cancel) { Text("취소") }
            state.saved?.let { file -> OutlinedButton(onClick = { openFile(file) }) { Text("파일 열기") } }
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }
}

@Composable
private fun QualitySelector(qualities: List<Int>, quality: Int?, enabled: Boolean, onSelect: (Int) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { expanded = true }, enabled = enabled) { Text("화질 $quality p") }
    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
        qualities.forEach { height ->
            DropdownMenuItem(text = { Text(height.toString() + "p") }, onClick = {
                expanded = false
                onSelect(height)
            })
        }
    }
}
