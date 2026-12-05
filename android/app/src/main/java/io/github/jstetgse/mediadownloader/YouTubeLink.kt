package io.github.jstetgse.mediadownloader

import java.net.URI

internal object YouTubeLink {
    private val videoId = Regex("[A-Za-z0-9_-]{11}")
    private val pathId = Regex("/([A-Za-z0-9_-]{11})/?")
    private val sharedUrl = Regex("https?://[^\\s<>]+", RegexOption.IGNORE_CASE)

    fun fromShare(text: String): String? =
        sharedUrl.findAll(text).firstNotNullOfOrNull { canonical(it.value.trimEnd('.', ',', ')')) }

    fun canonical(text: String): String? {
        val uri = runCatching { URI(text.trim()) }.getOrNull() ?: return null
        if (uri.scheme?.lowercase() !in setOf("http", "https") ||
            uri.userInfo != null || uri.port != -1
        ) return null

        val host = uri.host?.lowercase()
        val id = when (host) {
            "youtu.be" -> pathId.matchEntire(uri.rawPath)?.groupValues?.get(1)
            "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com" ->
                if (uri.rawPath == "/watch") {
                    uri.rawQuery?.split('&')?.firstOrNull { it.startsWith("v=") }?.substring(2)
                } else if (host != "music.youtube.com" && uri.rawPath.startsWith("/shorts/")) {
                    pathId.matchEntire(uri.rawPath.removePrefix("/shorts"))?.groupValues?.get(1)
                } else null
            else -> null
        }?.takeIf(videoId::matches) ?: return null
        val canonicalHost = if (host == "music.youtube.com") host else "www.youtube.com"
        return "https://$canonicalHost/watch?v=$id"
    }
}
