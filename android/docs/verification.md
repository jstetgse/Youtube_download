# 1단계 빌드 및 검증 결과

2026-12-05, Windows v1.2.1 기준 커밋 `15634a7`. 용도는 스마트폰 설치 검증입니다.

## 빌드

- Temurin JDK 17.0.21.1, Android API 36 SDK, Build Tools 36.0.0, Gradle 9.3.1, AGP 9.1.1, NDK 28.2 및 ADB를 작업 폴더 전용으로 설치했습니다.
- `:app:assembleDebug :app:testDebugUnitTest` 성공. 링크 처리 단위 테스트 3개 통과.
- `apksigner verify`와 `zipalign -c -P 16 4` 통과. 번들에 포함된 ARM64 ELF 258개를 재귀 검사해 모두 16KB 로드 정렬을 확인했습니다.
- APK 크기 123,627,422바이트. SHA-256 `ce4354bae5de79982d090e114a199839b05020d6004bb81e3b3dd185a49de447`.
- 빌드 결과 원본은 로컬 `android/artifacts/stage1/media-downloader-stage1-arm64.apk`에 보존한다.

## Pixel 6a · API 37 · ARM64 · 4KB

| 검사 | 결과 |
|---|---|
| ADB 설치 및 앱 실행 | 통과 |
| YouTube 공유 링크로 Blender의 Sintel 예고편 정보와 화질 조회 | 통과 |
| MP4 저장과 파일 전체 디코딩 | 통과. H.264 영상과 AAC 오디오, 52.27초, 12,051,565바이트 |
| MP3 저장과 파일 전체 디코딩 | 통과. MP3 오디오, 52.25초, 1,483,244바이트 |
| 다운로드 취소 | 취소 안내가 표시됐고 앞서 저장한 두 파일만 남았습니다. |
| YouTube Music 공유 링크 조회 | Kevin MacLeod의 Monkeys Spinning Monkeys 제목과 아티스트를 확인했습니다. |

테스트 영상 [Sintel 예고편, Blender Foundation](https://www.youtube.com/watch?v=HOfdboHvshg) · [Sintel 이용 조건](https://durian.blender.org/sharing/) · [음악 이용 조건, Kevin MacLeod](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400011)

## Android 16 에뮬레이터 · API 36 · 16KB

- `system-images;android-36;google_apis_ps16k;x86_64`에서 `PAGE_SIZE=16384`, `x86_64,arm64-v8a` 및 `libndk_translation.so`를 확인했습니다. 같은 ARM64 APK의 설치와 화면 실행을 확인했습니다.
- 영상 조회를 요청하자 x86_64 변환 실행기가 ARM64 `libandroid.so`를 로드하려다 실패했습니다. 이 환경에서 다운로드와 변환을 확인하지 못했습니다. 실제 ARM64 16KB 기기 또는 ARM64 호스트의 ARM64 16KB 이미지에서 엔진 실행을 검증해야 합니다.

## 남은 검증

- Android 10 기기, 16KB 네이티브 실기기, 사용자 저장 폴더와 파일 저장 도중 강제 종료 복구.
- 2~6단계의 대기열·알림·서비스 시간 제한, 변환·HDR·하드웨어 인코딩, 음악 편집, 기록, 앱·엔진 업데이트, 정식판 서명과 공개 배포.
