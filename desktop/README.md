# Media Downloader for Windows

Windows x64 데스크톱 앱입니다. YouTube 영상 조회와 다운로드에 API 키가 필요하지 않습니다. 파일 선택 또는 드래그 앤 드롭으로 로컬 파일을 변환할 수 있습니다. 다운로드가 허용된 영상에 사용하세요.

## 사용 방법

- `Media-Downloader-Setup.exe`를 실행하면 현재 사용자 계정에 설치됩니다. 시작 메뉴 또는 바탕화면에서 실행하고 Windows 설정의 설치된 앱 목록에서 제거할 수 있습니다.
- `Media-Downloader-Portable.exe`는 설치 과정 없이 실행됩니다. 두 버전은 현재 Windows 사용자의 앱 데이터 폴더에 설정과 기록을 저장합니다. 결과 파일은 마지막으로 선택한 저장 폴더에 저장됩니다.
- 앱에 포함된 FFmpeg, FFprobe, yt-dlp, Deno를 사용합니다. 설정에서 실제 도구 버전을 확인할 수 있습니다. yt-dlp 업데이트는 GitHub의 공식 안정 릴리스와 SHA-256을 확인합니다.
- YouTube MP4의 기본값은 모든 해상도에서 **원본 유지**입니다. MP4에 담을 수 있는 스트림은 그대로 복사하고, 필요한 경우 음원만 AAC로 변환합니다. **호환성 우선**은 H.264와 AAC로 저장하며 HDR은 SDR로 변환합니다. GPU 가속은 선택한 경우에만 영상 인코딩에 사용합니다.
- 인증서로 서명하지 않은 빌드는 Windows에서 게시자 경고가 나타날 수 있습니다. 배포 전에 신뢰할 수 있는 경로에서 받은 파일의 SHA-256을 확인하세요.

## 개발자 빌드

Windows x64에서 Node.js와 PowerShell 7을 사용합니다. 다음 명령은 이 README가 있는 폴더에서 실행합니다.

```powershell
npm ci
pwsh -NoProfile -File scripts/prepare.ps1
npm run typecheck
npm run dist
```

준비 스크립트가 공식 도구를 받아 체크섬을 검증하고 사용 버전과 라이선스를 `notices/bundled`에 기록합니다. `npm run dev`로 로컬 앱을 실행할 수 있습니다. EXE는 `release/`에 생성됩니다. 앱 EXE는 별도 Node.js나 Python 설치 없이 실행됩니다.

포터블 패키지의 압축 시간이 길면 설치형을 먼저 빌드한 뒤 동일한 앱 패키지로 포터블 EXE를 생성할 수 있습니다.

```powershell
npm run build
npx electron-builder --win nsis --x64
$env:ELECTRON_BUILDER_COMPRESSION_LEVEL = '3'
npx electron-builder --win portable --x64 --prepackaged release/win-unpacked
```

`src/main.ts`는 앱 창, IPC, 설정과 기록을 관리합니다. `src/preload.ts`는 필요한 작업만 화면에 노출합니다. `src/tools.ts`와 `src/media.ts`는 미디어 도구 실행, 진행률, 취소 및 저장을 담당합니다. `src/ui.tsx`는 React 화면입니다.
