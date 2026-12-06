package io.github.jstetgse.mediadownloader

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.PackageInfo
import android.os.Build
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import org.bouncycastle.openpgp.PGPPublicKeyRingCollection
import org.bouncycastle.openpgp.PGPSignatureList
import org.bouncycastle.openpgp.PGPUtil
import org.bouncycastle.openpgp.bc.BcPGPObjectFactory
import org.bouncycastle.openpgp.operator.bc.BcKeyFingerprintCalculator
import org.bouncycastle.openpgp.operator.bc.BcPGPContentVerifierBuilderProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URI

private const val releasesRepo = "jstetgse/Media-Downloader-Releases"
private const val engineRepo = "yt-dlp/yt-dlp"
private val androidTag = Regex("android-v(0|[1-9][0-9]{0,4})\\.(0|[1-9][0-9]{0,4})\\.(0|[1-9][0-9]{0,4})")
internal val engineTag = Regex("[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}(\\.[0-9]{1,3})?")
private val digestPattern = Regex("[0-9a-f]{64}")
private const val apkAsset = "Media-Downloader-Android-arm64.apk"
private const val apkLimit = 350L * 1024 * 1024
private const val engineLimit = 16L * 1024 * 1024

internal data class AppUpdate(
    val tag: String, val version: String, val code: Long, val packageName: String,
    val size: Long, val sha256: String, val cert: String, val notes: String,
)
internal data class EngineUpdate(val version: String, val size: Long, val notes: String = "")
internal data class UpdateScreenState(
    val engineVersion: String = "2026.11.23",
    val app: AppUpdate? = null, val engine: EngineUpdate? = null,
    val apk: File? = null, val message: String? = null, val busy: Boolean = false,
    val appCheckedAt: Long? = null, val engineCheckedAt: Long? = null,
)

internal fun compareVersion(first: String, second: String): Int {
    val a = first.split('.').map(String::toInt)
    val b = second.split('.').map(String::toInt)
    for (index in 0 until maxOf(a.size, b.size)) {
        val difference = (a.getOrNull(index) ?: 0).compareTo(b.getOrNull(index) ?: 0)
        if (difference != 0) return difference
    }
    return 0
}

internal fun verifyUpdateSignature(key: ByteArray, bytes: ByteArray, signature: ByteArray): Boolean {
    if (key.size != 32 || signature.size != 64) return false
    val verifier = Ed25519Signer()
    verifier.init(false, Ed25519PublicKeyParameters(key, 0))
    verifier.update(bytes, 0, bytes.size)
    return verifier.verifySignature(signature)
}

internal fun decodeAppUpdate(
    key: ByteArray, bytes: ByteArray, signature: ByteArray, tag: String, packageName: String,
    installedCode: Long, installedCert: String, remoteBytes: Long,
): AppUpdate {
    check(verifyUpdateSignature(key, bytes, signature)) { "Android 업데이트 매니페스트 서명이 올바르지 않습니다." }
    val json = JSONObject(bytes.toString(Charsets.UTF_8))
    val version = tag.removePrefix("android-v")
    val code = json.getLong("versionCode")
    val size = json.getLong("bytes")
    val hash = json.getString("sha256")
    val cert = json.getString("certificateSha256")
    val notes = json.optString("notes", "")
    check(json.getInt("schema") == 1 && androidTag.matches(tag) && json.getString("tag") == tag &&
        json.getString("packageName") == packageName && json.getString("versionName") == version &&
        json.getString("name") == apkAsset && size == remoteBytes && size in 1..apkLimit &&
        code > installedCode && digestPattern.matches(hash) && cert == installedCert && notes.length <= 8000) {
        "Android 업데이트의 버전, 파일 또는 앱 정보가 일치하지 않습니다."
    }
    return AppUpdate(tag, version, code, packageName, size, hash, cert, notes)
}

