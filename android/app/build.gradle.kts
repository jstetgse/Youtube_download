import java.net.URI
import java.security.MessageDigest
import java.util.HexFormat
import com.android.build.api.variant.ApplicationAndroidComponentsExtension

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
}

android {
    namespace = "io.github.jstetgse.mediadownloader"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "io.github.jstetgse.mediadownloader"
        minSdk = 29
        targetSdk = 36
        versionCode = 11
        versionName = "1.0.0-beta01"
        ndk.abiFilters += "arm64-v8a"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        val updatePublicKey = providers.gradleProperty("androidUpdatePublicKey").orElse("").get()
        require(updatePublicKey.isEmpty() || Regex("[A-Za-z0-9+/]{43}=").matches(updatePublicKey))
        resValue("string", "android_update_public_key", updatePublicKey)
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".verification"
        }
        create("motion") {
            initWith(getByName("release"))
            applicationIdSuffix = ".motion"
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += "release"
        }
    }

    buildFeatures.compose = true
    buildFeatures.resValues = true
    packaging.jniLibs.useLegacyPackaging = true
    packaging.jniLibs.excludes += setOf("**/armeabi-v7a/**", "**/x86/**", "**/x86_64/**")
    packaging.jniLibs.keepDebugSymbols += "**/*.zip.so"
    sourceSets.getByName("main").jniLibs.srcDir(rootProject.file(".toolchain/native/launcher"))
    sourceSets.getByName("androidTest").assets.srcDir("schemas")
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
        if (variant.buildType == "debug" && providers.gradleProperty("stage5UpdateFixture").orNull == "true") {
            variant.outputs.forEach {
                it.versionCode.set(it.versionCode.get() + 1)
                it.versionName.set("1.0.1")
            }
        }
    }
}

dependencies {
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.compose.material:material:1.13.1")
    implementation("org.bouncycastle:bcpg-jdk18on:1.84")
    implementation("androidx.room:room-runtime:2.8.5")
    implementation("androidx.media3:media3-transformer:1.11.1")
    implementation("androidx.media3:media3-effect:1.11.1")
    ksp("androidx.room:room-compiler:2.8.5")
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation(files(rootProject.layout.projectDirectory.file(".toolchain/native/ffmpeg-arm64.aar")))
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
}

ksp {
    arg("room.schemaLocation", layout.projectDirectory.dir("schemas").asFile.absolutePath)
}
