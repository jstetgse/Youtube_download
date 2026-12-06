package io.github.jstetgse.mediadownloader

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URLEncoder

internal data class ArtistPhoto(val bytes: ByteArray, val mime: String, val name: String, val attribution: String)

internal suspend fun artistPhoto(client: MusicBrainzClient, artistId: String): ArtistPhoto? {
    require(validMusicId(artistId))
    val artist = client.request("artist/" + artistId, "inc" to "url-rels")
    val link = artist.optJSONArray("relations").musicObjects().firstOrNull { it.optString("type") == "wikidata" }
        ?.optJSONObject("url")?.musicText("resource") ?: return null
    val item = Regex("^https?://(?:www\\.)?wikidata\\.org/wiki/(Q\\d+)$").matchEntire(link)?.groupValues?.get(1) ?: return null
    val hosts = setOf("www.wikidata.org", "commons.wikimedia.org", "upload.wikimedia.org")
    suspend fun get(url: String): JSONObject =
        JSONObject(client.http.get(url, 2 * 1024 * 1024) { it in hosts }.toString(Charsets.UTF_8))
    val claims = get("https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=" + item + "&property=P18&format=json")
        .optJSONObject("claims")?.optJSONArray("P18").musicObjects()
    val claim = claims.firstOrNull { it.optString("rank") == "preferred" }
        ?: claims.firstOrNull { it.optString("rank") == "normal" } ?: return null
    val name = claim.optJSONObject("mainsnak")?.optJSONObject("datavalue")?.musicText("value") ?: return null
    if (!Regex("\\.(jpe?g|png)$", RegexOption.IGNORE_CASE).containsMatchIn(name)) return null
    val image = get("https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url%7Cextmetadata" +
        "&iiextmetadatafilter=Artist%7CLicenseShortName%7CLicenseUrl%7CCredit&format=json&formatversion=2&titles=" +
        URLEncoder.encode("File:" + name, Charsets.UTF_8.name()))
        .optJSONObject("query")?.optJSONArray("pages").musicObjects().firstOrNull()
        ?.optJSONArray("imageinfo").musicObjects().firstOrNull() ?: return null
    val meta = image.optJSONObject("extmetadata") ?: return null
    fun detail(key: String) = meta.optJSONObject(key)?.optString("value")?.replace(Regex("<[^>]*>"), "")
        ?.trim()?.take(500)?.takeIf(String::isNotBlank)
    val author = detail("Artist") ?: return null
    val license = detail("LicenseShortName") ?: return null
    val licenseUrl = detail("LicenseUrl")
    if (!Regex("^(CC BY(-SA)? [234]\\.0|CC0|Public domain)$", RegexOption.IGNORE_CASE).matches(license)) return null
    if (license.startsWith("CC BY", true) &&
        !Regex("^https?://creativecommons\\.org/(licenses|publicdomain)/.*").matches(licenseUrl.orEmpty())) return null
    val source = image.optString("descriptionurl").takeIf(String::isNotBlank) ?: return null
    val bytes = client.http.get(image.optString("url"), 8 * 1024 * 1024) { it in hosts }
    val mime = pictureMime(bytes)
    if (mime != "image/jpeg" && mime != "image/png") return null
    return ArtistPhoto(bytes, mime, name, listOfNotNull("아티스트 사진", "파일 " + name, "저작자 " + author,
        "라이선스 " + license, licenseUrl, "출처 " + source, detail("Credit")).joinToString("\n") + "\n")
}

internal suspend fun saveArtistPhoto(context: Context, tree: Uri, photo: ArtistPhoto) = withContext(Dispatchers.IO) {
    val resolver = context.contentResolver
    val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    val safeName = photo.name.substringBeforeLast('.').replace(Regex("[\\\\/:*?\"<>|]"), "_").take(100)
    check(safeName.isNotBlank())
    val saved = mutableListOf<Uri>()
    fun create(mime: String, name: String, data: ByteArray) {
        val result = checkNotNull(DocumentsContract.createDocument(resolver, parent, mime, name))
        saved += result
        checkNotNull(resolver.openOutputStream(result, "w")).use { it.write(data) }
    }
    try {
        create(photo.mime, safeName + if (photo.mime == "image/png") ".png" else ".jpg", photo.bytes)
        create("text/plain", safeName + " 출처.txt", photo.attribution.toByteArray(Charsets.UTF_8))
    } catch (failure: Exception) {
        saved.forEach { runCatching { DocumentsContract.deleteDocument(resolver, it) } }
        throw failure
    }
}