internal fun engineChecksum(list: String): String {
    val entries = list.lineSequence().mapNotNull {
        Regex("^([0-9a-f]{64}) [ *]yt-dlp\\r?$").matchEntire(it)?.groupValues?.get(1)
    }.toList()
    return checkNotNull(entries.singleOrNull()) { "공식 yt-dlp 체크섬을 찾지 못했습니다." }
}

internal fun verifyEngineSignature(key: ByteArray, bytes: ByteArray, signature: ByteArray) {
    val armor = key.toString(Charsets.US_ASCII).replace("\r\n", "\n").toByteArray(Charsets.US_ASCII)
    check(musicSha(armor) == "45d6b415928b5f3e228b461fa9e6d7eb56a824931c785ece00279a06c7a6d6e5") {
        "공식 yt-dlp 공개키 지문이 일치하지 않습니다."
    }
    val keys = PGPPublicKeyRingCollection(PGPUtil.getDecoderStream(armor.inputStream()), BcKeyFingerprintCalculator())
    val packets = BcPGPObjectFactory(PGPUtil.getDecoderStream(signature.inputStream()))
    val signatures = packets.nextObject() as? PGPSignatureList ?: error("공식 체크섬 서명을 읽지 못했습니다.")
    check(signatures.size() == 1 && packets.nextObject() == null) { "체크섬 서명 형식을 검증하지 못했습니다." }
    val signed = signatures.get(0)
    val signer = checkNotNull(keys.getPublicKey(signed.keyID)) { "공식 배포 공개키에 서명자가 없습니다." }
    signed.init(BcPGPContentVerifierBuilderProvider(), signer)
    signed.update(bytes)
    check(signed.verify()) { "yt-dlp 체크섬 서명이 올바르지 않습니다." }
}

internal class UpdateTransport {
    private val downloadHosts = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com")

    private suspend fun read(uri: URI, api: Boolean, limit: Long, destination: File? = null): ByteArray =
        runInterruptible(Dispatchers.IO) {
            var current = uri
            repeat(6) {
                check(current.scheme == "https" && current.port == -1 && current.userInfo == null &&
                    (if (api) current.host == "api.github.com" else current.host in downloadHosts)) { "공식 업데이트 주소가 아닙니다." }
                val connection = current.toURL().openConnection() as HttpURLConnection
                try {
                    connection.instanceFollowRedirects = false
                    connection.connectTimeout = 12_000
                    connection.readTimeout = 20_000
                    if (api) connection.setRequestProperty("Accept", "application/vnd.github+json")
                    connection.setRequestProperty("User-Agent", "MediaDownloader-Android")
                    val status = connection.responseCode
                    if (status in listOf(301, 302, 303, 307, 308)) {
                        current = current.resolve(checkNotNull(connection.getHeaderField("Location")))
                    } else {
                        check(status == 200) { "업데이트 서버 HTTP " + status }
                        check(connection.contentLengthLong <= limit) { "업데이트 파일 크기가 허용 범위를 초과했습니다." }
                        val buffer = ByteArray(64 * 1024)
                        val memory = ByteArrayOutputStream()
                        val file = destination?.let(::FileOutputStream)
                        try {
                            val sink = file ?: memory
                            connection.inputStream.use { source ->
                                var count = 0L
                                while (true) {
                                    if (Thread.currentThread().isInterrupted) throw InterruptedException()
                                    val read = source.read(buffer)
                                    if (read < 0) break
                                    count += read
                                    check(count <= limit) { "업데이트 파일 크기가 허용 범위를 초과했습니다." }
                                    sink.write(buffer, 0, read)
                                }
                            }
                            file?.fd?.sync()
                            return@runInterruptible memory.toByteArray()
                        } finally {
                            file?.close()
                        }
                    }
                } finally {
                    connection.disconnect()
                }
            }
            error("업데이트 서버 주소를 확인할 수 없습니다.")
        }

    suspend fun releases(page: Int) = JSONArray(read(URI("https://api.github.com/repos/" + releasesRepo +
        "/releases?per_page=50&page=" + page), true, 8L * 1024 * 1024).toString(Charsets.UTF_8))

