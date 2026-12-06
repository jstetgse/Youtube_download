package io.github.jstetgse.mediadownloader

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.media.ExifInterface
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.UUID
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

private const val maxInput = 8 * 1024 * 1024
private const val maxCover = 1024 * 1024
internal data class CoverRect(val x: Int, val y: Int, val width: Int, val height: Int)
internal data class CoverWindow(val left: Float, val top: Float, val right: Float, val bottom: Float)
internal data class MusicCover(
    val original: String, val output: String, val mime: String, val source: String, val width: Int, val height: Int,
    val cropped: Boolean = false,
)

internal data class MusicDetails(
    val tags: Map<String, String> = emptyMap(),
    val edition: String? = null,
    val artistId: String? = null,
    val cover: MusicCover? = null,
    val coverDisabled: Boolean = false,
    val allowFallback: Boolean = false,
    val untagged: Boolean = false,
) {
    fun encode(): String = JSONObject().apply {
        put("tags", JSONObject(tags))
        put("edition", edition)
        put("artistId", artistId)
        put("coverDisabled", coverDisabled)
        put("allowFallback", allowFallback)
        put("untagged", untagged)
        cover?.let { put("cover", JSONObject().put("original", it.original).put("output", it.output)
            .put("mime", it.mime).put("source", it.source).put("width", it.width).put("height", it.height)
            .put("cropped", it.cropped)) }
    }.toString()

    companion object {
        fun decode(value: String?): MusicDetails {
            if (value == null) return MusicDetails()
            val json = JSONObject(value)
            val stored = json.optJSONObject("tags")
            val tags = musicTagLabels.keys.mapNotNull { key -> stored?.musicText(key)?.let { key to it } }.toMap()
            val cover = json.optJSONObject("cover")?.let {
                MusicCover(it.getString("original"), it.getString("output"), it.getString("mime"), it.getString("source"),
                    it.getInt("width"), it.getInt("height"), it.optBoolean("cropped"))
            }
            return MusicDetails(tags, json.musicText("edition"), json.musicText("artistId"), cover,
                json.optBoolean("coverDisabled"), json.optBoolean("allowFallback"), json.optBoolean("untagged"))
        }
    }
}

// Windows v1.2.1 samples 24 scanlines and rejects texture, asymmetry and non-square crops.
internal fun albumBounds(pixels: IntArray, width: Int, height: Int): CoverRect? {
    if (width < 40 || height < 40 || pixels.size.toLong() != width.toLong() * height) return null
    fun delta(a: Int, b: Int) = maxOf(abs((a and 255) - (b and 255)),
        abs((a shr 8 and 255) - (b shr 8 and 255)), abs((a shr 16 and 255) - (b shr 16 and 255)))
    fun axis(horizontal: Boolean): Pair<Int, Int> {
        val length = if (horizontal) width else height
        val breadth = if (horizontal) height else width
        fun side(reverse: Boolean): Int? {
            fun read(point: Int, line: Int): Int {
                val coordinate = if (reverse) length - 1 - point else point
                val cross = ((line + 2) * (breadth - 1) / 27.0).roundToInt()
                return pixels[if (horizontal) cross * width + coordinate else coordinate * width + cross]
            }
            var best = 0
            var bestScore = 0
            for (edge in maxOf(4, ceil(length * .035).toInt())..floor(length * .33).toInt()) {
                var agreeing = 0
                var details = 0
                var score = 0
                for (line in 0 until 24) {
                    val outside = read(edge - 2, line)
                    val contrast = delta(outside, read(edge + 1, line))
                    val transition = delta(read(edge - 1, line), read(edge, line))
                    val quiet = maxOf(delta(outside, read(edge - 4, line)), delta(outside, read(maxOf(0, edge - 8), line)))
                    if (contrast >= 19 && transition >= 11 && quiet <= maxOf(9.0, contrast * .35)) {
                        agreeing++
                        score += transition
                    }
                    if (quiet > 24) details++
                }
                if (agreeing >= 17 && details <= 4 && score > bestScore) {
                    best = edge
                    bestScore = score
                }
            }
            if (best == 0) return null
            val busy = (0 until 24).count { line ->
                (2 until best - 3).any { point -> delta(read(point - 1, line), read(point, line)) > 33 }
            }
            return best.takeIf { busy <= 2 }
        }
        val first = side(false)
        val last = side(true)
        return if (first != null && last != null && abs(first - last) <= maxOf(3.0, length * .035)) {
            first to last
        } else 0 to 0
    }
    val (left, right) = axis(true)
    val (top, bottom) = axis(false)
    val w = width - left - right
    val h = height - top - bottom
    return CoverRect(left, top, w, h).takeIf { (left > 0 || top > 0) && w.toDouble() / h in .90..1.11 }
}

