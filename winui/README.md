# Media Downloader 2.0.0-rc01

Windows 11 Native RC. WinUI 3 (Windows App SDK 1.8), .NET 10, C# 및 XAML을 사용합니다. 기존 Electron 및 Android 프로젝트와 독립적으로 동작합니다.

## 실행

배포용 ZIP을 별도 폴더에 모두 압축 해제한 후 `MediaDownloader.WinUI.exe`를 실행합니다. Windows x64 환경이며 미디어 도구도 함께 포함됩니다. 기존 앱과 동시에 설치할 수 있습니다. 배포 버전은 디지털 서명된 정식 릴리스가 아닙니다.

저장 위치, 형식, 품질, 테마는 `%LOCALAPPDATA%/MediaDownloader.WinUI.Experimental/settings.json`에 기록됩니다. 기존 Electron 앱의 설정이나 기록을 사용하지 않습니다. 대기 및 중단 작업은 pending.json에 저장하며 다시 시작할 때 수동으로 실행합니다. MP3 고급 설정에서 자동 태그와 커버 삽입을 설정합니다. MusicBrainz에 곡명과 아티스트를 전송하며, 정식 커버는 Cover Art Archive에서 조회합니다. 기록에서 음악 편집을 열거나 직접 MP3를 선택할 수 있습니다. 음악 태그는 TagLibSharp 2.3.0으로 편집합니다. 완료한 파일은 같은 폴더의 history.json에 기록합니다. 여러 링크 모드에서 한 줄에 하나씩 입력하고 분석 후 선택하세요. 고급 설정에서 파일명, MP4 호환성 변환, 동시 작업 수(1~4)를 지정할 수 있습니다.

## 파일 변환

파일 추가 또는 끌어놓기로 여러 파일을 등록합니다. MP4는 기본적으로 영상을 복사합니다. H.264 호환성 변환을 선택하면 고급 설정에서 해상도, FPS와 실제 검사에 성공한 인코더를 선택할 수 있습니다. HDR에서 SDR로 바뀌며 Dolby Vision 변환은 제한됩니다. MP3는 128~320 kbps를 지원합니다. 변환 목록은 현재 창에서만 유지되며 전체 취소 시 남은 항목은 대기합니다.

## 빌드

개발용 .NET 10 SDK와 NuGet 연결이 필요합니다. Windows App SDK 및 Windows SDK BuildTools는 프로젝트에 고정된 NuGet 버전으로 복원됩니다. 기존 앱과 동일한 미디어 도구를 제공하는 폴더를 인자로 지정합니다.

```powershell
./build.ps1 -Dotnet 'C:\path\to\dotnet.exe' -ToolsDirectory 'C:\path\to\tools-bin'
```

`artifacts/2.0.0-rc01/Release-x64`는 배포 실행 파일 및 DLL, `artifacts/Media-Downloader-WinUI-2.0.0-rc01-x64.zip`은 전체 폴더의 압축본입니다. 미디어 도구 이용 조건 및 원본 소스는 `notices/`에 포함합니다. Windows App SDK와 .NET은 자체 포함 방식으로 배포합니다.

## DPI 진단

Windows의 PerMonitorV2 DPI 인식을 사용합니다. XAML의 크기는 DIP로 유지하고, 최초 Win32 창 크기만 실제 디스플레이 DPI에 맞춰 픽셀로 변환합니다. 진단 로그가 필요한 경우 프로그램을 실행하기 전에 `MEDIA_DOWNLOADER_DPI_LOG` 환경 변수에 JSONL 로그 경로를 지정할 수 있습니다. `tests/Inspect-Dpi.ps1`은 실행 중인 앱의 프로세스 및 창 인식 상태, 모니터 배율, 호환성 설정과 원본 픽셀 PNG를 확인합니다. 기본 실행에서는 진단 로그를 생성하지 않습니다.

## 범위

단일 YouTube URL 분석, MP4 원본 스트림 병합, MP3 목표 비트레이트 변환, 순차 다운로드 대기열, 취소 및 작업 상태, 저장 위치 선택, 시스템/라이트/다크 테마를 지원합니다. 설치형에서는 서명된 설치기를 적용하고 포터블에서는 ZIP을 검증해 새 폴더로 안내합니다. 다운로드 권한이 있는 미디어에만 사용하세요.

다운로드 관리자 한 화면에서 새 작업 등록과 목록 관리를 할 수 있습니다. 상태 필터와 좁은 창용 필터 메뉴를 지원합니다. 설치판 후보는 WinUI 배포 폴더를 기존 MSI 엔진의 별도 제품 구성으로 패키징하거나 MSIX를 사용하는 방식입니다. 기존 설치기의 제품 ID·업데이트 경로 및 데이터와 충돌하지 않는 신규 설치 구성이 필요합니다. rc01은 ZIP으로 배포합니다.

