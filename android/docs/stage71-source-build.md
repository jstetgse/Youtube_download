# Android 7.1단계 소스 자료 및 빌드 절차

이 문서는 `1.0.0-beta01` 검증에 사용한 소스와 도구를 설명한다. `stage71-source-evidence.zip`은 확인된 소스와 출처 조사 자료의 내부 검토본이다. 공개 배포에 쓸 완성된 대응 소스는 FFmpeg 및 런타임의 미해결 항목을 닫은 뒤 준비한다.

## QuickJS ARM64 검증 빌드

1. `sources/quickjs-2025-04-26.tar.xz`와 Android NDK `28.2.13676358`을 사용한다. 작업 폴더에서 `SHA256SUMS`의 QuickJS 소스 해시를 대조한다. Windows PowerShell 7, `tar.exe`, Android SDK의 `adb.exe` 및 USB 디버깅을 허용한 ARM64 Android 기기가 필요하다.
2. 필요에 따라 QuickJS 소스를 수정한다. 수정한 아카이브를 쓸 때는 빌드 스크립트의 입력 해시를 변경하고 수정 사항을 패치로 보존한다. 깨끗한 출력 디렉터리에서 다음을 실행한다.

   ```powershell
   ./scripts/rebuild-quickjs-arm64.ps1 `
     -Archive ./sources/quickjs-2025-04-26.tar.xz `
     -Ndk <NDK-directory> -Adb <adb.exe> -Serial <ADB-serial> `
     -Output ./qjs-arm64-build
   ```

3. 스크립트가 API 29를 대상으로 `qjsc`를 빌드하고 격리된 Android 임시 폴더에서 `repl.c`를 생성한 뒤 `libqjs.so`를 빌드한다. 기기 임시 파일은 종료 시 정리한다. 결과 파일의 해시와 ELF `LOAD` 정렬을 기록한다.
4. 검증 APK의 ARM64 `libqjs.so`만 실험 바이너리로 교체한다. 로컬 테스트 키로 APK를 서명하기 전에 `zipalign -f -P 16 4`를 실행한다. 패키지와 인증서는 기존 사용자 앱과 분리한다. 새 APK의 내용 해시 비교로 `libqjs.so` 외 런타임 변경이 없는지 확인하고 APK·ELF 정렬과 회귀를 검사한다.

## FFmpeg와 나머지 런타임

- `candidate-inputs/`의 Termux 스냅숏은 `8ddd9a7fc8e06330545487d81bb7591cb40f1aa6`이다. 이 스냅숏의 FFmpeg `7.1.1-6` 레시피와 동봉한 패치는 생산 원본 확인을 위한 후보 자료다. 공개 대응 소스는 APK의 실제 라이브러리에 연결되는 리비전, 설정, 패치와 조립 명령을 모두 포함해야 한다. [Termux 빌드 안내](https://github.com/termux/termux-packages/wiki/Building-packages) · [공급 AAR 빌드 개요](https://github.com/yausername/youtubedl-android/blob/0.18.1/BUILD_FFMPEG.md)
- 기존 FFmpeg의 소스 연결을 완료할 수 없으면 Linux의 격리 빌더에서 고정한 Termux 레시피와 의존성을 사용해 새 ARM64 패키지를 생성한다. 레시피가 내려받는 바이너리 의존성의 리비전·해시와 대응 소스를 함께 고정한다. APK에 실제 적용한 x265·WebP 패치와 NDK 런타임을 기록하고, 앱에서 사용하는 실행 파일 이름 및 공유 라이브러리의 SONAME·심벌을 검사한 뒤 재포장한다. 기준판 FFmpeg의 코덱·필터·프로토콜·MediaCodec 목록 및 HDR 결과와 비교한다.
- 앱 측 x265·WebP·런처의 당시 빌드 명령은 `scripts/build-native.ps1`과 `scripts/repack-ffmpeg.py`에 있다. 이 스크립트는 나머지 FFmpeg 파일을 공급 AAR에서 가져온다. FFmpeg 전체 자체 빌드의 증거로는 판정할 수 없다. Python 확장, EJS 번들 및 CA 생성 입력의 배포 범위 역시 실제 파일과 연결해 확정한다.
- APK와 함께 제공할 자료에는 실제 빌드에 사용한 소스, 패치, 빌드·설치·패키징 스크립트, 라이선스 원문 및 제3자 고지를 넣는다. 수정된 소스를 자체 테스트 키로 설치하는 절차를 제공한다. 공개용 키와 로컬 기기 로그는 자료에서 제외한다. [GPLv3 제1조·제6조](https://opensource.org/license/gpl-3-0)
