# Android beta01 의존성과 라이선스 검증

`artifacts/stage6/native-inventory.tsv`에 APK의 실제 네이티브 ELF 259개 경로와 고지 파일을 기록했다. Java·Kotlin 런타임 전이 의존성은 `artifacts/stage6/release-dependencies.txt`에 있다.

| 구성 | 확인 결과 |
| --- | --- |
| FFmpeg·FFprobe·전이 라이브러리 | youtubedl-android `0.18.1` AAR. 기존 Pixel 6a에서 FFmpeg 7.1.1의 `--enable-gpl`, `--enable-version3`, libx264 및 공유 빌드를 확인했다. 업스트림 문서는 Termux 빌드 방법을 제시한다. 이 AAR에 대응하는 정확한 Termux 리비전, 패키지별 소스와 모든 패치는 확인되지 않았다. [FFmpeg 라이선스](https://ffmpeg.org/legal.html) · [AAR 빌드 설명](https://github.com/yausername/youtubedl-android/blob/0.18.1/BUILD_FFMPEG.md) |
| x265 4.1 | 원본 아카이브 SHA-256 `a31699c6a89806b74b0151e5e6a7df65de4b49050482fe5ebf8a4379d7af8f29`. 로컬 `COPYING`의 GPL v2 또는 이후 버전 문구를 확인했다. Android 8비트·Main10 옵션과 로컬 패치는 `scripts/build-native.ps1`과 `scripts/repack-ffmpeg.py`에 있다. FFmpeg와 함께 배포하는 바이너리의 GPL 적용 범위와 대응 소스 제공 방식을 확인해야 한다. [x265 라이선스](https://github.com/videolan/x265/blob/master/COPYING) |
| WebP·SharpYUV 1.6.0 | 재빌드한 ARM64 공유 라이브러리. 로컬 원본 SHA-256 `e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564`. [WebP 라이선스](https://github.com/webmproject/libwebp/blob/v1.6.0/COPYING) |
| yt-dlp 2026.11.23·EJS | 공식 소스 배포 파일을 버전과 SHA-256으로 고정했다. zipimport 파일에 들어 있는 제3자 구성의 고지와 버전도 확인 대상이다. [yt-dlp 배포 파일 라이선스](https://github.com/yt-dlp/yt-dlp#release-files) |
| CPython 3.12 계열·QuickJS·CA 번들 | youtubedl-android AAR에서 공급한다. 정확한 CPython 패치 버전, QuickJS 커밋, CA 번들 출처·버전 및 전이 라이브러리별 대응 소스 확인이 남아 있다. [CPython 라이선스](https://docs.python.org/3.12/license.html) · [QuickJS 프로젝트](https://bellard.org/quickjs/) |
| AndroidX·Compose·Room·Media3, Kotlin, Bouncy Castle | 릴리스 의존성 트리에서 해석 버전과 전이 모듈을 기록했다. 배포 고지에 AndroidX 계열 및 Bouncy Castle의 원문을 연결한다. [AndroidX 라이선스](https://android.googlesource.com/platform/frameworks/support/+/androidx-main/LICENSE.txt) · [Bouncy Castle 라이선스](https://www.bouncycastle.org/about/bouncy-castle-licence/) |

FFmpeg는 GPL 옵션을 켠 실제 빌드로 검토한다. 적용 범위와 정확한 대응 소스·패치·빌드 조건·고지의 확인은 공개 배포 차단 항목이다.
