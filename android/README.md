# Media Downloader for Android

Windows v1.2.1 커밋 `15634a7`을 기준으로 만든 Android 10 이상 ARM64 검증 앱입니다. 스마트폰에서 YouTube 정보 조회, MP4 저장, MP3 변환 및 공유 링크 입력을 검증합니다.

## Windows 빌드

64비트 Windows, PowerShell 7, Python 3, 인터넷 연결이 필요합니다. 이 디렉터리에서 실행합니다.

    pwsh -NoProfile -File scripts/setup-windows.ps1
    pwsh -NoProfile -File scripts/build-verification.ps1

설치 도구와 빌드 캐시는 `.toolchain/`에 저장됩니다. 빌드 스크립트는 단위 테스트, APK 서명, ZIP 정렬 및 번들 내부 ELF 정렬을 검사합니다. 결과 APK는 `app/build/outputs/apk/debug/app-debug.apk`입니다.

## 실기기 검증

폰에서 개발자 옵션과 USB 디버깅을 켜고, 데이터 케이블로 PC에 연결한 다음 디버깅 승인 창을 확인합니다.

    .\.toolchain\sdk\platform-tools\adb.exe devices -l
    .\.toolchain\sdk\platform-tools\adb.exe install -r app\build\outputs\apk\debug\app-debug.apk

다운로드가 허용된 링크를 붙여넣거나 YouTube 공유 메뉴에서 앱을 선택합니다. 정보 조회 뒤 MP4와 MP3를 각각 저장하고 `Download/Media Downloader`에서 확인합니다. 16KB 런타임 확인은 `adb shell getconf PAGE_SIZE`가 `16384`인 환경에서 다운로드와 변환을 다시 실행합니다.

- [Windows 기능 대응표](docs/windows-parity.md)
- [내장 도구와 배포 조건](docs/native-components.md)
- [첫 APK 빌드 및 기기 검증 결과](docs/verification.md)
