# Media Downloader 2.0.0

Windows x64용 정식 버전입니다. WinUI 3 (Windows App SDK 1.8), .NET 10, C# 및 XAML을 사용합니다. 기존 Electron 및 Android 프로젝트와 독립적으로 동작합니다.

## 실행

설치형은 `Media-Downloader-Setup-2.0.0-x64.exe`를 실행하세요. 현재 계정에만 설치하며 기본 경로는 `%LOCALAPPDATA%\Programs\Media Downloader`입니다. 포터블은 배포용 ZIP을 별도 폴더에 모두 압축 해제한 후 `MediaDownloader.WinUI.exe`를 실행합니다. Windows x64 환경이며 미디어 도구도 함께 포함됩니다. 기존 앱과 동시에 설치할 수 있습니다. 업데이트 매니페스트에는 Ed25519 서명을 적용합니다. EXE에는 Authenticode 서명이 없습니다.

저장 위치, 형식, 품질, 테마는 `%LOCALAPPDATA%/MediaDownloader.WinUI.Experimental/settings.json`에 기록됩니다. 이전 WinUI 데이터와의 호환성을 위해 폴더 이름을 유지합니다. Electron 데이터는 직접 가져올 때만 읽습니다. 대기 및 중단 작업은 pending.json에 저장하며 다시 시작할 때 수동으로 실행합니다. MP3 고급 설정에서 자동 태그와 커버 삽입을 설정합니다. MusicBrainz에 곡명과 아티스트를 전송하며, 정식 커버는 Cover Art Archive에서 조회합니다. 기록에서 음악 편집을 열거나 직접 MP3를 선택할 수 있습니다. 음악 태그는 TagLibSharp 2.3.0으로 편집합니다. 완료한 파일은 같은 폴더의 history.json에 기록합니다. 여러 링크 모드에서 한 줄에 하나씩 입력하고 분석 후 선택하세요. 고급 설정에서 파일명, MP4 호환성 변환, 동시 작업 수(1~4)를 지정할 수 있습니다.

## 파일 변환

파일 추가 또는 끌어놓기로 여러 파일을 등록합니다. MP4는 기본적으로 영상을 복사합니다. H.264 호환성 변환을 선택하면 고급 설정에서 해상도, FPS와 실제 검사에 성공한 인코더를 선택할 수 있습니다. HDR에서 SDR로 바뀌며 Dolby Vision 변환은 제한됩니다. MP3는 128~320 kbps를 지원합니다. 변환 목록은 현재 창에서만 유지되며 전체 취소 시 남은 항목은 대기합니다.

## 빌드

개발용 .NET 10 SDK와 NuGet 연결이 필요합니다. Windows App SDK 및 Windows SDK BuildTools는 프로젝트에 고정된 NuGet 버전으로 복원됩니다. 기존 앱과 동일한 미디어 도구를 제공하는 폴더를 인자로 지정합니다.

```powershell
./build.ps1 -Dotnet 'C:\path\to\dotnet.exe' -ToolsDirectory 'C:\path\to\tools-bin'
```

`artifacts/2.0.0/Release-x64`는 배포 실행 파일 및 DLL, `artifacts/stable/Media-Downloader-WinUI-2.0.0-x64.zip`은 전체 폴더의 압축본입니다. 미디어 도구 이용 조건 및 원본 소스는 `notices/`에 포함합니다. Windows App SDK와 .NET은 자체 포함 방식으로 배포합니다.

## DPI 진단

Windows의 PerMonitorV2 DPI 인식을 사용합니다. XAML의 크기는 DIP로 유지하고, 최초 Win32 창 크기만 실제 디스플레이 DPI에 맞춰 픽셀로 변환합니다. 진단 로그가 필요한 경우 프로그램을 실행하기 전에 `MEDIA_DOWNLOADER_DPI_LOG` 환경 변수에 JSONL 로그 경로를 지정할 수 있습니다. `tests/Inspect-Dpi.ps1`은 실행 중인 앱의 프로세스 및 창 인식 상태, 모니터 배율, 호환성 설정과 원본 픽셀 PNG를 확인합니다. 기본 실행에서는 진단 로그를 생성하지 않습니다.

## 범위

단일 YouTube URL 분석, MP4 원본 스트림 병합, MP3 목표 비트레이트 변환, 순차 다운로드 대기열, 취소 및 작업 상태, 저장 위치 선택, 시스템/라이트/다크 테마를 지원합니다. 설치형에서는 서명된 매니페스트로 검증한 설치기를 적용하고 포터블에서는 ZIP을 검증해 새 폴더로 안내합니다. 다운로드 권한이 있는 미디어에만 사용하세요.

다운로드 관리자 한 화면에서 새 작업 등록과 목록 관리를 할 수 있습니다. 상태 필터와 좁은 창용 필터 메뉴를 지원합니다.

## Electron v1.2.1에서 선택적으로 가져오기

1.2.1의 자동 업데이트는 WinUI 설치기를 지원하지 않습니다. 2.0.0을 따로 설치하세요. Electron을 종료한 뒤 사용자 데이터의 settings.json과 필요한 경우 download-queue.json을 별도 폴더에 복사하세요. WinUI 설정의 ‘가져올 폴더 선택’에서 복사본을 선택하고 수량과 설정을 확인한 뒤 승인하세요. 원본 미디어는 복사되지 않으며 가져온 기록은 기존 경로를 참조합니다. 이후 음악 편집을 저장하면 해당 경로의 파일을 변경합니다.

테마, 유효한 로컬 기본 폴더, 동의한 자동 태그 설정, 경로 기준 중복을 제외한 기록, 지원 가능한 대기·중단 작업만 적용합니다. 가져온 작업은 자동 시작하지 않습니다. 사용자 지정 음악 초안, 게시 중인 작업, 이동식·네트워크 경로, 업데이트 및 변환 설정은 이전하지 않습니다. 가져오기 전 WinUI 프로필에 backup- 폴더를 만듭니다. 복구 시 앱을 닫고 해당 폴더에 보관된 JSON을 원래 위치에 복사하세요. 가져오기가 중단되면 다음 실행 때 자동 복원합니다. 가져오기 직후 기록과 대기열을 확인하세요.

## 업데이트와 배포

기존 WinUI 설치는 설치 경로와 바로가기를 유지합니다. 기존 공용 설치가 감지되면 관리자에게 기존 설치기 관리를 요청하세요. 포터블은 새 폴더에 압축을 풉니다. 포터블과 설치형은 같은 계정의 설정을 사용합니다.

앱 빌드 후 installer/build.ps1로 설치기를 만들고 sign-winui.ps1로 로컬에서 서명합니다. 설치기 내부 버전은 2.0.30003입니다. 빌드 결과는 artifacts/stable에 모입니다. 테스트는 tests/rc-checks.ps1 -Updates로 실행합니다. GitHub 릴리스 태그는 v2.0.0이며 파일 이름을 변경하지 마세요. 서명 키와 빌드 중간 파일은 배포하지 않습니다.
