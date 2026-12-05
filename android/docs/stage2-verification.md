# 2단계 영구 대기열 검증

## 기준과 산출물

- 1단계는 Git 커밋 `bef723c`에 보존했다. 로컬 보존 APK는 `android/artifacts/stage1/media-downloader-stage1-arm64.apk`이며 보존 전후 SHA-256이 일치한다.
- 2단계 APK는 `android/artifacts/stage2/media-downloader-stage2-arm64.apk`에 별도로 보존했다. 기존 빌드와 보존본의 SHA-256이 일치한다.
- 2단계 검증 APK는 `app/build/outputs/apk/debug/app-debug.apk`다. 패키지 ID는 `io.github.jstetgse.mediadownloader.verification`, 버전은 `1.0.0-alpha02`다. Windows v1.2.1 소스와 배포 설정은 기준 커밋과 일치한다.
- APK 서명과 ZIP 정렬을 검증했고, 번들 안의 ARM64 ELF 259개가 16KB 정렬 검사를 통과했다. APK 크기는 89,417,078바이트이며 SHA-256은 `773dc2a8d3305feb55b84e07af0107e060500a84e05bc741fb0613a5e228d0ad`다.

## 자동 테스트

- JVM 테스트 5개 통과. YouTube 링크 검증, 임시 파일 이어받기 조건 및 65MiB 입력의 스트리밍 SHA-256을 검사했다.
- Pixel 6a 계측 테스트 4개 통과. 동시 명령에서 중복 등록·실행 방지와 등록 순서 유지, 현재 작업 실패 후 예약 정지, 공개 파일을 Room으로 복구한 뒤 삭제된 파일의 재등록, Room 기록 전 중단된 보류 파일 정리와 같은 작업 ID의 수동 재개를 검사했다.
- 같은 기기에서 알림 계측 테스트 1개 통과. 게시된 진행 알림의 진행률 영역을 확인하고 취소 동작을 연달아 두 번 실행해 해당 작업만 취소되는 것을 확인했다.
- 실행 명령

      .\gradlew.bat :app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest
      .\.toolchain\sdk\platform-tools\adb.exe install -r app\build\outputs\apk\debug\app-debug.apk
      .\.toolchain\sdk\platform-tools\adb.exe install -r app\build\outputs\apk\androidTest\debug\app-debug-androidTest.apk
      .\.toolchain\sdk\platform-tools\adb.exe shell am instrument -w -e class io.github.jstetgse.mediadownloader.QueueIntegrationTest io.github.jstetgse.mediadownloader.verification.test/androidx.test.runner.AndroidJUnitRunner

## 실기기 회귀

- Pixel 6a의 ARM64 4KB 환경에서 YouTube의 Blender Sintel 예고편을 조회하고 MP4 12,051,565바이트와 MP3 1,483,244바이트를 저장했다. FFprobe에서 H.264·AAC와 MP3 스트림을 확인했고, 두 파일 모두 기기 내 FFmpeg로 끝까지 디코딩했다.
- YouTube Music의 Kevin MacLeod 음악 제목과 아티스트를 확인했다.
- 두 링크를 순서대로 등록하고 첫 작업의 저장이 끝난 뒤 두 번째 작업이 대기 상태에 머무는 것을 확인했다. 두 번째 작업을 시작한 직후 ADB로 앱을 강제 종료하자, 다시 실행한 앱에서 같은 작업이 중단 상태로 복원됐다. 직접 재개하고 화면을 끈 상태에서 두 번째 파일의 저장까지 확인했다.
- Pixel 6a를 ADB로 실제 재부팅한 뒤 기존 작업 ID와 대기 상태가 유지됐으며, 직접 재개하기 전에는 실행되지 않았다.
- 앱의 현재 작업 취소 버튼을 눌러 해당 작업만 취소되는 것을 확인했다. Android의 데이터 동기화 서비스 제한 시간을 테스트 동안 단축해 실제 시간 초과 콜백을 재현했다. 작업은 중단 상태로 남았고 대기열은 수동 재개를 기다렸다. 테스트용 시스템 값은 원복했다.
- 네트워크를 일시적으로 차단한 상태에서 작업이 중단 상태로 보존되는 것을 확인했다. 기존 네트워크 설정을 복원한 뒤 같은 작업 ID를 직접 재개해 MP3 저장을 완료했다.
- 전체 취소 확인 창에서 새로 등록한 작업 두 개를 취소했고, 기존 완료 항목이 보존되는 것을 확인했다.
- 16KB ARM64 런타임에서 조회, 다운로드, 변환을 검증해야 한다. 1단계 x86 에뮬레이터에서는 ARM64 변환 실행기가 라이브러리 아키텍처 오류로 종료됐다. [1단계 16KB 기록](verification.md)
- 실제 저장 공간 고갈과 서버가 중단된 다운로드의 부분 파일을 이어받도록 허용하는지에 대한 검증은 남아 있다. 부분 파일 유지 규칙과 중단된 작업의 같은 ID 재개는 자동 테스트에서 확인했다.
