import java.net.URI
import java.security.MessageDigest
import java.util.HexFormat
import com.android.build.api.variant.ApplicationAndroidComponentsExtension

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "io.github.jstetgse.mediadownloader"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.jstetgse.mediadownloader"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0-alpha01"
        ndk.abiFilters += "arm64-v8a"
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".verification"
        }
    }

    buildFeatures.compose = true
    packaging.jniLibs.useLegacyPackaging = true
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin.compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)

abstract class BundleYtDlp : DefaultTask() {
    @get:Input abstract val release: Property<String>
    @get:Input abstract val sha256: Property<String>
    @get:OutputDirectory abstract val resources: DirectoryProperty

    @TaskAction
    fun bundle() {
        val version = release.get()
        val source = URI("https://github.com/yt-dlp/yt-dlp/releases/download/$version/yt-dlp")
        val connection = source.toURL().openConnection().apply {
            connectTimeout = 15_000
            readTimeout = 30_000
        }
        val bytes = connection.getInputStream().use { it.readNBytes(16 * 1024 * 1024 + 1) }
        val digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
        check(digest == sha256.get()) { "SHA-256 mismatch for yt-dlp $version" }
        val output = resources.file("raw/ytdlp").get().asFile
        output.parentFile.mkdirs()
        output.writeBytes(bytes)
    }
}

val bundleYtDlp = tasks.register<BundleYtDlp>("bundleYtDlp") {
    release.set("2026.11.23")
    sha256.set("e8665ed64d6b9172773e812f891fb707a0cb1ee8d9ef4fc1acb00cabee4c5256")
    resources.set(layout.buildDirectory.dir("generated/yt-dlp/res"))
}

extensions.configure<ApplicationAndroidComponentsExtension> {
    onVariants { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(bundleYtDlp, BundleYtDlp::resources)
    }
}

dependencies {
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.compose.material3:material3:1.4.0")
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation(files(rootProject.layout.projectDirectory.file(".toolchain/native/ffmpeg-arm64.aar")))
    testImplementation("junit:junit:4.13.2")
}
