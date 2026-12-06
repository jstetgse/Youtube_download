# 내장 엔진과 배포 확인

| 구성 요소 | 공급원 |
|---|---|
| Android용 Python·QuickJS·CA 인증서 | youtubedl-android 0.18.1 Android AAR |
| yt-dlp 및 EJS | 공식 yt-dlp 2026.11.23 Python zipimport 파일, SHA-256 고정 |
| FFmpeg·FFprobe 및 기본 공유 라이브러리 | youtubedl-android 0.18.1 FFmpeg AAR, SHA-256 고정 |
| WebP·SharpYUV | WebP 1.6.0 소스, NDK 28.2로 ARM64 공유 라이브러리 재빌드 |
| x265 | VideoLAN x265 4.1 소스, NDK 28.2로 8비트 및 Main10 멀티라이브러리 재빌드 |
| C++ 런타임 | 동일 NDK의 ARM64 libc++ 공유 라이브러리 |

WebP는 도구·예제 바이너리를 끄고 인코더, 디코더, 컨테이너 처리 및 SharpYUV 공유 라이브러리를 빌드합니다. 4KB 정렬이었던 WebP 계열 5개를 교체하고 누락됐던 libc++ 런타임을 FFmpeg 라이브러리 아카이브에 추가했습니다.

3단계의 x265 빌드는 10비트 정적 라이브러리를 8비트 공개 API가 있는 공유 라이브러리에 연결합니다. 소스 SHA-256은 `a31699c6a89806b74b0151e5e6a7df65de4b49050482fe5ebf8a4379d7af8f29`입니다. 빌드 스크립트가 동일한 소스와 옵션을 사용하며, 재패키징 중 기존 FFmpeg가 요구하는 `x265_api_get_215` 심벌과 SONAME 및 16KB ELF 정렬을 검사합니다. Pixel 6a에서 이 라이브러리를 로드한 FFmpeg가 `yuv420p10le` 형식을 제공하는 것을 확인했습니다. 공개 배포용 대응 소스에는 이 소스, 빌드 옵션 및 스크립트에서 적용한 Android 패치를 포함해야 합니다.

Pixel 6a에서 `ffmpeg -version`으로 FFmpeg 7.1.1과 `--enable-gpl`, `--enable-version3`, `--enable-shared`, `--enable-libx264`, `--enable-libmp3lame`, `--enable-libwebp`, `--enable-libzimg`, `--enable-mediacodec`를 확인했습니다. 출력에 `--enable-nonfree`는 표시되지 않았습니다. 공개 배포 전 GPL v3 이상 조건에 맞추어 업스트림 FFmpeg와 전이 라이브러리의 정확한 대응 소스·빌드 옵션·패치를 확인하고 고지를 준비해야 합니다.

- [Android 엔진의 FFmpeg 빌드 개요](https://github.com/yausername/youtubedl-android/blob/0.18.1/BUILD_FFMPEG.md)
- [FFmpeg 라이선스](https://ffmpeg.org/legal.html)
- [yt-dlp 릴리스 파일과 라이선스](https://github.com/yt-dlp/yt-dlp#release-files)
- [WebP 1.6.0 소스](https://github.com/webmproject/libwebp/tree/v1.6.0)
