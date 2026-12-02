# Windows x64 공개 배포

소스 저장소의 공개 범위는 유지합니다. 공개 저장소 `jstetgse/Media-Downloader-Releases`에는 아래 네 파일만 릴리스 에셋으로 추가합니다. 앱은 로그인이나 토큰 없이 이 저장소의 최신 안정 릴리스를 조회합니다.

## 준비와 빌드

앱의 `package.json`과 잠금 파일에서 배포 버전을 맞추고 `release-notes.md`를 갱신합니다. 기존 Windows x64 바이너리와 .NET SDK, WiX 빌드 도구를 준비한 뒤 프로젝트 루트에서 실행합니다.

```powershell
pwsh -NoProfile -File desktop/scripts/build-release.ps1
```

배포 서명에 사용하는 Ed25519 공개키는 앱에 포함됩니다. 기존 키 세트를 사용하는 경우 키를 새로 만들지 않습니다. Windows 서명 스크립트는 현재 사용자에게 DPAPI로 암호화된 `desktop/.release-secrets/ed25519.dpapi`를 사용합니다. 이 파일과 개인키를 Git이나 릴리스에 올리지 마세요. 재설치나 CI 전환에 대비해 개인키의 별도 암호화 백업을 관리하세요. 다른 Windows 계정에서는 같은 DPAPI 파일을 그대로 복호화할 수 없습니다.

CI로 옮길 때는 같은 개인키를 CI 보안 저장소에서 표준 입력으로 `node desktop/scripts/sign-release.mjs <artifact-directory>`에 전달합니다. 배포 스텝에만 별도 공개 저장소의 릴리스 쓰기 권한을 부여하고 토큰은 앱에 포함하지 않습니다.

## GitHub Releases

공개 저장소에서 `v1.0.4` 태그로 일반 릴리스를 작성하고, `desktop/release/v1.0.4`의 다음 에셋을 올린 뒤 최신 안정 릴리스로 게시합니다.

- `Media-Downloader-WPF-Setup.exe`
- `Media-Downloader-Portable.exe`
- `update.json`
- `update.json.sig`

서명 이후에는 에셋 이름과 파일 내용을 그대로 유지합니다. 브라우저에 표시할 설명은 릴리스 본문에 작성해도 됩니다. 앱에 표시되는 변경 사항은 서명된 `update.json`에서 읽습니다. 게시 전 로컬 파일의 크기와 SHA-256을 매니페스트와 대조합니다.

최초 1.0.4는 직접 설치합니다. 다음 안정 버전을 같은 공개키로 서명해 게시한 뒤, 1.0.4에서 승인 후 설치·재실행 및 설정·기록 보존을 검증합니다. 실제 공개 테스트 결과는 로컬 서명·설치 테스트와 구분해 기록합니다.
