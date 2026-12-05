package io.github.jstetgse.mediadownloader

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

internal class LocalProbe(private val tools: DownloadEngine) {
    suspend fun read(file: File, scanDynamic: Boolean = true): LocalInfo {
        val input = listOf("-v", "error", "-format_whitelist", mediaDemuxers)
        val json = JSONObject(tools.probe(input + listOf("-show_streams", "-show_format", "-of", "json", file.absolutePath)))
        val streams = json.optJSONArray("streams").objects()
        val videoObject = streams.firstOrNull {
            it.optString("codec_type") == "video" && it.optJSONObject("disposition")?.optInt("attached_pic") != 1
        }
        val video = videoObject?.toTrack()
        val audio = streams.firstOrNull { it.optString("codec_type") == "audio" }?.toTrack()
        val sides = videoObject?.optJSONArray("side_data_list").objects().toMutableList()
        val dynamic = linkedSetOf<String>()
        if (videoObject?.optString("codec_tag_string")?.lowercase() in setOf("dvhe", "dvh1", "dvav", "dva1")) {
            dynamic += "Dolby Vision"
        }
        if (video != null && (video.hdr || video.codec in setOf("hevc", "av1", "vp9"))) {
            val selection = listOf("-select_streams", video.index.toString())
            val firstFrames = JSONObject(tools.probe(input + selection + listOf(
                "-read_intervals", "%+#64", "-show_frames", "-show_entries", "frame=side_data_list:frame_side_data",
                "-of", "json", file.absolutePath,
            )))
            firstFrames.optJSONArray("frames").objects().forEach { sides += it.optJSONArray("side_data_list").objects() }
            if (scanDynamic) {
                tools.probe(input + selection + listOf(
                    "-show_frames", "-show_entries", "frame_side_data=side_data_type",
                    "-of", "compact=p=0:nk=1", file.absolutePath,
                )) { record -> dynamic += dynamicTypes(record) }
            }
        }
        sides.forEach { dynamic += dynamicTypes(it.optString("side_data_type")) }
        val mastering = sides.firstOrNull { it.optString("side_data_type").contains("Mastering display", true) }?.let(::masteringDisplay)
        val light = sides.firstOrNull { it.optString("side_data_type").contains("Content light", true) }?.let {
            it.optInt("max_content").toString() + "," + it.optInt("max_average")
        }
        val duration = json.optJSONObject("format")?.number("duration")
            ?: listOfNotNull(video?.duration, audio?.duration).maxOrNull() ?: 0.0
        return LocalInfo(duration, video, audio, HdrDetails(mastering, light, dynamic))
    }
}

internal fun dynamicTypes(message: String): Set<String> = buildSet {
    if (message.contains("2094-40", true) || message.contains("HDR10+", true)) add("HDR10+")
    if (message.contains("Dolby Vision", true) || message.contains("DOVI", true)) add("Dolby Vision")
}

internal fun masteringDisplay(side: JSONObject): String {
    fun point(colour: String): String = scaled(side.getString(colour + "_x"), 50000.0).toString() +
        "," + scaled(side.getString(colour + "_y"), 50000.0)
    val peak = scaled(side.getString("max_luminance"), 10000.0)
    val black = scaled(side.getString("min_luminance"), 10000.0)
    return "G(" + point("green") + ")B(" + point("blue") + ")R(" + point("red") +
        ")WP(" + point("white_point") + ")L(" + peak + "," + black + ")"
}

private fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)

private fun JSONObject.number(key: String): Double? = optString(key).toDoubleOrNull()?.takeIf { it.isFinite() }

private fun JSONObject.toTrack(): MediaTrack {
    val side = optJSONArray("side_data_list").objects().firstOrNull { it.has("rotation") }
    val rotation = side?.number("rotation")?.toInt() ?: optJSONObject("tags")?.optInt("rotate") ?: 0
    val sar = fraction(optString("sample_aspect_ratio")).takeIf { it.isFinite() && it > 0 } ?: 1.0
    val pix = optString("pix_fmt")
    val bits = optString("bits_per_raw_sample").toIntOrNull()?.takeIf { it > 0 } ?: when {
        Regex("(p16|yuv.*16|p016)").containsMatchIn(pix) -> 16
        Regex("(p12|yuv.*12|p012)").containsMatchIn(pix) -> 12
        Regex("(p10|yuv.*10|p010)").containsMatchIn(pix) -> 10
        else -> 8
    }
    return MediaTrack(
        optInt("index"), optString("codec_name"), optInt("width"), optInt("height"), sar,
        fraction(optString("avg_frame_rate")).takeIf { it.isFinite() && it > 0 } ?: fraction(optString("r_frame_rate")),
        optString("bit_rate").toLongOrNull() ?: 0, number("start_time"), number("duration"),
        ((rotation % 360) + 360) % 360, pix, bits, optString("color_primaries"),
        optString("color_transfer"), optString("color_space"), optString("color_range"),
    )
}
