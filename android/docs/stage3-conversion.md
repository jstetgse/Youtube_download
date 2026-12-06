# 3단계 로컬 변환과 HDR

2단계 Git 마일스톤은 `ab0db74`다. 보존 APK는 `android/artifacts/stage2/media-downloader-stage2-arm64.apk`이며 SHA-256은 `773dc2a8d3305feb55b84e07af0107e060500a84e05bc741fb0613a5e228d0ad`다.

## Windows v1.2.1과 Android 대응

| Windows v1.2.1 | Android 3단계 |
|---|---|
| 파일 열기와 로컬 MP4·MP3 | 시스템 파일 선택기의 읽기 권한을 보존하고, FFprobe로 분석해 기존 대기열에 등록한다. MP4는 영상과 선택적 음원, MP3는 첫 음원을 처리한다. |
| 로컬 MP4 원본 해상도·1080p·720p·480p·360p | 같은 해상도 선택을 지원한다. Windows 로컬 경로는 H.264/AAC로 재인코딩한다. Android는 원본 복사를 추가하고, 재인코딩 모드에 FPS와 영상 비트레이트를 제공한다. |
| MP3 128·192·256·320kbps | 같은 비트레이트를 제공한다. 원본 MP3와 설정이 일치하면 해당 스트림을 복사할 수 있다. |
| YouTube MP4 원본 유지와 HDR→SDR 호환성 | 로컬 변환은 복사, HDR 유지 재인코딩, 호환성의 세 경로를 제공한다. 기존 YouTube 다운로드 동작은 회귀 테스트 대상이다. |
| NVENC·Quick Sync·AMF 및 소프트웨어 대체 | Android MediaCodec에서 실제 하드웨어 인코더를 확인한 경우에만 하드웨어로 기록한다. 해상도·코덱·HDR 조건에 맞지 않거나 출력 검증에 실패하면 FFmpeg로 같은 모드를 시도한다. |

## 색상·저장 규칙

- HDR10·HLG 복사는 색심도, 전달 특성, 원색과 색상 행렬, 범위 및 원본에 있는 HDR10 정적 메타데이터가 유지돼야 게시한다. 변경된 HDR 영상은 HEVC Main10을 사용한다. HDR 유지 검증에 실패하면 작업이 오류로 남는다.
- HDR10+와 Dolby Vision의 동적 메타데이터 보존은 이 단계에서 지원하지 않는다. BT.2020 PQ/HLG 기본 영상이 확인된 경우에 한해, 사용자가 SDR 변환과 동적 정보 제거에 각각 동의하면 BT.709 SDR로 변환할 수 있다.
- 영상 회전·표시 비율과 음성 시작·종료 상대 시각을 검증한다. 원본 복사에서는 원래 타임스탬프 간격을 보존한다. 일부 MediaCodec 경로에서 보장하기 어려운 회전·비정방형 픽셀·FPS 변경은 FFmpeg로 처리한다.
- 작업 시작 시 원본을 읽기 전용으로 열고 작업별 사본과 예상 출력, 최종 게시용 복사본의 공간을 확인한다. 재부팅이나 강제 종료 뒤 완료된 사본과 검증된 출력은 재사용한다. 진행 중이던 변환은 수동 재개 후 처음부터 인코딩한다.
- 저전력·배터리 부족·발열 상태에서는 소프트웨어 인코딩의 동시 스레드를 줄인다. 과열이 임계 상태에 이르면 작업을 중단해 대기열에 남긴다.

## 검증 환경과 2단계 회귀

