package io.github.jstetgse.mediadownloader

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.text.Normalizer
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToLong

internal val musicTagLabels = linkedMapOf(
    "title" to "제목", "artist" to "아티스트", "album" to "앨범", "albumArtist" to "앨범 아티스트",
    "year" to "발매 연도", "track" to "트랙 번호", "genre" to "장르", "composer" to "작곡가",
)

internal data class MusicThumbnail(val url: String, val width: Int, val height: Int)
internal data class MusicEdition(val id: String, val label: String)
internal data class MusicResult(
    val tags: Map<String, String>, val editions: List<MusicEdition> = emptyList(),
    val edition: String? = null, val artistId: String? = null, val status: String = "",
)

internal fun JSONObject.musicText(key: String): String? =
    (opt(key) as? String)?.trim()?.filter { it >= ' ' && it != '\u007f' }?.take(256)?.takeIf { it.isNotBlank() }

internal fun JSONArray?.musicObjects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)

private val musicId = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
internal fun validMusicId(id: String) = musicId.matches(id)
private val variant = Regex(
    "\\b(?:live|remix(?:ed)?|mix|cover|remaster(?:ed)?|acoustic|instrumental|karaoke|demo|sped up|slowed|edit|re recording)\\b|" +
        "ライヴ|ライブ|リミックス|カバー|リマスター|라이브|리믹스|커버|리마스터", RegexOption.IGNORE_CASE,
)
private val promo = Regex("\\s*[(\\[]\\s*(?:official (?:music )?(?:video|audio)|lyrics?|lyric video|visualizer|HD|4K)\\s*[)\\]]\\s*$", RegexOption.IGNORE_CASE)
private val separators = Regex("[\\p{P}\\p{S}\\s]+", RegexOption.IGNORE_CASE)
private val artistJoin = Regex("\\b(?:feat(?:uring)?|ft|and|with|x)\\b", RegexOption.IGNORE_CASE)
private val releaseSuffix = Regex("\\b(?:remaster(?:ed)?|deluxe|expanded|anniversary|live|remix)\\b.*$")
private fun normal(value: String?) = Normalizer.normalize(value.orEmpty(), Normalizer.Form.NFKC)
    .lowercase(Locale.ROOT).replace(separators, " ").trim()
internal fun musicVersion(value: String?) = variant.findAll(normal(value)).map { it.value }.toSet().map {
    when (val word = it) {
        "ライヴ", "ライブ", "라이브" -> "live"
        "リミックス", "리믹스", "remixed" -> "remix"
        "カバー", "커버" -> "cover"
        "リマスター", "리마스터", "remastered" -> "remaster"
        else -> word
    }
}.sorted().joinToString("|")
private fun releaseVersion(value: String?) = musicVersion(releaseSuffix.find(normal(value))?.value)
private fun credits(value: JSONObject): String = value.optJSONArray("artist-credit").musicObjects().joinToString("") {
    (it.musicText("name") ?: it.optJSONObject("artist")?.musicText("name")).orEmpty() +
        (it.opt("joinphrase") as? String).orEmpty()
}.trim().take(256)
private fun baseTags(video: VideoInfo) = if (video.track != null && video.artist != null) {
    mapOf("title" to video.track, "artist" to video.artist)
} else emptyMap()
internal fun musicHint(video: VideoInfo): Pair<String?, String?> {
    val split = video.title.split(Regex("\\s+[-–—]\\s+"))
    val inferred = split.takeIf { it.size == 2 && it.all(String::isNotBlank) }
    return (video.track ?: inferred?.get(1)?.trim()) to (video.artist ?: inferred?.get(0)?.trim())
}
internal fun musicCandidates(video: VideoInfo, search: JSONObject): List<JSONObject> {
    val (title, artist) = musicHint(video)
    if (title.isNullOrBlank() || artist.isNullOrBlank() || video.duration <= 0) return emptyList()
    val sourceVersion = musicVersion(video.title).ifEmpty { musicVersion(title) }
    return search.optJSONArray("recordings").musicObjects().filter {
        validMusicId(it.optString("id")) && !it.optBoolean("video") &&
            normal(title.replace(promo, "")) == normal(it.optString("title").replace(promo, "")) &&
            normal(artist.replace(artistJoin, " ")) == normal(credits(it).replace(artistJoin, " ")) &&
            abs(it.optDouble("length") - video.duration * 1000) <= 5000 &&
            sourceVersion == musicVersion(it.optString("title") + " " + it.optString("disambiguation"))
    }
}
internal fun automaticMusicRecording(candidates: List<JSONObject>, search: JSONObject): JSONObject? =
    candidates.singleOrNull()?.takeIf { search.optInt("count", Int.MAX_VALUE) <= (search.optJSONArray("recordings")?.length() ?: 0) }