internal fun musicSha(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 255) }

private val musicSquare = Regex("/[A-Za-z0-9_-]{20,400}=w[0-9]{1,4}-h[0-9]{1,4}(?:-[a-z0-9]+)*-rj", RegexOption.IGNORE_CASE)
internal fun validMusicThumbnail(url: String, videoId: String): Boolean {
    if (url.length > 2048) return false
    val address = runCatching { java.net.URI(url) }.getOrNull() ?: return false
    if (address.scheme != "https" || address.userInfo != null || address.port != -1 || address.fragment != null) return false
    val path = address.rawPath.orEmpty()
    return when (address.host?.lowercase(java.util.Locale.ROOT)) {
        "i.ytimg.com" -> path.startsWith("/vi/" + videoId + "/") && path.endsWith(".jpg", true)
        "yt3.googleusercontent.com" -> address.rawQuery == null && musicSquare.matches(path)
        else -> false
    }
}

internal class MusicArtwork(private val context: Context, private val engine: DownloadEngine, private val http: MusicHttp) {
    private val root = File(context.filesDir, "music-review")
    private val keyPattern = Regex("[0-9a-f]{64}")
    private val imageGate = kotlinx.coroutines.sync.Mutex()

    private fun folder(id: String): File {
        require(UUID.fromString(id).toString() == id)
        return File(root, id)
    }

    fun file(id: String, key: String): File {
        require(keyPattern.matches(key))
        return File(folder(id), key)
    }

    suspend fun bytes(id: String, cover: MusicCover): ByteArray = withContext(Dispatchers.IO) {
        val file = file(id, cover.output)
        check(file.length() in 1..maxCover.toLong()) { "확정한 커버 파일이 없습니다." }
        file.readBytes().also { check(musicSha(it) == cover.output) { "확정한 커버 파일이 변경되었습니다." } }
    }

    suspend fun remove(id: String) = withContext(Dispatchers.IO) { folder(id).deleteRecursively() }

    suspend fun clean(keep: Set<String>) = withContext(Dispatchers.IO) {
        root.listFiles()?.filter { it.name !in keep }?.forEach { it.deleteRecursively() }
    }

    suspend fun reviewSize(id: String): Long = withContext(Dispatchers.IO) {
        folder(id).listFiles()?.sumOf { it.length() } ?: 0L
    }

    suspend fun custom(id: String, uri: Uri): MusicCover {
        val bytes = withContext(Dispatchers.IO) {
            checkNotNull(context.contentResolver.openInputStream(uri)) { "이미지를 읽을 수 없습니다." }.use { input ->
                val result = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(32768)
                while (true) {
                    coroutineContext.ensureActive()
                    val count = input.read(buffer)
                    if (count < 0) break
                    check(result.size() + count <= maxInput) { "이미지는 8MB 이하로 선택하세요." }
                    result.write(buffer, 0, count)
                }
                result.toByteArray()
            }
        }
        return prepare(id, bytes, "사용자 이미지")
    }

    suspend fun official(id: String, edition: String): MusicCover {
        require(validMusicId(edition))
        val data = http.get("https://coverartarchive.org/release/" + edition + "/front-500", maxInput) {
            it == "coverartarchive.org" || it == "archive.org" || it.endsWith(".archive.org")
        }
        return prepare(id, data, "정식 앨범 커버")
    }

    suspend fun youtube(id: String, video: VideoInfo): MusicCover? {
        val videoId = video.url.substringAfter("?v=")
        val sources = video.thumbnails.filter { validMusicThumbnail(it.url, videoId) }
        val best = compareByDescending<MusicThumbnail> { it.width.toLong() * it.height }
        val endpoint = "https://i.ytimg.com/vi/" + videoId + "/"
        val urls = (sources.filter { it.width == it.height && it.width >= 500 }.sortedWith(best).take(2).map { it.url } +
            sources.filter { it.width != it.height && it.height >= 500 }.sortedWith(best).take(2).map { it.url } +
            listOf(endpoint + "maxresdefault.jpg", endpoint + "hqdefault.jpg")).distinct()
        var fallback: MusicCover? = null
        for (url in urls) {
            val host = java.net.URI(url).host.lowercase(java.util.Locale.ROOT)
            val cover = optional { prepare(id, http.get(url, maxInput) { it == host }, "YouTube 썸네일") } ?: continue
            val size = minOf(cover.width, cover.height)
            if (size >= 500 && (cover.width == cover.height || cover.cropped)) return cover
            if (size > minOf(fallback?.width ?: 0, fallback?.height ?: 0)) fallback = cover
        }
        return fallback
    }