- Pixel 6a, Android 17(API 37), ARM64, 4KB 페이지에서 검증했다.
- ARM64 검증 APK `1.0.0-alpha03`은 `android/artifacts/stage3/media-downloader-stage3-arm64.apk`에 보존했다. 크기는 140,751,086바이트, SHA-256은 `4202b7682223b7523a87044538a2671911c2c91a6a05709f14a8c5df3260fae0`다. APK v2 서명, 16KB ZIP 정렬과 번들 내부 ARM64 ELF 259개의 16KB 정렬이 통과했다.
- JVM 자동 테스트 10개를 통과했다. 링크 파싱, 기존 다운로드 저장 및 스트리밍 해시, 변환 설정, HDR 게시 조건을 검사했다.
- Pixel 6a 계측 테스트 11개를 통과했다. 로컬 변환 6개, Room 마이그레이션 1개, 기존 대기열 4개를 실행했다. MP4·MP3 출력 및 회전이 있는 VFR 복사본, HDR 재인코딩과 톤 매핑 결과를 FFprobe로 검사하고 FFmpeg로 전체 디코딩했다. 원본 복사는 영상 비트스트림 해시와 프레임 간격도 일치했다.
- SDR 하드웨어 인코더 `c2.exynos.h264.encoder`를 확인했다. Pixel 6a의 HDR10·HLG 검증 파일은 소프트웨어 `libx265 Main10`으로 자동 전환된 뒤 출력 검증을 통과했다. MediaCodec 실패와 HDR 대신 SDR이 반환되는 테스트 입력도 Main10 재시도로 복구됐다.
- FFmpeg `zscale`과 `tonemap`을 실제 사용한 BT.709 결과에서 8비트 회색 Y 값이 HDR10의 경우 41→174→235, HLG의 경우 53→125→211이었다. 회색 U·V는 128이었으며 따뜻한 색과 차가운 색 표본의 색차 방향도 유지됐다.
- 실기기에서 2단계 APK를 3단계로 업그레이드한 뒤 기존 다운로드 작업과 저장 기록 6건씩을 확인했다. 별도의 계측 테스트는 Room 1 스키마에 만든 작업과 게시 영수증이 2 스키마에서도 유지되고 다운로드와 변환이 같은 대기열에 등록되는지 검사한다.
- 시스템 파일 선택기로 등록한 변환 작업을 실행 중 강제 종료했다. 앱을 다시 열자 같은 작업이 중단 상태로 유지됐다. 직접 재개한 뒤 480p 변환 결과 2,567,807바이트가 저장됐다. 원본 복사 작업은 같은 입력에서 35,140,868바이트를 저장했다.
- Android의 `mediaProcessing` 시간 제한 값을 테스트 중 1.5초로 줄이고 홈 화면으로 전환했다. 변환 작업이 시간 제한 메시지와 함께 중단됐고 대기열이 일시정지됐다. 제한 값을 원복한 뒤 같은 작업을 직접 재개해 결과 9,323,514바이트를 저장했다. [Android 시간 제한 검증 방법](https://developer.android.com/develop/background-work/services/fgs/timeout)
- YouTube 공유 인텐트로 Blender의 공개 테스트 영상을 등록해 조회했다. Android의 `dataSync` 제한을 별도로 1.5초로 줄여 다운로드 작업이 중단되며 대기열이 일시정지되는 것을 확인했다. 제한 값을 원복하고 동일한 작업을 직접 재개해 MP4 77,110,851바이트를 저장했다. 같은 영상의 MP3 5,849,612바이트를 새로 저장했고, YouTube Music의 영상 정보도 조회했다. [Blender의 Glass Half](https://www.youtube.com/watch?v=lqiN98z6Dak)
- 새로 저장한 두 파일을 FFprobe로 확인하고 Pixel 6a에서 FFmpeg로 처음부터 끝까지 디코딩했다. MP4는 AV1·AAC, MP3는 MP3 스트림이었다.

`android` 디렉터리에서 [개발 환경 설정과 검증 APK 빌드](../README.md)를 마친 후 테스트 APK를 함께 빌드하면 주요 계측 테스트를 재현할 수 있다.

    $tools = (Resolve-Path .toolchain).Path
    $env:JAVA_HOME = Join-Path $tools 'jdk'
    $env:ANDROID_HOME = Join-Path $tools 'sdk'
    $env:ANDROID_USER_HOME = Join-Path $tools 'android-user'
    $env:GRADLE_USER_HOME = Join-Path $tools 'gradle-user'
    .\gradlew.bat :app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest
    .\.toolchain\sdk\platform-tools\adb.exe install -r app\build\outputs\apk\debug\app-debug.apk
    .\.toolchain\sdk\platform-tools\adb.exe install -r app\build\outputs\apk\androidTest\debug\app-debug-androidTest.apk
    $package = 'io.github.jstetgse.mediadownloader'
    $classes = "$package.LocalConversionIntegrationTest,$package.ConversionMigrationTest,$package.QueueIntegrationTest"
    .\.toolchain\sdk\platform-tools\adb.exe shell am instrument -w -e class $classes "$package.verification.test/androidx.test.runner.AndroidJUnitRunner"

## 남아 있는 검증

- 16KB ARM64 실환경에서 조회·다운로드·변환 실행, 실제 저장 공간 고갈, 서버의 바이트 범위 응답에 따른 부분 다운로드 이어받기 검증을 계속 추적한다. 2단계에서 확인한 네트워크 복구는 같은 작업 ID의 재개와 완료를 뜻한다. 실제 내려받기 오프셋은 확인하지 않았다.
- HDR 재인코딩 하드웨어 성공 여부는 Pixel 6a의 검증 파일 결과와 별도로, 다른 기기에서 지원을 확인한다.
- 테스트 APK는 디버그 서명으로 설치한다. 라이선스 대응 소스 및 고지 확인은 [내장 엔진과 배포 확인](native-components.md)에 기록한다.