## Electron v1.2.1에서 선택적으로 가져오기

Electron을 종료한 뒤 사용자 데이터의 settings.json과 필요한 경우 download-queue.json을 별도 폴더에 복사하세요. WinUI 설정의 ‘가져올 폴더 선택’에서 복사본을 선택하고 수량과 설정을 확인한 뒤 승인하세요. 원본 미디어는 복사되지 않으며 가져온 기록은 기존 경로를 참조합니다. 이후 음악 편집을 저장하면 해당 경로의 파일을 변경합니다.

테마, 유효한 로컬 기본 폴더, 동의한 자동 태그 설정, 경로 기준 중복을 제외한 기록, 지원 가능한 대기·중단 작업만 적용합니다. 가져온 작업은 자동 시작하지 않습니다. 사용자 지정 음악 초안, 게시 중인 작업, 이동식·네트워크 경로, 업데이트 및 변환 설정은 이전하지 않습니다. 가져오기 전 WinUI 프로필에 backup- 폴더를 만듭니다. 복구 시 앱을 닫고 해당 폴더에 보관된 JSON을 원래 위치에 복사하세요. 가져오기가 중단되면 다음 실행 때 자동 복원합니다. 가져오기 직후 기록과 대기열을 확인하세요.

## rc01 배포

설치형은 Media-Downloader-Setup-2.0.0-rc01-x64.exe 하나로 배포합니다. 현재 계정에만 설치하며 기본 경로는 `%LOCALAPPDATA%\Programs\Media Downloader`입니다. 처음 설치할 때 쓰기 가능한 빈 폴더를 선택할 수 있습니다. 시작 메뉴 바로가기는 기본으로 만들며 바탕 화면 바로가기는 선택 사항입니다. 기존 공용 WinUI 설치가 감지되면 작업을 중단합니다. 해당 설치의 관리자는 기존 설치 프로그램으로 관리해야 합니다. 이전 Electron판은 별도 제품으로 유지합니다. 설정에서 정식 또는 시험판 포함 채널을 선택합니다. GitHub Releases의 v버전 태그와 winui-update.json, winui-update.json.sig, 버전별 EXE 및 ZIP 이름이 일치해야 합니다. 시작 시 확인을 끌 수 있습니다. 진행 중인 작업을 마친 후 직접 승인해야 설치합니다.

build.ps1로 앱을 게시한 다음 installer/build.ps1로 WinUI 부트스트래퍼와 MSI를 묶습니다. 이 저장소의 로컬 WiX 7 및 .NET SDK 경로를 사용합니다. 기존 rc01의 MSI는 2.0.30001이며 현재 사용자 전용 MSI 2.0.30002도 2.0.0-rc01에 대응합니다. 정식 버전 배포 시 반드시 더 높은 MSI 버전을 사용합니다. 설치기 출력 폴더인 `artifacts/per-user`에 동일 버전의 포터블 ZIP도 복사합니다. 서명은 sign-winui.ps1로 로컬에서 수행하며 개인 키는 배포하지 않습니다.

### 현재 사용자 설치기 검증

- 기존 설치와 충돌하지 않는 별도 Windows 테스트 계정에서 실행합니다. 기존 WinUI 설치 또는 같은 이름의 바로가기가 있다면 먼저 다른 테스트 계정을 사용합니다.
- 이전 rc01(2.0.30001)을 빈 사용자 지정 폴더에 설치합니다. 시작 메뉴만 선택하고 앱을 실행합니다. 새 설치기를 `-passive MDUpdateParent=<실행한 앱 PID> -log "<로그 경로>"`로 시작한 뒤 기존 앱을 닫습니다.
- Burn의 종료 코드 외에도 이전 번들 제거 실행 횟수(1회), 새 앱 자동 실행, 설치 EXE와 원본 앱 EXE의 SHA-256 일치, HKCU의 `Software\MediaDownloader\WinUIInstaller` 버전과 경로, 두 바로가기 상태를 확인합니다. 제거 후 설정과 기록 보존 여부도 확인합니다.
- `tests/rc-checks.ps1 -Updates`는 기본적으로 `artifacts/per-user`의 서명된 파일을 로컬에서 검사합니다. 다른 릴리스 폴더를 검사하려면 MD_TEST_ASSETS를 지정합니다. 앱 버전이 같은 rc01끼리는 온라인 업데이트가 제안되지 않습니다.