private class MusicHttpStatus(val status: Int, val retrySeconds: Long?) : Exception("음악 서비스 HTTP " + status)
internal class MusicHttp {
    suspend fun get(address: String, limit: Int, allowed: (String) -> Boolean): ByteArray =
        runInterruptible(Dispatchers.IO) {
            var uri = URI(address)
            repeat(6) {
                check(uri.scheme == "https" && uri.userInfo == null && uri.port in listOf(-1, 443) &&
                    uri.host?.lowercase(Locale.ROOT)?.let(allowed) == true) { "음악 서비스 주소를 확인할 수 없습니다." }
                val connection = uri.toURL().openConnection() as HttpURLConnection
                try {
                    connection.instanceFollowRedirects = false
                    connection.connectTimeout = 6500
                    connection.readTimeout = 6500
                    connection.setRequestProperty("User-Agent",
                        "MediaDownloaderAndroid/1.0.0-alpha04 (https://github.com/jstetgse/Media-Downloader-Releases/issues)")
                    val status = connection.responseCode
                    if (status in listOf(301, 302, 303, 307, 308)) {
                        uri = uri.resolve(checkNotNull(connection.getHeaderField("Location")))
                    } else {
                        if (status != 200) throw MusicHttpStatus(status, connection.getHeaderField("Retry-After")?.toLongOrNull())
                        check(connection.contentLengthLong <= limit) { "음악 서비스 응답이 너무 큽니다." }
                        return@runInterruptible connection.inputStream.use { input ->
                            val result = ByteArrayOutputStream()
                            val buffer = ByteArray(16384)
                            while (true) {
                                if (Thread.currentThread().isInterrupted) throw InterruptedException()
                                val count = input.read(buffer)
                                if (count < 0) break
                                check(result.size() + count <= limit) { "음악 서비스 응답이 너무 큽니다." }
                                result.write(buffer, 0, count)
                            }
                            result.toByteArray()
                        }
                    }
                } finally {
                    connection.disconnect()
                }
            }
            error("음악 서버 주소 변경이 너무 많습니다.")
        }
}

internal class MusicBrainzClient(val http: MusicHttp) {
    private val gate = Mutex()
    private val cache = LinkedHashMap<String, Pair<Long, JSONObject>>()
    suspend fun cacheBytes(): Long = gate.withLock { cache.values.sumOf { it.second.toString().toByteArray().size.toLong() } }
    suspend fun clearCache() = gate.withLock { cache.clear() }
    private var nextRequest = 0L

    suspend fun request(entity: String, vararg arguments: Pair<String, String>): JSONObject = gate.withLock {
        val query = (arguments.toList() + ("fmt" to "json")).joinToString("&") {
            it.first + "=" + URLEncoder.encode(it.second, Charsets.UTF_8.name())
        }
        val key = entity + "?" + query
        val now = android.os.SystemClock.elapsedRealtime()
        cache[key]?.takeIf { it.first > now }?.let { return@withLock it.second }
        for (attempt in 0..1) {
            delay((nextRequest - android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0))
            nextRequest = android.os.SystemClock.elapsedRealtime() + 1100
            try {
                val result = JSONObject(http.get("https://musicbrainz.org/ws/2/" + key, 2 * 1024 * 1024) { it == "musicbrainz.org" }
                    .toString(Charsets.UTF_8))
                if (cache.size >= 128) cache.remove(cache.keys.first())
                cache[key] = (android.os.SystemClock.elapsedRealtime() + 86_400_000) to result
                return@withLock result
            } catch (failure: MusicHttpStatus) {
                if (failure.status !in setOf(429, 502, 503, 504)) throw failure
                val wait = (failure.retrySeconds ?: 2L).coerceAtLeast(1)
                nextRequest = android.os.SystemClock.elapsedRealtime() + wait.coerceAtMost(86_400) * 1000
                if (attempt == 1 || wait > 8) throw failure
            } catch (failure: java.io.IOException) {
                currentCoroutineContext().ensureActive()
                if (attempt == 1) throw failure
                delay(1200)
            }
        }
        error("음악 서버에 연결하지 못했습니다.")
    }