    suspend fun engineRelease() = JSONObject(read(URI("https://api.github.com/repos/" + engineRepo + "/releases/latest"),
        true, 2L * 1024 * 1024).toString(Charsets.UTF_8))

    suspend fun asset(repo: String, tag: String, file: String, limit: Long, destination: File? = null): ByteArray {
        require(repo in setOf(releasesRepo, engineRepo) && Regex("[A-Za-z0-9.-]+").matches(tag) &&
            Regex("[A-Za-z0-9.-]+").matches(file))
        return read(URI("https://github.com/" + repo + "/releases/download/" + tag + "/" + file), false, limit, destination)
    }
}

internal class UpdateManager(private val context: Context, private val transport: UpdateTransport = UpdateTransport()) {
    private val directory = File(context.filesDir, "verified-updates")
    private val manager = context.packageManager
    private val resourceKey = context.getString(R.string.android_update_public_key)
    val appUpdatesConfigured: Boolean get() = resourceKey.isNotBlank() && !context.packageName.endsWith(".verification")

    suspend fun findApp(): AppUpdate? {
        check(appUpdatesConfigured) { "이 빌드에는 정식 Android 업데이트 공개키가 설정되지 않았습니다." }
        val eligible = mutableListOf<JSONObject>()
        for (page in 1..20) {
            val releases = transport.releases(page)
            eligible += releases.musicObjects().filter {
                androidTag.matches(it.optString("tag_name")) && !it.optBoolean("draft", true) && !it.optBoolean("prerelease", true)
            }
            if (releases.length() < 50) break
            check(page < 20) { "전체 Android 릴리스 목록을 확인할 수 없습니다." }
        }
        val release = eligible.maxWithOrNull { a, b -> compareVersion(a.getString("tag_name").removePrefix("android-v"),
            b.getString("tag_name").removePrefix("android-v")) } ?: return null
        val tag = release.getString("tag_name")
        val installed = installed()
        val current = installed.versionName.orEmpty().substringBefore('-')
        if (Regex("\\d+\\.\\d+\\.\\d+").matches(current) && compareVersion(tag.removePrefix("android-v"), current) < 0) return null
        val bytes = transport.asset(releasesRepo, tag, "android-update.json", 32_000)
        val signature = transport.asset(releasesRepo, tag, "android-update.json.sig", 64)
        val asset = checkNotNull(release.optJSONArray("assets").musicObjects().singleOrNull { it.optString("name") == apkAsset })
        // A signed descriptor for the version already installed is a normal no-update result.
        val key = Base64.decode(resourceKey, Base64.DEFAULT)
        check(verifyUpdateSignature(key, bytes, signature)) { "Android 업데이트 매니페스트 서명이 올바르지 않습니다." }
        val declaredCode = JSONObject(bytes.toString(Charsets.UTF_8)).getLong("versionCode")
        val update = decodeAppUpdate(key, bytes, signature, tag, context.packageName,
            if (declaredCode <= installed.longVersionCode) declaredCode - 1 else installed.longVersionCode,
            certificate(installed), asset.getLong("size"))
        return update.takeIf { it.code > installed.longVersionCode }
    }

    suspend fun fetchApp(update: AppUpdate): File = withContext(Dispatchers.IO) {
        directory.mkdirs()
        val temporary = File(directory, "app-pending.apk")
        val apk = File(directory, "verified.apk")
        try {
            transport.asset(releasesRepo, update.tag, apkAsset, update.size, temporary)
            validateApk(temporary, update)
            android.system.Os.rename(temporary.absolutePath, apk.absolutePath)
            apk
        } finally {
            temporary.delete()
        }
    }

