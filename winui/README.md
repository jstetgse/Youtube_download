# Media Downloader 2.0.0-alpha01

Windows 11 Native Experimental. WinUI 3 (Windows App SDK 1.8), .NET 10, C# 및 XAML을 사용합니다. 기존 Electron 및 Android 프로젝트와 독립적으로 동작합니다.

## 실행

배포용 ZIP을 별도 폴더에 모두 압축 해제한 후 `MediaDownloader.WinUI.exe`를 실행합니다. Windows x64 환경이며 미디어 도구도 함께 포함됩니다. 기존 앱과 동시에 설치할 수 있습니다. 배포 버전은 디지털 서명된 정식 릴리스가 아닙니다.

저장 위치, 형식, 품질, 테마는 `%LOCALAPPDATA%/MediaDownloader.WinUI.Experimental/settings.json`에 기록됩니다. 기존 앱의 설정이나 기록을 사용하지 않습니다. alpha01의 다운로드 목록은 현재 세션에 한해 유지됩니다.

## 빌드

개발용 .NET 10 SDK와 NuGet 연결이 필요합니다. Windows App SDK 및 Windows SDK BuildTools는 프로젝트에 고정된 NuGet 버전으로 복원됩니다. 기존 앱과 동일한 미디어 도구를 제공하는 폴더를 인자로 지정합니다.

```powershell
./build.ps1 -Dotnet 'C:\path\to\dotnet.exe' -ToolsDirectory 'C:\path\to\tools-bin'
```

`artifacts/Release-x64`는 배포 실행 파일 및 DLL, `artifacts/Media-Downloader-WinUI-2.0.0-alpha01-x64.zip`은 전체 폴더의 압축본입니다. 미디어 도구 이용 조건 및 원본 소스는 `notices/`에 포함합니다. Windows App SDK와 .NET은 자체 포함 방식으로 배포합니다.

## 범위

단일 YouTube URL 분석, MP4 원본 스트림 병합, MP3 목표 비트레이트 변환, 순차 다운로드 대기열, 취소 및 작업 상태, 저장 위치 선택, 시스템/라이트/다크 테마를 지원합니다. 기존 음악 태깅, 커버 편집, 자동 업데이트, GPU 인코딩 및 설치기 통합은 향후 실험 범위입니다. 다운로드 권한이 있는 미디어에만 사용하세요.

설치판 후보는 WinUI 배포 폴더를 기존 MSI 엔진의 별도 제품 구성으로 패키징하거나 MSIX를 사용하는 방식입니다. 기존 설치기의 제품 ID·업데이트 경로 및 데이터와 충돌하지 않는 신규 설치 구성이 필요합니다. alpha01은 ZIP으로 검증하며 설치 프로그램은 배포하지 않습니다.
