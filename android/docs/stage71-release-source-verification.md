# 7.1단계 · Android 공개 배포용 대응 소스 검증

**판정은 비공개 `1.0.0-beta01` 유지 및 1.0.0 공개판 제작 보류다.** QuickJS 자체 빌드와 검증은 마쳤다. 기존 FFmpeg 및 전이 라이브러리의 실제 대응 소스 연결이 남아 있어 교체 후보는 검증용으로만 보존했다.

## APK에서 확인한 구성

| 구성 | 경로 수 | 확인한 근거와 남은 항목 |
| --- | ---: | --- |
| FFmpeg·FFprobe 및 FFmpeg 핵심 라이브러리 | 10 | 공식 FFmpeg 7.1.1 원본, Termux `7.1.1-6` 후보 레시피와 패치 5개 및 실제 APK의 구성 플래그를 확보했다. Termux 패키지 다운로드는 공식 CDN에서 HTTP 404, 보관 경로에서 HTTP 403이었으므로 공개 이슈의 바이트 일치 보고를 재현하지 못했다. |
| 전이 라이브러리 | 120 | FFmpeg 아카이브 98개, Python 아카이브 22개라는 경로 분류와 259개 전체의 실제 APK 해시를 다시 확인했다. 이 120개의 정확한 리비전·소스·패치 연결은 미완료다. libx264의 경우 Termux 레시피가 가리키는 `4613ac3` 공식 원본과 `COPYING`을 확보하고 원본 SHA-256을 대조했다. 이 원본과 APK 바이너리의 생산 연결은 미확정이다. |
| CPython | 78 | APK에서 추출한 바이너리 모두 보관된 `3.12.11-1` ARM64 `.deb`와 직접 바이트 일치했다. Python 3.12.11 소스와 `tempfile.py` 차이를 보존했다. 패키지의 생산 패치와 최종 아카이브 조립 과정은 추가 확인 대상이다. |
| PyCryptodomex | 40 | 3.23.0 소스와 고지를 확보했다. ARM64 확장 40개의 정확한 빌드·조립은 미확정이다. Mutagen 1.47.0은 소스와 고지를 별도로 보존했다. |
| x265, WebP·SharpYUV | 6 | 로컬 x265 4.1과 WebP 1.6.0 원본, 라이선스 및 NDK 빌드 스크립트를 기존 APK 해시 증거에 연결했다. x265 8비트·Main10 멀티라이브러리 Android 수정 사항을 빌드 스크립트로 보존했다. |
| Android NDK libc++ | 2 | FFmpeg 쪽 런타임의 로컬 NDK 배포본과 고지를 보존했다. Python 아카이브 쪽 런타임의 정확한 NDK 입력은 추가 확인 대상이다. |
| QuickJS | 1 | 기존 `2025-04-26` 바이너리의 공급 AAR은 확인했다. 기존 생산 플래그는 미확정이다. 같은 공개 소스에서 별도 ARM64 실행 파일을 빌드해 격리 APK에서 검증했다. |
| Graphics Path와 앱 런처 | 2 | Graphics Path AAR과 Kotlin 소스 아카이브, 앱 런처 C 소스와 NDK 빌드 명령을 보존했다. Graphics Path JNI 생산 소스 연결은 추가 확인 대상이다. |