    suspend fun installationSource(apk: File, update: AppUpdate) = withContext(Dispatchers.IO) {
        validateApk(apk, update)
        check(manager.canRequestPackageInstalls()) { "이 앱에 알 수 없는 앱 설치 권한을 허용한 뒤 다시 시도하세요." }
        val installer = manager.packageInstaller
        val parameters = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(update.size)
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
        }
        val id = installer.createSession(parameters)
        try {
            installer.openSession(id).use { session ->
                session.openWrite("base.apk", 0, update.size).use { output ->
                    apk.inputStream().use { input ->
                        val digest = fingerprint(input, output, coroutineContext::ensureActive)
                        check(digest.bytes == update.size && digest.sha256 == update.sha256) { "설치 세션 파일 검증에 실패했습니다." }
                    }
                    session.fsync(output)
                }
                val status = Intent(context, InstallResultReceiver::class.java).setAction(context.packageName + ".UPDATE_RESULT")
                session.commit(PendingIntent.getBroadcast(context, id, status,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE).intentSender)
            }
        } catch (failure: Exception) {
            installer.abandonSession(id)
            throw failure
        }
    }

    internal suspend fun validateApk(apk: File, update: AppUpdate) {
        val scope = currentCoroutineContext()
        val digest = apk.inputStream().use { fingerprint(it, checkActive = scope::ensureActive) }
        check(digest.bytes == update.size && digest.sha256 == update.sha256) { "APK SHA-256 또는 크기가 일치하지 않습니다." }
        val archive = checkNotNull(manager.getPackageArchiveInfo(apk.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES)) {
            "Android에서 APK 정보를 읽을 수 없습니다."
        }
        val current = installed()
        check(archive.packageName == current.packageName && archive.packageName == update.packageName &&
            archive.longVersionCode == update.code && archive.longVersionCode > current.longVersionCode &&
            archive.versionName == update.version && certificate(archive) == update.cert && certificate(current) == update.cert) {
            "APK 패키지, 버전 또는 서명 인증서가 일치하지 않습니다."
        }
    }

    suspend fun findEngine(active: String): EngineUpdate? {
        val release = transport.engineRelease()
        val tag = release.getString("tag_name")
        check(engineTag.matches(tag) && !release.optBoolean("draft", true) && !release.optBoolean("prerelease", true)) {
            "공식 yt-dlp 안정 버전을 확인하지 못했습니다."
        }
        if (compareVersion(tag, active) <= 0) return null
        val file = checkNotNull(release.optJSONArray("assets").musicObjects().singleOrNull { it.optString("name") == "yt-dlp" })
        val size = file.getLong("size")
        check(size in 1..engineLimit)
        return EngineUpdate(tag, size, release.optString("body").take(8000))
    }

    suspend fun fetchEngine(update: EngineUpdate): File = withContext(Dispatchers.IO) {
        val key = context.resources.openRawResource(R.raw.ytdlp_public).use { it.readBytes() }
        val list = transport.asset(engineRepo, update.version, "SHA2-256SUMS", 64_000)
        val signature = transport.asset(engineRepo, update.version, "SHA2-256SUMS.sig", 4096)
        verifyEngineSignature(key, list, signature)
        val sha = engineChecksum(list.toString(Charsets.UTF_8))
        directory.mkdirs()
        val temporary = File.createTempFile("engine-", ".part", directory)
        try {
            transport.asset(engineRepo, update.version, "yt-dlp", update.size, temporary)
            val digest = temporary.inputStream().use { fingerprint(it, checkActive = coroutineContext::ensureActive) }
            check(digest.bytes == update.size && digest.sha256 == sha) { "yt-dlp SHA-256 또는 크기가 일치하지 않습니다." }
            temporary
        } catch (failure: Exception) {
            temporary.delete()
            throw failure
        }
    }

    private fun installed() = manager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
    private fun certificate(pkg: PackageInfo): String {
        val signer = checkNotNull(pkg.signingInfo?.apkContentsSigners?.singleOrNull()) { "APK 서명 인증서를 확인하지 못했습니다." }
        return musicSha(signer.toByteArray())
    }
}

class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val prefs = context.getSharedPreferences("update-install", Context.MODE_PRIVATE)
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val review = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            review.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(review) }
        } else {
            val message = if (status == PackageInstaller.STATUS_SUCCESS) "앱 업데이트를 설치했습니다."
            else "앱 설치를 완료하지 못했습니다."
            prefs.edit().putString("result", message).apply()
        }
    }
}
