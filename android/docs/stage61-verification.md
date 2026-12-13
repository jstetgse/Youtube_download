# 6.1단계 · GitHub 직접 배포 검증

**현재 판정은 비공개 beta01 유지와 공개 배포 보류다.** alpha09와 beta01 APK 해시를 다시 확인했고 beta01 소스 119개를 보존했다. 기존 APK, Drawer, Room과 Windows 배포 구성에 변경을 적용하지 않았다. 30분 화면 꺼짐 다운로드 검증은 사용자 요청에 따라 이번 범위에서 제외했다.

## 네이티브 라이브러리와 대응 소스

| 항목 | 확보한 근거 | 남은 확인 |
| --- | --- | --- |
| ARM64 ELF 259개 | 실제 beta01의 모든 ELF를 Maven AAR, 보관 패키지 또는 로컬 빌드 출력과 SHA-256으로 연결했다. 앱 런처와 AndroidX Graphics Path는 NDK 스트리핑 후 최종 APK와 일치했다. | AAR과의 바이트 일치는 공급된 바이너리의 출처를 확인한다. 개별 라이브러리의 정확한 소스·패치·빌드 환경 확인은 별도다. |
| FFmpeg 7.1.1 | 공식 소스 SHA-256을 고정된 Termux 레시피와 대조했다. `de5f604`의 `7.1.1-6` 레시피와 패치 5개를 보존했다. 실제 실행 파일 문자열에서 NDK r28c·API 24, GPL/version3, x264·x265, `--disable-libfdk-aac` 옵션을 확인했다. | `7.1.1-6` 보관 바이너리를 가져오지 못했다. 레시피 후보에 대한 공개 대조 보고가 있으나, 이 작업의 APK와 직접 대조하지 못했다. FFmpeg 전이 라이브러리 중 120개 ELF 경로의 정확한 소스·패키지 리비전 연결과 결합 배포 범위 확인이 남았다. [Termux 레시피](https://github.com/termux/termux-packages/blob/de5f604e60ba4a9d0d989c8d56e0c307fe6e3a0c/packages/ffmpeg/build.sh) · [공개 출처 추적 이슈](https://github.com/yausername/youtubedl-android/issues/363) |
| x265·WebP·libc++ | x265 4.1, WebP·SharpYUV 1.6.0과 보강한 libc++를 포함한 7개 로컬 구성 파일이 APK와 일치했다. x265·WebP 원본, 고지, 기존 빌드·패키징 방법을 보존했다. | FFmpeg와 함께 배포하는 구성의 정확한 대응 소스 묶음과 고지 범위를 확정해야 한다. [FFmpeg 라이선스](https://ffmpeg.org/legal.html) |
| CPython·PyCryptodomex·Mutagen | ARM64 CPython ELF 78개가 보관 Termux `3.12.11-1`과 일치했다. 공식 Python 3.12.11 소스와 `tempfile.py`의 재패키징 차이를 보존했다. PyCryptodomex 3.23.0 및 Mutagen 1.47.0은 내장 소스에서 버전을 읽고 해당 소스·고지를 확보했다. | CPython과 PyCryptodomex 확장의 정확한 빌드·조립 절차, 추가 네이티브 의존성의 패치 및 리비전이 남았다. |
| QuickJS·CA·EJS | ELF 문자열에서 QuickJS `2025-04-26`을 확인했다. 별도 NDK 빌드의 ARM64 풀이 Pixel 6a에서 실행됐고 ELF LOAD 정렬은 모두 16KB다. CA 번들은 curl의 2025-09-09 공개 파일과 동일하다. APK의 EJS 0.8.0 번들 JS 2개는 PyPI wheel과 동일하다. | QuickJS의 업스트림 원래 빌드 플래그와 패치 여부, EJS 번들의 제3자 고지 전체를 확인해야 한다. 재빌드 시험판을 앱에 반영하지 않았다. |

공개 배포 전에 FFmpeg 결합 바이너리의 정확한 대응 소스와 배포 조건을 확인한다. QuickJS 별도 재빌드는 현재 도구로 구성 요소 하나를 재현할 수 있다는 증거이며, FFmpeg 전체 런타임 교체 검증이 남아 있다.

## Pixel 6a 안정성

| 시험 | 결과 |
| --- | --- |
| 앱 강제 종료 및 실제 재부팅 | 두 시험에서 음악 초안, 선택 커버, 태깅 대기 상태 및 보존 MP3의 검증값이 일치했다. 같은 조건의 전체 다운로드 큐 재개는 별도 시험 범위다. |
| PackageInstaller 취소 및 승인 | 버튼 ID와 APK 버전을 기록한 재시험에서 취소 시 11 유지, 승인 시 12 설치를 확인했다. 취소 첫 시도에서는 버전 유지 단언이 실패했고 재시험에서 재현되지 않았다. 격리 beta01과 설치 권한 상태를 복원했다. |
| Wi-Fi↔모바일 데이터 | Wi-Fi 해제 후 16초 동안 모바일 기본 경로가 형성되지 않았다. 모바일 전환과 작업 중 이어받기는 미검증이다. Wi-Fi 설정 복원과 기본 네트워크 재형성을 확인했다. |
| 화면 꺼짐 30분 | 이번 범위에서 제외했다. 전제 확인용 짧은 시도는 시작 시 이미 화면이 꺼져 있어 전송을 시작하지 않았다. |
| 저장 도중 ENOSPC, 업데이트 전송 중단, 전체 TalkBack | 6단계의 준비 시 공간 부족 및 TalkBack 메뉴 포커스 검증 기록을 유지한다. 이번 추가 항목은 미검증이다. |

## 보존 및 출시 판정

- `artifacts/stage61/elf-provenance.tsv`, `source-input-sha256.tsv`, `binary-metadata.txt`, `python-tempfile.diff`, `ejs-bundle-evidence.txt`, `upstream-notices/`와 기기 로그에 근거를 저장했다. 원본과 검증용 소스는 `sources/`에 보존했다.
- `artifacts/stage6/beta01-android-source.zip` SHA-256은 `541daf41051df7c2a91414ca8a22f86f7608cceb302fb07a177d017e2e0d216e`다. Pixel 6a에 설치된 alpha09와 beta01 APK는 보존 해시와 일치했고 이번 계측 패키지를 제거했다.
- **공개 배포 차단**은 FFmpeg·전이 라이브러리의 정확한 대응 소스와 배포 조건 확정, 안정성 잔여 확인, 정식 서명과 게시 승인이다. 16KB ARM64 런타임, Android 10, 추가 칩셋, 외장 SD 미검증은 GitHub 릴리스에 명시하는 후속 항목이다.
