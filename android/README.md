# Media Downloader for Android

Windows v1.2.1 커밋 `15634a7`을 기준으로 만든 Android 10 이상 ARM64 검증 앱입니다. YouTube·YouTube Music 조회, MP4·MP3 저장·로컬 변환, 공유 링크 입력과 Room 기반 영구 대기열을 제공합니다.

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

여러 링크 탭에서는 한 줄에 하나씩 입력해 대기열에 추가할 수 있습니다. 일시정지를 예약하면 현재 파일의 변환과 저장까지 마친 뒤 정지합니다. 앱 종료나 재부팅으로 작업이 중단되면 앱을 열고 **대기열 재개**를 누릅니다. 다운로드 도구가 이어받을 수 있는 작업별 임시 파일은 재사용합니다.

파일 변환 탭에서는 Android 파일 선택기로 원본을 고릅니다. MP4의 원본 복사, HDR10·HLG 유지, SDR 호환 모드와 MP3를 선택할 수 있습니다. HDR→SDR 변환 및 동적 HDR 메타데이터 제거에는 각각 명시적인 동의가 필요합니다.

- [Windows 기능 대응표](docs/windows-parity.md)
- [내장 도구와 배포 조건](docs/native-components.md)
- [첫 APK 빌드 및 기기 검증 결과](docs/verification.md)
- [2단계 대기열 빌드와 검증 결과](docs/stage2-verification.md)
- [3단계 로컬 변환 대응표와 지원 범위](docs/stage3-conversion.md)
- [4단계 음악 태그와 앨범 커버](docs/stage4-music.md)
- [5단계 MD2 화면과 업데이트](docs/stage5-ui-updates.md)