ELF 밖에서는 Mozilla CA 번들의 공개 바이트와 MPL 2.0, yt-dlp `2026.11.23` 소스 태그 및 EJS `0.8.0` 소스와 고지를 확보했다. EJS의 포함된 JS 2개가 공식 wheel과 일치한다. 번들 구성의 원본 소스, 생성 절차와 포함 라이선스의 완전한 연결은 남아 있다. [Mozilla CA 번들 안내](https://curl.se/docs/caextract.html) · [공급 AAR 출처 추적](https://github.com/yausername/youtubedl-android/issues/363)

실제 FFmpeg는 `--enable-gpl`, `--enable-version3`, `--enable-shared`, x264와 x265를 사용한다. 앱은 `ProcessBuilder`와 자체 런처를 통해 FFmpeg·FFprobe를 실행하고, 명령 인수 및 표준 출력을 사용한다. 네이티브 런타임이 같은 APK에서 설치되므로 연동 방식과 패키징을 함께 고려해 GPL 대응 소스의 범위를 확정해야 한다. [FFmpeg 7.1 라이선스](https://ffmpeg.org/doxygen/7.1/md_LICENSE.html) · [GPLv3 제1조·제6조](https://opensource.org/license/gpl-3.0)

## 격리 빌드와 실기기 검증

- Windows NDK `28.2.13676358`과 API 29로 QuickJS `2025-04-26`을 서로 다른 빈 폴더에서 두 번 빌드해 동일한 SHA-256을 얻었다. Pixel 6a에서 같은 소스로 빌드한 qjsc로 REPL 바이트코드를 생성했다. 테스트 서명 APK의 페이로드를 대조한 결과 변경된 항목은 `libqjs.so` 1개였다. 이 작업 환경에는 FFmpeg 빌드 레시피를 실행할 Linux 배포판 또는 Docker가 구성되어 있지 않아 전이 라이브러리를 포함한 전체 FFmpeg 재빌드는 검증하지 못했다.
- Pixel 6a에서 동일 5초 640×360 합성 입력을 H.264·AAC MP4로 양쪽 각 3회 변환했다. 6개 출력 SHA-256이 모두 일치하고 전체 디코딩과 FFprobe 검사를 통과했다. ADB 호출을 포함한 시간 중앙값은 기준판 0.5364초, 시험판 0.4958초였다. FFmpeg·FFprobe와 전이 바이너리는 동일하므로 이 값은 QuickJS만 바뀐 상태에서 실시한 단일 픽스처 회귀 검사다.
- beta01 소스의 JVM 테스트 25개를 모두 통과했다. 고정 SHA-256의 공식 엔진 파일과 서명 픽스처로 오프라인 재검증했다. Pixel 6a의 기준판·후보 공통 계측은 각각 22개 통과, 7개 조건부 제외, 실패 0이었다. Room 이전, 대기열·HTTP 이어받기, 음악 태깅, HDR10·HLG, SDR 톤 매핑, MediaCodec·소프트웨어 대체, Drawer 및 서명 매니페스트 검증을 포함한다. 후보에서 별도로 실제 다운로드 진행률과 공식 엔진 업데이트·롤백이 통과했다. 장시간 다운로드와 추가 실기기 시험은 이 회차에서 수행하지 않았다.
- 기준 APK와 후보 APK의 `zipalign -c -P 16 4` 및 중첩 아카이브 포함 ARM64 ELF 259개 검사를 통과했다. Pixel 6a의 페이지 크기는 4096바이트였다. 16KB ARM64에서의 실제 실행은 미검증이다.

## 산출물과 출시 차단

- `artifacts/stage71/stage71-source-evidence.zip`은 **내부 검토용** 소스·패치·빌드 스크립트·고지 묶음이다. 각 항목의 SHA-256과 ZIP 무결성을 재검증했다. 기기 로그, APK, 서명 키와 비밀번호는 묶음에 포함하지 않았다. `elf-evidence.tsv`에 APK별 해시와 보관 패키지 직접 일치를, `source-status.tsv`에 경로별 소스 준비 상태를 기록했다.
- alpha09와 beta01 보존본의 해시를 대조했다. 검증용 APK는 기존 앱과 별도 패키지로 설치 후 제거했다. Room 스키마, 앱 코드와 Drawer에는 변경을 적용하지 않았고 Windows 브랜치의 비Android 경로는 `15634a7`과 차이가 없었다.
- 출시 차단은 FFmpeg·x264와 나머지 전이 라이브러리의 정확한 대응 소스, Python 확장 및 EJS·JNI 등의 잔여 연결, 결합 배포 범위 및 전체 고지 확정이다. 이 자료로 1.0.0의 공개 배포 조건을 충족했다고 판정할 수 없다. 정식 서명 키 생성, 공개키 설정, 정식 서명과 GitHub 게시는 별도 승인까지 보류한다.
