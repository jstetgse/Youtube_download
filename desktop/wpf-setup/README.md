# Media Downloader WPF 설치 프로그램

이 프로젝트는 Windows x64용 오프라인 설치 프로그램을 빌드합니다. WPF는 화면과 사용자 선택을 담당하며, WiX Burn과 MSI는 설치, 업데이트, 취소, 복원 및 제거를 담당합니다. 앱 파일은 기존 Electron 패키지에서 읽습니다.

## 빌드

.NET 10 SDK와 WiX 7.0.1을 준비한 Windows에서 실행하세요. 빌드 스크립트의 기본값은 이 폴더의 `build/dotnet/dotnet.exe`와 `build/wix/wix.exe`입니다. 다른 위치는 `-Dotnet`과 `-Wix`로 지정할 수 있습니다. 기존 Electron x64 패키지 경로는 `-AppRoot`로 지정할 수 있습니다.

빌드는 WiX 7의 OSMF EULA 동의 플래그를 사용합니다. 빌드 전에 [WiX 약관](https://docs.firegiant.com/wix/osmf/)을 확인하세요.

```powershell
pwsh -NoProfile -File desktop/wpf-setup/build.ps1 -Version 1.0.4 -AppRoot desktop/release/v1.0.4/win-unpacked
```

배포 파일은 `wpf-setup/release/1.0.4/Media-Downloader-WPF-Setup.exe`입니다. WPF 런타임과 MSI는 EXE에 포함됩니다. 공개 릴리스의 설치기와 Electron 앱에는 같은 버전을 사용합니다.

## 설치와 전환

현재 사용자 설치가 기본이며 기본 경로는 `%LOCALAPPDATA%\Programs\Media Downloader Desktop`입니다. 모든 사용자에게 설치할 때는 Windows가 관리자 승인을 요청할 수 있습니다. 이전 NSIS 설치가 있으면 새 프로그램을 별도 폴더에 설치합니다. 완료 화면에서 새 앱을 열어 확인한 후 이전 설치를 제거할 수 있습니다. 이전 프로그램 폴더에 추가 파일이 감지되면 내장된 제거 동작을 중단합니다.

WPF 버전의 제거는 Windows 설정의 **설치된 앱**에서 시작할 수 있습니다. 설정과 다운로드 기록은 기존 Electron 사용자 데이터 경로를 계속 사용합니다. 설치기에는 사용자 데이터나 미디어를 삭제하는 단계가 없습니다.
