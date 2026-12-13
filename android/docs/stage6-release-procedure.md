# Android 정식판 빌드·서명·설치·복구 절차

`1.0.0-beta01`은 안정성 검증용이다. `artifacts/stage6/media-downloader-1.0.0-beta01-stage6qa.apk`는 테스트 키로 서명한 별도 패키지다. `.stage6qa`, `.verification`, 정식 패키지 `io.github.jstetgse.mediadownloader`는 각각의 앱 데이터를 사용한다.

## 빌드와 검증

1. `scripts/setup-windows.ps1`과 `scripts/build-native.ps1`로 SDK·NDK 및 네이티브 빌드를 준비한다. 대응 소스, 패치, 빌드 플래그와 고지를 확정한다.
2. `gradlew.bat :app:testDebugUnitTest :app:lintRelease :app:assembleRelease`를 실행한다. APK의 패키지명, 버전 코드, 최소 SDK, ARM64 ABI, 권한과 계측·디버그 기능 혼입 여부를 확인한다.
3. `python scripts/inspect_native.py <apk>`와 `zipalign -c -P 16 4 <apk>`를 실행해 APK 크기와 SHA-256을 기록한다. 네이티브 16KB ARM64 엔진 실행 결과는 별도로 첨부한다.

## 승인 이후 서명과 배포 파일 준비

1. APK 키스토어와 Ed25519 매니페스트 키를 각각 관리한다. 승인된 Ed25519 공개키는 Gradle 속성 `androidUpdatePublicKey`로 설정한다. 키스토어·개인키·비밀번호는 저장소와 로그 밖에서 관리한다.
2. 정식 버전명과 이전 공개판보다 높은 `versionCode`로 빌드한다. 승인된 키스토어로 APK를 서명하고 `apksigner verify --verbose --print-certs <apk>`로 인증서 SHA-256을 확인한다.
3. `node scripts/prepare-release.mjs <서명된-apk> <출력-폴더> <정식-버전> <버전-코드> <Ed25519-개인키-경로>`로 APK, 서명 매니페스트와 GitHub 요청 파일을 만든다. `android-v<버전>` 태그와 `make_latest=false`를 확인하며 대응 소스·고지 첨부물을 함께 준비한다.
4. 격리 기기에서 설치 승인 화면과 업데이트 이후 대기열·기록·설정을 확인한다. GitHub 공개 게시는 별도 승인 이후 진행한다.

## 설치와 복구

- 동일 앱의 업데이트에는 같은 패키지명·서명 인증서와 증가한 버전 코드가 필요하다. 검증판과 정식판은 공존하며 데이터는 각 패키지에 보존한다.
- 업데이트에 실패하면 기존 버전을 유지하고 APK 해시·패키지·인증서·버전을 확인한다. 수정 APK는 같은 서명과 더 높은 버전 코드로 준비한다.
- 엔진만 실패하면 설정에서 이전 정상 엔진 복구를 실행한다. 저장 폴더 권한은 원래 폴더를 다시 선택해 복구하고, 연결과 저장 공간을 확인한 뒤 기존 대기열 작업을 직접 재개한다.