    suspend fun frames(id: String, video: VideoInfo): MusicCover? = kotlinx.coroutines.withTimeoutOrNull(175_000) {
        if (video.duration < 4) return@withTimeoutOrNull null
        val temp = withContext(Dispatchers.IO) { File(context.cacheDir, "verification-jobs").apply { mkdirs() }
            .let { File(it, UUID.randomUUID().toString()).apply { mkdirs() } } }
        try {
            val samples = mutableListOf<IntArray>()
            for (fraction in listOf(.18, .40, .64)) {
                val segment = File(temp, "section.mp4")
                val image = File(temp, "frame.jpg")
                try {
                    val data = kotlinx.coroutines.withTimeoutOrNull(55_000) {
                        optional {
                            engine.coverSection(video, video.duration * fraction, segment)
                            engine.ffmpeg(listOf("-v", "error", "-y", "-i", segment.absolutePath, "-map", "0:V:0",
                                "-frames:v", "1", "-vf", "scale=w='min(1200,iw)':h=-2", "-q:v", "2", image.absolutePath))
                            withContext(Dispatchers.IO) { image.readBytes() }
                        }
                    } ?: continue
                    val pixels = withContext(Dispatchers.Default) {
                        val bitmap = decode(data, 256)
                        val small = Bitmap.createScaledBitmap(bitmap, 24, 24, true)
                        try { IntArray(576).also { small.getPixels(it, 0, 24, 0, 0, 24, 24) } }
                        finally { if (small !== bitmap) small.recycle(); bitmap.recycle() }
                    }
                    if (samples.any { similarity(it, pixels) <= 6.0 }) {
                        val cover = prepare(id, data, "영상 프레임")
                        if (cover.width == cover.height || cover.cropped) return@withTimeoutOrNull cover
                    }
                    samples += pixels
                } finally {
                    segment.delete()
                    image.delete()
                }
            }
            null
        } finally {
            temp.deleteRecursively()
        }
    }

    private fun similarity(first: IntArray, second: IntArray): Double = first.indices.sumOf { index ->
        (0..2).sumOf { channel -> abs((first[index] shr (8 * channel) and 255) - (second[index] shr (8 * channel) and 255)) }
    } / (first.size * 4.0)

    suspend fun edit(id: String, cover: MusicCover, mode: String, window: CoverWindow? = null): MusicCover =
        prepare(id, withContext(Dispatchers.IO) { file(id, cover.original).readBytes() }, cover.source, mode, window)

    suspend fun preview(id: String, key: String): Bitmap = withContext(Dispatchers.IO) {
        decode(file(id, key).readBytes(), 480)
    }

