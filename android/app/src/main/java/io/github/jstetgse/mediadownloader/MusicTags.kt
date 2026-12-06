package io.github.jstetgse.mediadownloader

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest

private val id3Fields = linkedMapOf("title" to "TIT2", "artist" to "TPE1", "album" to "TALB",
    "albumArtist" to "TPE2", "year" to "TYER", "track" to "TRCK", "genre" to "TCON", "composer" to "TCOM")
private const val maxTag = 16 * 1024 * 1024

internal class MusicTagFailure(cause: Exception) : Exception("음악 다운로드 완료 · 태그 기록 실패. 원본 MP3가 보존되었습니다.", cause)

/** Replaces ID3 using unchanged MPEG bytes, including the original Xing gapless information. */
internal suspend fun writeMusicTags(
    input: File, target: File, details: MusicDetails, cover: ByteArray?,
): File = withContext(Dispatchers.IO) {
    val header = musicId3(details.tags, cover)
    if (header.isEmpty()) return@withContext input
    checkSpace(target.parentFile!!, input.length() + header.size)
    val partial = File(target.parentFile, "music-tagging.part")
    try {
        val original = RandomAccessFile(input, "r").use { source ->
            val range = audioRange(source)
            check(range.last >= range.first) { "MP3 오디오가 비어 있습니다." }
            FileOutputStream(partial).use { result ->
                result.write(header)
                val hash = readAudio(source, range, result, coroutineContext::ensureActive)
                result.fd.sync()
                hash
            }
        }
        RandomAccessFile(partial, "r").use { result ->
            val written = ByteArray(header.size).also { result.readFully(it) }
            check(written.contentEquals(header)) { "ID3 태그와 앨범 커버를 검증하지 못했습니다." }
            check(readAudio(result, audioRange(result), null, coroutineContext::ensureActive) == original) {
                "태깅 전후 압축 오디오 SHA-256이 일치하지 않습니다."
            }
        }
        coroutineContext.ensureActive()
        check(partial.renameTo(target)) { "검증된 MP3를 보존할 수 없습니다." }
        target
    } finally {
        partial.delete()
    }
}

internal fun musicId3(tags: Map<String, String>, cover: ByteArray?): ByteArray {
    val bytes = ByteArrayOutputStream()
    DataOutputStream(bytes).use { frames ->
        for ((key, frame) in id3Fields) {
            val value = tags[key]?.filter { it >= ' ' && it != '\u007f' }?.trim()?.take(256) ?: continue
            if (value.isBlank()) continue
            writeFrame(frames, frame, byteArrayOf(1) + value.toByteArray(Charsets.UTF_16))
        }
        if (cover != null) {
            val mime = pictureMime(cover)
            require(mime in listOf("image/jpeg", "image/png") && cover.size <= 1024 * 1024)
            writeFrame(frames, "APIC", byteArrayOf(0) + mime.toByteArray(Charsets.US_ASCII) + byteArrayOf(0, 3, 0) + cover)
        }
    }
    if (bytes.size() == 0) return ByteArray(0)
    val size = bytes.size()
    val header = byteArrayOf(73, 68, 51, 3, 0, 0, (size shr 21 and 127).toByte(),
        (size shr 14 and 127).toByte(), (size shr 7 and 127).toByte(), (size and 127).toByte())
    return header + bytes.toByteArray()
}

private fun writeFrame(out: DataOutputStream, id: String, payload: ByteArray) {
    out.writeBytes(id)
    out.writeInt(payload.size)
    out.writeShort(0)
    out.write(payload)
}

private fun audioRange(file: RandomAccessFile): LongRange {
    var start = 0L
    var end = file.length()
    val header = ByteArray(10)
    var tagCount = 0
    while (end - start >= header.size) {
        file.seek(start)
        file.readFully(header)
        if (String(header, 0, 3, Charsets.US_ASCII) != "ID3") break
        check(++tagCount <= 8) { "원본에 중복 ID3 태그가 너무 많습니다." }
        val version = header[3].toInt()
        check(version in 2..4 && header.drop(6).all { it.toInt() in 0..127 }) { "원본 ID3 태그 형식이 올바르지 않습니다." }
        val size = header.drop(6).fold(0) { value, part -> (value shl 7) or part.toInt() }
        check(size <= maxTag) { "원본 ID3 태그가 너무 큽니다." }
        start += 10L + size + if (version == 4 && (header[5].toInt() and 16) != 0) 10 else 0
        check(start < end) { "원본 MP3 오디오를 확인할 수 없습니다." }
    }
    if (end - start >= 128) {
        file.seek(end - 128)
        if (file.read() == 84 && file.read() == 65 && file.read() == 71) end -= 128
    }
    if (end - start >= 32) {
        file.seek(end - 32)
        val footer = ByteArray(32).also { file.readFully(it) }
        if (String(footer, 0, 8, Charsets.US_ASCII) == "APETAGEX") {
            val info = ByteBuffer.wrap(footer).order(ByteOrder.LITTLE_ENDIAN)
            val size = info.getInt(12)
            val headerSize = if (info.getInt(20) < 0) 32L else 0L
            check(size in 32..maxTag && size + headerSize < end - start) { "원본 APE 태그를 확인할 수 없습니다." }
            end -= size + headerSize
        }
    }
    file.seek(start)
    check(file.read() == 255 && file.read() and 224 == 224) { "MP3 압축 오디오 시작을 확인할 수 없습니다." }
    return start until end
}

internal suspend fun musicAudioHash(input: File): String = withContext(Dispatchers.IO) {
    RandomAccessFile(input, "r").use { source ->
        readAudio(source, audioRange(source), null, coroutineContext::ensureActive)
    }
}

private fun readAudio(file: RandomAccessFile, range: LongRange, output: FileOutputStream?, checkActive: () -> Unit): String {
    val hash = MessageDigest.getInstance("SHA-256")
    file.seek(range.first)
    var left = range.last - range.first + 1
    val buffer = ByteArray(65536)
    while (left > 0) {
        checkActive()
        val count = minOf(left, buffer.size.toLong()).toInt()
        file.readFully(buffer, 0, count)
        hash.update(buffer, 0, count)
        output?.write(buffer, 0, count)
        left -= count
    }
    return hash.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
}