    suspend fun lookup(video: VideoInfo, selected: String? = null): MusicResult {
        val (title, artist) = musicHint(video)
        val fallback = MusicResult(baseTags(video), status = "일치하는 음악 없음 · 직접 입력 가능")
        if (title.isNullOrBlank() || artist.isNullOrBlank() || video.duration <= 0) return fallback
        return try {
            val millis = (video.duration * 1000).roundToLong()
            val query = "recording:" + term(title.replace(promo, "")) + " AND artist:" + term(artist) +
                " AND dur:[" + (millis - 5000).coerceAtLeast(0) + " TO " + (millis + 5000) + "]"
            val search = request("recording", "query" to query, "limit" to "25")
            val candidates = musicCandidates(video, search)
            val related = candidates.flatMap { recording ->
                officialReleases(recording).map { release -> release to recording }
            }.groupBy { it.first.optString("id") }.values.mapNotNull { pairs ->
                pairs.first().takeIf { pairs.map { it.second.optString("id") }.distinct().size == 1 }
            }.sortedWith(compareBy({ normal(it.first.optString("title")) != normal(video.album) },
                { it.first.optString("date", "9999") }))
            val recording = automaticMusicRecording(candidates, search)
                ?: related.firstOrNull { it.first.optString("id") == selected }?.second
            if (recording == null) return fallback.copy(editions = related.map { edition(it.first) }.take(60),
                status = if (related.isEmpty()) fallback.status else "앨범 판본을 선택하세요.")
            val id = recording.optString("id")
            val tags = linkedMapOf("title" to recording.optString("title"), "artist" to credits(recording))
            val artistId = recording.optJSONArray("artist-credit").musicObjects().firstOrNull()
                ?.optJSONObject("artist")?.musicText("id")?.takeIf(::validMusicId)
            val releaseList = if (selected != null && related.any { it.first.optString("id") == selected && it.second.optString("id") == id }) {
                null
            } else optional {
                request("release", "recording" to id, "status" to "official",
                    "inc" to "artist-credits+release-groups+media", "limit" to "100")
            }
            val releases = officialReleases(releaseList ?: recording)
            fun versionsMatch(release: JSONObject): Boolean {
                val album = video.album
                val types = release.optJSONObject("release-group")?.optJSONArray("secondary-types")
                val special = (0 until (types?.length() ?: 0)).any {
                    types?.optString(it)?.lowercase(Locale.ROOT) in setOf("live", "remix", "compilation")
                }
                return releaseVersion(release.optString("title") + " " + release.optString("disambiguation")) ==
                    releaseVersion(album) && (!special || musicVersion(album).isNotBlank())
            }
            val full = releaseList != null &&
                releaseList.optInt("release-count", Int.MAX_VALUE) <= (releaseList.optJSONArray("releases")?.length() ?: 0)
            val automatic = if (!full) null else if (video.album != null) {
                releases.singleOrNull { normal(it.optString("title")) == normal(video.album) && versionsMatch(it) }
            } else releases.singleOrNull()?.takeIf(::versionsMatch)
            val selectedId = if (selected == null) automatic?.optString("id") else
                selected.takeIf { releases.any { it.optString("id") == selected } || related.any { it.first.optString("id") == selected } }
            val extra = optional { request("recording/" + id, "inc" to "genres+work-rels+work-level-rels+artist-rels") }
            extra?.optJSONArray("genres").musicObjects().maxByOrNull { it.optInt("count") }
                ?.musicText("name")?.let { tags["genre"] = it }
            val composers = extra?.optJSONArray("relations").musicObjects().filter { it.optString("type") == "performance" }
                .flatMap { it.optJSONObject("work")?.optJSONArray("relations").musicObjects() }
                .filter { it.optString("type") == "composer" }
                .mapNotNull { it.musicText("target-credit") ?: it.optJSONObject("artist")?.musicText("name") }.distinct()
            if (composers.isNotEmpty()) tags["composer"] = composers.joinToString(", ").take(256)
            val editions = (related.map { it.first } + releases.sortedWith(compareBy({ it.optString("date", "9999") },
                { it.optString("id") }))).map(::edition).distinctBy { it.id }.take(60)
            val details = selectedId?.let { releaseId ->
                optional { request("release/" + releaseId, "inc" to "recordings+artist-credits+media") }
            }
            val track = details?.optJSONArray("media").musicObjects().flatMap { it.optJSONArray("tracks").musicObjects() }
                .firstOrNull { it.optJSONObject("recording")?.optString("id") == id }
            if (track != null && details?.optString("status") == "Official") {
                details.musicText("title")?.let { tags["album"] = it }
                credits(details).takeIf(String::isNotEmpty)?.let { tags["albumArtist"] = it }
                details.musicText("date")?.take(4)?.takeIf { it.length == 4 && it.all(Char::isDigit) }?.let { tags["year"] = it }
                (track.musicText("number")?.takeIf { it.all(Char::isDigit) }
                    ?: track.optInt("position").takeIf { it > 0 }?.toString())?.let { tags["track"] = it }
                MusicResult(tags, (listOf(edition(details)) + editions).distinctBy { it.id }.take(60), selectedId, artistId, "음악과 앨범 확인 완료")
            } else MusicResult(tags, editions, artistId = artistId,
                status = if (editions.isNotEmpty()) "앨범 판본을 선택하세요." else "곡 정보 확인 완료")
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            fallback.copy(status = "음악 검색 실패 · 다시 검색하거나 직접 입력하세요.")
        }
    }

    private fun officialReleases(value: JSONObject) = value.optJSONArray("releases").musicObjects().filter {
        validMusicId(it.optString("id")) && it.optString("status") == "Official"
    }

    private fun edition(value: JSONObject) = MusicEdition(value.optString("id"),
        listOfNotNull(value.musicText("title"), value.musicText("date"), value.musicText("country"),
            value.optJSONArray("media").musicObjects().firstOrNull()?.musicText("format"),
            value.musicText("disambiguation")).joinToString(" · "))

    private fun term(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
}

internal suspend fun <T> optional(block: suspend () -> T): T? = try {
    block()
} catch (failure: Exception) {
    if (failure is CancellationException) throw failure
    null
}
