# Media Downloader 2.0.0 최종 검증 판정

**[v2.0.0 정식 공개 완료](https://github.com/jstetgse/Media-Downloader-Releases/releases/tag/v2.0.0).** 업로드된 9개 자산의 크기와 GitHub SHA-256 대조 통과. 공개 후 비인증 latest API가 정식 v2.0.0을 반환했다. 두 매니페스트와 서명, 체크섬 목록은 HTTP 200으로 받아 원본과 일치했고 Ed25519 서명 두 개 모두 유효했다. EXE 3개와 ZIP 1개는 부분 요청으로 HTTP 206과 파일 시작 바이트를 확인했다.

**실제 사용자 설치 전환 통과.** 게시 전 검증한 로컬 전환용 설치기를 설치된 1.2.1의 실제 PID와 동일한 인계 규약으로 실행했다. GitHub 메뉴 다운로드 단계는 생략했다. 아래 과거 기록의 보류 판정을 대체한다.

- 두 프로필의 119개 파일과 참조 경로 5개 중 존재하던 미디어 3개를 해시 검증해 별도 보관했다.
- Electron 종료 후 WinUI 설치, 앱 자동 실행 및 기존 Burn 자동 제거가 성공했다. 두 설치 프로세스 모두 종료 코드 0. 이전 등록과 EXE, app.asar 및 설치기 관리 바로가기가 사라졌다. 별도 개발용 바로가기는 유지했다.
- 새 창 응답 정상, 바탕 화면과 시작 메뉴 대상 정상. 설치된 528개 파일과 최종 포터블 ZIP 내용이 전부 일치했다.
- 기록 4건과 기존 WinUI 1건이 합쳐져 총 5건, 누락 0건. 대기 중인 작업은 처음부터 없었다. 완료 10건의 원본 대기열 및 백업, 설정 JSON은 기존 프로필과 WinUI 이전 스냅샷 양쪽 모두 백업 해시와 일치했다. 미디어 3개도 일치했다.

## 최종 배포본 대조

| 대상 | 확인 결과 |
| --- | --- |
| 배포 파일 | SHA256SUMS.txt의 8개 항목 전부 일치. 두 매니페스트의 버전 2.0.0, 대상 4개의 파일명·바이트 수·SHA-256 일치 |
| 서명 | 실제 1.2.1 app.asar와 WinUI DLL의 내장 공개 키 일치. 이 키로 두 JSON 원문에 대한 각 64바이트 Ed25519 분리 서명 검증 통과 |
| 설치기 | 일반 및 전환용 Burn에서 추출한 MSI의 SHA-256이 모두 `84ec23ad91ef76665b5c723c0763abd53e36e51f2f0548faf983dea2d56cdddc`. 전환용 SetupUi.dll에만 ElectronUpgrade 포함 |
| 제거 범위 | 두 세대 MSI의 제품 코드, 업그레이드 코드와 바로가기 이름이 다름. 파일 테이블에 사용자 기록이나 미디어 없음. 실제 구버전 제거 결과는 미확인 |
| 포터블 | 전환 EXE 내부 ZIP과 배포 ZIP이 바이트 단위로 일치. 기존 앱 메뉴에서 저장 후 실행하는 전체 경로는 미검증 |
| 키 관리 | 추적 파일과 Git 이력의 키 관련 파일명, 배포 파일의 평문 키 표식, 설치 패키지 및 ZIP 528개 항목의 파일명 검사에서 개인 서명 키 미발견. 이력의 certifi/cacert.pem은 CA 인증서 묶음 |

Electron 1.2.1 클라이언트는 schema 1의 update.json 원문과 update.json.sig를 Ed25519로 검증하고 파일 크기와 SHA-256을 대조한다. 실행 인계 전에 해시를 다시 검사한다. 전환 설치기는 매니페스트 서명을 다시 검증하지 않는다. 기존 EXE·app.asar 및 제거 엔진의 경로와 해시, 새 설치 파일의 고정 해시를 검사한다. 이후 업데이트에서 schema 2의 winui-update.json과 winui-update.json.sig를 검증하는 주체는 WinUI 앱의 ReleaseClient다. 두 서명 모두 Windows Authenticode와 별개다.

## 복구 및 환경 제한

- 격리한 전환 코드 시험에서 설치 결과 1602(취소), 1603(실패)를 한 번씩 주입했다. 두 경우 모두 배포본에서 추출한 1.2.1의 창을 확인했다. 종료 후 다크 테마, 기록 1건, 대기 작업 1건과 테스트 MP4의 해시가 유지됐다. 설치 감지와 프로필 경로를 격리했으며 실제 MSI 중단이나 롤백은 시험하지 않았다.
- 후속 확인 시 현재 사용자 Windows 등록은 1.2.1이었다. 기존 1.2.0 기록은 앞선 시험 시점의 상태다. 실제 1.2.1 등록 버전, 번들 GUID 및 제거 캐시 경로가 전환 조건과 일치했다. Media Downloader.exe, resources/app.asar, 캐시된 제거 엔진의 SHA-256이 ElectronUpgrade의 고정값과 각각 일치했다.
- 실제 MSI 중단 및 롤백 통과(1회). 전환용 Burn에서 추출한 최종 WinUI.msi를 바로가기 생성 없이 별도 시험 폴더에 설치했다. 파일 4개가 나타난 시점에 Windows Installer 콜백에서 IDCANCEL을 반환했다. 결과는 1602였다. 설치 대상에 미리 둔 MP4만 남고 그 해시는 유지됐다. MSI 제품 상태는 -1(미등록), WinUIInstaller 키 없음, Electron 1.2.1 등록과 EXE 해시 유지. 로그는 artifacts/bridge/verify-final/msi-602447ade2004149b03f5abbf68b34e3.log다. 이 결과는 파일 복사 중 정상 취소에 한정하며 강제 전원 차단이나 Burn 전체의 복구까지 입증하지 않는다.
- 사용자가 직접 수행한 rc01 Defender 검사는 이상 없음으로 보고됐다. 정식 2.0.0 결과로 간주하지 않으며 후속 검증에서 제외했다.

---

# 게시 전 시험 기록 (이전 시점)

기존 2.0.0 배포 결과에 전환용 파일을 추가했다. 아래의 이전 보고서에 있던 수동 전환 제한은 기존 파일만 배포할 때의 결과다. 실제 GitHub 릴리스는 게시하지 않았다.

## 배포 구성

artifacts/stable/SHA256SUMS.txt에 명시된 8개 파일과 이 체크섬 목록만 사용한다. 같은 태그 v2.0.0에 함께 필요하다. 하위 폴더와 wixpdb는 배포하지 않는다.

- Electron용 update.json과 update.json.sig는 schema 1이다. 기존 이름 Media-Downloader-WPF-Setup.exe는 WinUI 3 전환용 Burn 부트스트래퍼다. Media-Downloader-Portable.exe는 기존 앱에서 저장한 다음 사용자가 실행하는 자체 포함 압축 해제 프로그램이다.
- WinUI용 winui-update.json과 winui-update.json.sig는 schema 2다. 기존 2.0.0 설치기와 ZIP의 해시는 그대로다. 두 규격 모두 기존 Ed25519 키로 서명했다.
- 일반 WinUI 설치 및 포터블 경로에서는 Electron을 제거하지 않는다. 직접 전환은 기존 WinUI 등록이 없는 현재 사용자용 WPF 1.2.1에서 앱이 요청한 자동 설치 인계에 한정된다. 공용 설치 및 다른 1.x 버전은 기존 앱을 유지한다.
- Electron 1.2.1의 앱 EXE, app.asar, 제거 엔진은 v1.2.1 배포본에서 확인한 SHA-256 및 제품 코드에 고정했다. 설치기가 이전 폴더를 직접 지우지 않는다. 새 앱을 실행하고 창을 확인한 후 기존 번들의 검증된 제거기를 사용한다. 열려 있는 구버전이나 미지원 대기 작업이 있으면 이전 앱을 보존한다. 데이터 가져오기 실패 시 두 앱이 함께 남을 수 있다.
- 전환 빌드용 installer/transition/build.ps1은 검증한 MSI와 ZIP 전용이다. 재빌드로 해시가 바뀌면 실제 설치 검증 후 새 해시를 고정한다. sign-winui.ps1은 두 매니페스트를 함께 서명한다.

## 테스트 결과와 한계

1. GitHub에서 확인한 v1.2.1과 SHA-256이 일치하는 설치기에서 WiX로 MSI를 추출하고 msiexec /a로 관리 이미지를 만들었다. 이 이미지의 EXE와 app.asar는 원본 배포 빌드와 일치했다. 수정하지 않은 1.2.1 앱을 별도 프로필로 실행했다.
2. tests/electron-release.mjs에서 원래 1.2.1 releases.ts를 사용하고 네트워크 응답만 로컬 배포 파일로 제공했다. 설치형과 포터블의 서명, 파일명, 크기와 SHA-256 검증을 통과했다. 초기 테스트에서 잘못된 파일의 정리 시점을 잘못 가정했다. Updater.apply의 실제 정리 경로를 사용하는 테스트로 바꾸고 서명 오류, 변조, 취소 및 임시 폴더 정리를 검증했다. WinUI 클라이언트용 서명·변조·취소 검사도 통과했다.
3. tests/TransitionChecks.cs에서 실제 1.2.1이 읽고 저장한 테스트 프로필을 대상으로 설정, 기록, 대기 작업, 중복 방지, 원본 해시를 확인했다. 손상된 대기열의 백업 복구와 두 사본 모두 손상된 경우 대상 보존도 확인했다.
4. 배포용 전환 설치기 자체의 일반 설치·실행·제거와 포터블의 별도 폴더 압축 해제·실행을 확인했다. 포터블에서는 실제 사용자 데이터 가져오기를 거절했다.
5. 추가 격리 테스트에서는 구버전 설치 감지와 프로필 경로를 시험용으로 바꾸고 실제 제거 호출 직전에 멈추는 별도 빌드를 사용했다. 1.2.1 프로세스 종료, 기존 인자와 동일한 수동 인계, 최종 MSI 설치, 기록 및 대기 작업 각 1건과 설정 이전, 두 바로가기 갱신, 새 앱 실행 및 제거 직전 도달을 확인했다. WinUI의 기본 테스트 프로필과 이전 결과 JSON은 분리해서 검증했다. 테스트 설치 제거 후 사용자 PC의 1.2.0 등록은 보존됐다.
6. 이전 시험 당시 별도 VM이 없고 사용자 계정에는 1.2.0이 설치돼 있었다. 관리 이미지는 Windows 등록 설치와 다르다. 실제 등록된 1.2.1의 버튼부터 구버전 자동 제거까지, Burn 전체 중단 후 복구, 인터넷 배포, SmartScreen 및 후속 버전 온라인 업데이트는 미검증이다. 별도 Windows 환경의 최종 검증 전 공개 배포는 보류한다.

---

# Media Downloader 2.0.0 출시 준비 결과

Windows x64 · 앱 2.0.0 · PE 파일 버전 2.0.0.30003 · Burn/MSI 2.0.30003. GitHub에는 게시하지 않았다. 배포 파일은 artifacts/stable 안의 아래 두 파일과 winui-update.json, winui-update.json.sig, SHA256SUMS.txt다. wixpdb와 하위 폴더는 제외한다.

| 파일 | 바이트 | SHA-256 |
|---|---:|---|
| Media-Downloader-Setup-2.0.0-x64.exe | 275969058 | 2fe1cfec60fcf18b9d005529a578e366a95eadd21e70e53c031d86d92d6335c4 |
| Media-Downloader-WinUI-2.0.0-x64.zip | 240349289 | 01a6ac5e5904949396522e84a38474a95ba8a4c57fd9508083f9f048eea52b43 |

## 로컬 검증

- 앱과 설치기 버전 및 창 제목 정리. 기존 프로필 경로는 설정 보존을 위해 유지했다. 포터블과 업데이트 후 앱 모두 실제 창에서 Media Downloader 및 2.0.0을 확인했다. 전경 창 조건을 충족하지 못해 최종 화면 캡처 및 디자인 육안 검토는 미완료다.
- 첫 설치기에서 낮은 PE 버전 때문에 Windows Installer가 앱 EXE와 DLL 설치를 건너뛰었다. 파일 버전을 높이고 재빌드했으며 재발 방지를 위해 두 파일의 버전 검사도 빌드 스크립트에 추가했다.
- 최종 ZIP 압축 해제 및 실행, rc01(2.0.30002)에서 서명 검증된 설치기로 로컬 업데이트 인계, 재실행, 경로와 바로가기 유지, 제거 및 테스트 설정 JSON 해시 보존을 확인했다. ZIP과 업데이트 설치본에서 각각 528개 파일의 SHA-256을 빌드 원본과 비교했다. 테스트 설치는 제거했다.
- Ed25519 매니페스트 검증, 설치형과 포터블 SHA-256, 잘못된 서명·파일 거부, 취소, 비공개 초안 제외를 로컬 응답으로 검증했다. 서명 키는 기존 DPAPI 저장본을 사용했고 배포 파일에 포함하지 않았다. 별도 백업·복원은 미검증이다.
- 내부 파일 버전 수정 전 동일 앱 로직으로 URL, 대기열 복구, 작업 취소, MP3 128/192, CPU 및 Intel QSV 변환, MP4 3종 스트림 해시 보존(4K60 HDR 포함), Electron 형식 샘플 가져오기·중복 제거·원본 보존·실패 복구를 확인했다. NVIDIA 및 AMD는 런타임을 사용할 수 없었다.
- 로컬 로그는 artifacts/stable-tests의 checks.log, convert.log, final-upgrade.log, final-remove.log를 참조한다. regression.log의 초기 변환 실패는 입력 파일 준비 후 convert.log에서 재검증했다.

## 배포 전 유의 사항

GitHub에서 v1.2.1 공개 매니페스트와 서명을 받아 동일 공개 키로 확인했다. Electron은 schema 1과 WPF EXE 및 포터블 EXE를 요구한다. WinUI는 schema 2와 별도 이름의 EXE 및 ZIP을 쓴다. Electron 자동 업데이트는 전환 경로로 사용할 수 없으며 v2.0.0이 최신이 되면 구버전의 업데이트 확인이 실패할 수 있다. 수동 병행 설치와 선택적 가져오기를 안내한다. 실제 1.2.1 계정 데이터 이관은 미검증이다.

사용자 보고로 rc01의 Defender 검사에서 문제가 없었다. 최종 2.0.0의 Defender 검사, 인터넷 다운로드 후 SmartScreen, 다른 PC 신규 설치, GitHub의 실제 2.0.0 온라인 업데이트, 설치 중 강제 중단은 미검증이다. EXE는 Authenticode 미서명이다.

---

# Media Downloader 2.0.0-rc01

기준 f77b59d · experimental/winui3 · winui/ 범위. Electron 1.2.1, WPF 설치 프로젝트, Android 및 기존 WinUI 배포본을 보존했다. GitHub 릴리스 게시·푸시 및 정식 출시 결정은 하지 않았다.

## 현재 사용자 전용 수정본 (기준 22689c6)

- 앱은 2.0.0-rc01 그대로이며 설치기 내부 버전만 2.0.30002로 높였다. 이전 rc01에서 직접 설치할 수 있다. 같은 공개 버전 간 온라인 업데이트는 제안되지 않는다.
- artifacts/per-user/Media-Downloader-Setup-2.0.0-rc01-x64.exe · 275,988,580바이트 · SHA-256 89212df614638b49936bb0096505074652ac494df9bae26891a8aa322279d4ac
- 같은 폴더에 변경 없는 포터블 ZIP과 새 winui-update.json 및 Ed25519 서명이 있다. checks.log의 로컬 테스트에서 서명, 크기와 해시, 잘못된 파일 거부, 취소, 채널 필터, 공용 설치 차단 분기를 확인했다.
- 비관리자 계정에서 UI 수정 후 신규 설치, 폴더 변경, 두 바로가기 생성, 앱 실행, 제거와 테스트 프로필 JSON 해시 보존을 확인했다. light.png, options.png, dark.png, progress.png, finished.png는 이후 MSI 업데이트 순서와 중복 제거 처리 수정 전 동일 화면을 캡처한 것이다.
- 이전 버전 제거가 새 파일까지 지우는 현상을 재현했다. MSI 트랜잭션 시작 후 새 구성 요소를 쓰기 전에 기존 구성 요소를 제거하도록 변경했다. Burn이 같은 구버전 번들을 두 번 감지할 때 제거 요청을 한 번만 적용했다.
- 최종 EXE로 기존 2.0.30001에서 로컬 업데이트 인계 테스트를 진행했다. final-upgrade.log에서 구버전 제거 1회, 적용 성공 및 앱 재실행을 확인했다. 앱 EXE 해시와 사용자 지정 경로, 시작 메뉴 바로가기와 바탕 화면 미생성 설정이 일치했다. 최종 제거 후 등록 정보와 EXE 및 바로가기가 사라졌고 테스트 설정 JSON의 해시는 유지됐다.
- 실제 공용 설치 PC, 별도 PC, GitHub 다운로드 및 SmartScreen, Defender 검사, 변경된 MSI의 강제 중단 롤백은 미검증이다. EXE는 Authenticode 미서명 상태다. GitHub에 게시하지 않았다.

## 기존 rc01 실행 및 배포 기록 (2.0.30001)

- artifacts/Media-Downloader-Setup-2.0.0-rc01-x64.exe · 276,000,968바이트 · SHA-256 c11b5fe65358cd4fda522a86e324a172447601679edcb7e26ba4fca58ee996f7
- artifacts/Media-Downloader-WinUI-2.0.0-rc01-x64.zip · 240,348,843바이트 · SHA-256 17dcd37629956b1eb7a781fd41ec5a882ffdc3a0ccdb332c3c72902b60c0ccc6
- artifacts/2.0.0-rc01/Release-x64/MediaDownloader.WinUI.exe · 663,040바이트. 포터블은 폴더 전체가 필요하다. ZIP 527개 파일을 열어 개수와 파일별 SHA-256을 Release 폴더와 대조했다.
- artifacts/winui-update.json · 621바이트 · SHA-256 38f38ce3e44a70b9b1423efa4c7b79153a8e17bd52e9f74a564aebaa5e363721
- artifacts/winui-update.json.sig · 64바이트 · SHA-256 cb5091fc39cb18b414f286709c04cd0dd5864f5fcd3bb10ecb4fdbd4e0660347
- 제거 프로그램은 Burn이 등록하는 캐시된 동일 번들이다. Windows 설치된 앱 또는 같은 설치 EXE의 제거 화면을 이용한다. 개별 MSI 또는 SetupUi.exe 단독 배포는 지원하지 않는다.
- 설치형과 ZIP에 대한 매니페스트는 기존 DPAPI 보호 키로 Ed25519 서명했다. Windows Authenticode 코드 서명은 적용하지 않았다. 최초 EXE를 직접 실행할 때 SmartScreen 경고가 나타날 수 있다.

## 기존 설치기와의 비교

기존 desktop/wpf-setup의 BurnApp, InstallLocation, Bundle, Package와 AppFiles를 기반으로 네이티브 부트스트래퍼 및 MSI 트랜잭션을 재사용했다. 설치 UI는 installer/에서 WinUI 3 XAML, C#, .NET 10, Windows App SDK 1.8.260921001, Mica, 시스템·라이트·다크, 네이티브 제목 표시줄 및 PerMonitorV2로 이식했다. 본문 테마와 제목 표시줄의 OS 테마는 다를 수 있다.

Microsoft Learn의 unpackaged 배포 문서(https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/unpackage-winui-app)에서 Windows App SDK 1.5 이상 self-contained PublishSingleFile 지원을 확인했다. rc01은 PublishSingleFile을 중첩하지 않고 Wix 7.0.1 Burn이 자체 포함 WinUI UI와 내장 CAB MSI를 한 EXE에 묶는다. 별도 .NET 또는 App SDK 설치 단계를 넣지 않았다. 기존에 설치된 SDK가 없는 PC는 확보하지 못했다.

현재 사용자 기본 경로는 %LOCALAPPDATA%/Programs/Media Downloader WinUI, 모든 사용자 설치는 Program Files의 전용 폴더다. 설치 UI 매니페스트는 asInvoker이며 Burn이 패키지 적용에 필요한 권한을 처리한다. 승격 상태의 UI에서는 앱 자동 실행을 차단한다. 기존 DesktopInstaller 키와 WinUIInstaller 키, 제품 ID, 바로가기를 분리했다. 기존 경로와 중첩, 비어 있지 않은 새 설치 위치, 시스템 폴더, 연결 경로를 검사한다. 페이로드는 빌드 시 전용 게시 폴더로 제한하며 연결 파일을 거부한다. 검증과 복사·롤백을 Burn 및 MSI에 맡긴다. 진행률은 엔진 단계와 전체 진행 이벤트 기준이다. 독립적인 압축 해제 바이트와 복사 바이트 카운터는 제공하지 않는다. UI 자체가 압축 해제되는 초기 구간에는 창이 없다.

## 실제 검증

Windows x64 빌드 26300, 2560×1600, 175%, DPI 168, PerMonitorV2. Sandbox 명령을 사용할 수 없어 동일 PC의 별도 경로 artifacts/rc01/installed 및 fresh, MD_WINUI_TEST_PROFILE=1 설정을 사용했다. 사용자 단위 MSI·Burn 등록과 바로가기는 실제 Windows 프로필에서 생성 후 제거했다. 기존 Electron 앱을 감지했고 자동 제거하지 않았다. 각 시나리오 기본 1회이며 시간은 평균값이 아니다.

| 항목 | 결과 | 근거 |
|---|---|---|
| 빌드 | 메인 Debug 경고·오류 0, Release x64, WinUI 설치기 Release, MSI 및 단일 EXE 생성 | build.log, setup-final.log |
| 이전 설치 | beta01 게시 폴더를 검증용 MSI 2.0.20001로 묶어 사용자 단위 설치 | fixture.log. 기존 beta01은 ZIP만 있었으므로 모의 이전 설치 패키지를 사용 |
| 업데이트 취소 | 적용 중 취소, 0x80070642 및 롤백 성공. 복구된 beta01 앱 실행 | cancel.log 및 rollback 로그 |
| 업데이트 인계 | 검증한 EXE에 -passive MDUpdateParent를 전달하고 beta01 테스트 창을 정상 종료. 이전 경로 유지, 2.0.30001 적용, 실제 rc01 재실행 | handoff.log, 재실행 PID 33480, DLL 제품 버전 확인 |
| 복구 | 테스트 사본의 brand.svg를 따로 이동한 뒤 같은 버전 복구, 원래 SHA-256 일치 | repair.log |
| 제거 | 설치된 앱 등록 명령으로 WinUI 제거 확인창 실행, 기본 보존 상태 확인, 종료 코드 0. 제품 키·설치 EXE·ARP 제거 | remove.log. 비관리 파일 rc01-sentinel.txt 보존 |
| 새 설치 및 재실행 | 제거 후 새 경로로 재설치, 시작 메뉴 및 바탕 화면 바로가기, 실행하고 마침 후 앱 응답 확인 | fresh.log, PID 28656 |
| 정리 | 새 설치도 자동 제거, 두 바로가기 및 등록 해제 확인 | cleanup.log. 테스트 설정 SHA-256 전후 CB332111D7C6D94F8E37D9D613413C5E43F5E9AF7CF57D4F9093FE258481B74E |
| 데이터 보호 | 가져오기 중 쓰기 실패를 주입해 백업 복원 확인. 최종 파일 이동 직후 대기열 갱신 전의 상태를 구성해 복원 시 재다운로드 없이 기록 한 건 확인 | tests/RcChecks.cs, tests/rc-checks.ps1 |
| 미디어 | URL 검증, 취소, 공간 부족 조건, 손상 대기열, 영상 패킷 동일성 1080p60·4K30·4K60 HDR, HDR → SDR, CPU·Intel QSV, MP3 192/128, 임시 파일 정리 통과 | regression.log, 합성 패턴. NVIDIA/AMD 장치 이용 불가 |

실행 로그와 PNG는 로컬 artifacts/rc01/에 보관한다. light.png, dark.png, progress.png, finished.png, upgrade.png, update-settings.png, repair.png, remove.png, removed.png를 확인할 수 있다. 캡처한 업데이트 화면은 업데이트 옵션 및 앱 설정이다.

## 업데이트 검증과 제한

기존 Electron의 releases.ts와 공개 키를 참고했다. GitHub jstetgse/Media-Downloader-Releases의 최근 릴리스 30개에서 초안 제외, 정식/시험판 채널과 alpha < beta < rc < 정식, 숫자 순위를 적용한다. WinUI용 파일명과 스키마 2를 구분한다. HTTPS 호스트 제한, Ed25519 서명, 버전·파일명·크기와 SHA-256, 실행 직전 해시 재검사를 적용한다. 파일 수신 취소 시 부분 파일을 정리한다. 미디어 작업 중 설치를 시작하지 않는다. 포터블은 검증한 ZIP을 새 폴더에 풀도록 안내한다. Windows 설치형만 설치기 인계와 재실행을 지원한다.

tests/rc-checks.ps1 -Updates는 별도 컴파일한 클라이언트 사본의 현재 버전만 beta01로 바꿔 검증용 HTTP 응답을 주입한다. 정식 채널 RC 제외, 버전 순위, 서명 변조 거부, 정상 서명, 잘못된 크기/해시 거부, 수신 취소, 정상 EXE 다운로드와 100% 진행률을 확인했다. 검증한 파일을 실제 인계에 사용했다. 기존 beta01은 자동 업데이트 UI가 없으므로 인계 호출은 테스트 스크립트가 수행했다. 실제 GitHub에서 앱 버튼부터 설치까지 연결한 온라인 검증은 미실시다.

## 용량 및 성능

| 항목 | 측정값 |
|---|---:|
| 기존 Electron v1.2.1 WPF EXE | 318,626,235 B |
| 신규 Setup EXE | 276,000,968 B (약 13.4% 감소) |
| 설치 페이로드 MSI | 203,088,420 B |
| 설치 UI 게시 폴더(PDB 제외) | 226,363,671 B |
| UI와 메인 앱에서 경로·해시가 같은 파일 | 223,236,027 B |
| 설치 중 .ba 임시 폴더 | 226,738,807 B |
| 설치된 앱 파일 | 569,978,271 B (캐시 및 사용자 데이터 제외) |
| Burn 시작 → 감지 시작 | 약 8초 |
| 새 설치 클릭 → 완료 관측 | 8.92초 |
| 업데이트 / 복구 / 제거 Apply | 18초 / 16초 / 7초 |
| 설치 UI 진행 중 작업 세트 / Private Bytes | 219,136,000 / 111,349,760 B |
| 설치 후 앱 3초 시점 작업 세트 / Private Bytes | 206,811,136 / 108,638,208 B |

설치기 메모리는 SetupUi 프로세스이며 msiexec 등 전체 트리를 포함하지 않는다. .ba는 한 시점 크기다. 전체 임시 디스크 피크나 Windows Installer 캐시 총량은 측정하지 않았다. 배포 파일이 줄었어도 설치 후 Windows 패키지 캐시와 복구용 파일 때문에 실제 디스크 점유는 앱 폴더 크기를 초과한다. 옵션의 600 MiB는 대상 드라이브 앱 파일 기준이며 시스템 드라이브 캐시 여유도 필요하다.

## 정식 출시 전 확인

- 다른 PC와 런타임 미설치 환경, 모든 사용자 설치·관리자 권한 부족·UAC 승인 및 취소, 전원 중단과 잠금 파일 재부팅 복구는 미검증이다.
- 사용자가 명시적으로 선택한 프로필 삭제는 현재 사용자 기본 JSON 네 개에만 적용한다. 백업과 미디어는 남긴다. 실데이터 삭제 옵션은 실행하지 않았다.
- 복구 검증은 제어된 예외 및 저장 경계 상태 재현이다. 강제 전원 차단과 복합 디스크 장애를 검증하지 않았다. 다운로드 저장 전 SHA-256을 계산하므로 대용량 파일에서 추가 읽기 시간이 생긴다.
- beta01에서 확인한 실제 온라인 영상 다운로드·커버 편집·MusicBrainz는 이번 rc01에서 다시 전부 시험하지 않았다. 업데이트 다운로드 중 사용자 작업 보호의 전체 UI 조합도 미검증이다.
- 실제 rc01 후속 버전의 서명 릴리스, Windows 코드 서명, 최신 배포 서버 상태 확인이 남았다. 정식 출시 및 GitHub 게시 승인 전이다.