    private suspend fun prepare(id: String, data: ByteArray, source: String, mode: String = "auto", window: CoverWindow? = null): MusicCover {
        imageGate.lock()
        try {
            return withContext(Dispatchers.IO) {
                check(data.size in 1..maxInput) { "지원하는 이미지 크기를 초과했습니다." }
                val format = pictureMime(data)
                val bitmap = decode(data, 1600)
                try {
                    val original = store(id, data)
                    val crop = when (mode) {
                        "auto" -> autoRect(bitmap)
                        "square" -> minOf(bitmap.width, bitmap.height).let {
                            CoverRect((bitmap.width - it) / 2, (bitmap.height - it) / 2, it, it)
                        }
                        "manual" -> checkNotNull(window).let {
                            val left = (it.left * bitmap.width).roundToInt().coerceIn(0, bitmap.width - 1)
                            val top = (it.top * bitmap.height).roundToInt().coerceIn(0, bitmap.height - 1)
                            val right = (it.right * bitmap.width).roundToInt().coerceIn(left + 1, bitmap.width)
                            val bottom = (it.bottom * bitmap.height).roundToInt().coerceIn(top + 1, bitmap.height)
                            CoverRect(left, top, right - left, bottom - top)
                        }
                        else -> null
                    }
                    val unchanged = crop == null || (crop.width == bitmap.width && crop.height == bitmap.height)
                    val orientation = runCatching {
                        ExifInterface(data.inputStream()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
                    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
                    val sourceSize = imageSize(data)
                    if (unchanged && data.size <= maxCover && format != "image/webp" &&
                        orientation <= ExifInterface.ORIENTATION_NORMAL && sourceSize == (bitmap.width to bitmap.height)) {
                        return@withContext MusicCover(original, original, format, source, bitmap.width, bitmap.height)
                    }
                    val output = if (unchanged || crop == null) bitmap
                    else Bitmap.createBitmap(bitmap, crop.x, crop.y, crop.width, crop.height)
                    try {
                        val encoded = encode(output)
                        MusicCover(original, store(id, encoded.first), encoded.second, source,
                            encoded.third.first, encoded.third.second, cropped = !unchanged)
                    } finally {
                        if (output !== bitmap) output.recycle()
                    }
                } finally {
                    bitmap.recycle()
                }
            }
        } finally {
            imageGate.unlock()
        }
    }

    private fun store(id: String, data: ByteArray): String {
        val digest = musicSha(data)
        val result = file(id, digest)
        if (result.isFile) return digest
        check(result.parentFile!!.mkdirs() || result.parentFile!!.isDirectory)
        val temporary = File.createTempFile("image-", ".part", result.parentFile)
        try {
            FileOutputStream(temporary).use { it.write(data); it.fd.sync() }
            check(temporary.renameTo(result) || result.isFile) { "커버를 보존할 수 없습니다." }
        } finally {
            temporary.delete()
        }
        return digest
    }

    suspend fun prune(id: String, cover: MusicCover?) = withContext(Dispatchers.IO) {
        val keep = setOf(cover?.original, cover?.output)
        folder(id).listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
    }

    private fun autoRect(bitmap: Bitmap): CoverRect? {
        val scale = (256.0 / maxOf(bitmap.width, bitmap.height)).coerceAtMost(1.0)
        val width = (bitmap.width * scale).roundToInt()
        val height = (bitmap.height * scale).roundToInt()
        val small = Bitmap.createScaledBitmap(bitmap, width, height, true)
        try {
            val pixels = IntArray(width * height)
            small.getPixels(pixels, 0, width, 0, 0, width, height)
            if (pixels.any { it ushr 24 != 255 }) return null
            val rect = albumBounds(pixels, width, height) ?: return null
            fun x(value: Int) = (value.toDouble() * bitmap.width / width).roundToInt()
            fun y(value: Int) = (value.toDouble() * bitmap.height / height).roundToInt()
            return CoverRect(x(rect.x), y(rect.y), x(rect.x + rect.width) - x(rect.x), y(rect.y + rect.height) - y(rect.y))
        } finally {
            if (small !== bitmap) small.recycle()
        }
    }

    private fun encode(bitmap: Bitmap): Triple<ByteArray, String, Pair<Int, Int>> {
        var current = bitmap
        try {
            while (true) {
                val transparent = current.hasAlpha()
                val compress = if (transparent) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
                for (quality in if (transparent) listOf(100) else listOf(94, 86, 78)) {
                    val out = java.io.ByteArrayOutputStream()
                    check(current.compress(compress, quality, out))
                    if (out.size() <= maxCover) return Triple(out.toByteArray(), if (transparent) "image/png" else "image/jpeg",
                        current.width to current.height)
                }
                check(maxOf(current.width, current.height) > 64) { "커버를 인코딩할 수 없습니다." }
                val smaller = Bitmap.createScaledBitmap(current, (current.width * .8).roundToInt().coerceAtLeast(1),
                    (current.height * .8).roundToInt().coerceAtLeast(1), true)
                if (current !== bitmap) current.recycle()
                current = smaller
            }
        } finally {
            if (current !== bitmap) current.recycle()
        }
    }
}

internal fun pictureMime(data: ByteArray): String = when {
    data.size >= 3 && data[0] == 0xff.toByte() && data[1] == 0xd8.toByte() && data[2] == 0xff.toByte() -> "image/jpeg"
    data.size >= 8 && data.copyOfRange(0, 8).contentEquals(byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)) -> "image/png"
    data.size >= 12 && String(data, 0, 4, Charsets.US_ASCII) == "RIFF" &&
        String(data, 8, 4, Charsets.US_ASCII) == "WEBP" -> "image/webp"
    else -> error("JPEG, PNG 또는 WebP 이미지를 선택하세요.")
}

internal fun decode(data: ByteArray, limit: Int): Bitmap = ImageDecoder.decodeBitmap(
    ImageDecoder.createSource(ByteBuffer.wrap(data)),
) { decoder, info, _ ->
    val width = info.size.width
    val height = info.size.height
    check(width > 0 && height > 0 && width.toLong() * height <= 24_000_000L) { "커버 이미지는 2,400만 화소 이하로 선택하세요." }
    val scale = (limit.toDouble() / maxOf(width, height)).coerceAtMost(1.0)
    decoder.setTargetSize((width * scale).roundToInt().coerceAtLeast(1), (height * scale).roundToInt().coerceAtLeast(1))
    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
}

private fun imageSize(data: ByteArray): Pair<Int, Int> {
    val options = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeByteArray(data, 0, data.size, options)
    return options.outWidth to options.outHeight
}
