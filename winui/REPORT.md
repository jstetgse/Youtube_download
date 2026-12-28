# Media Downloader 2.0.0-alpha03 — Fluent UI 검증 보고서

기준 커밋 `651d4b8`, 브랜치 `experimental/winui3`, Windows x64. Electron 및 Android 소스와 alpha01·alpha02 배포본을 보존했다. 이번 변경은 WinUI 화면 구성과 표시 상태에 한정했다. MediaService, DPI 매니페스트 및 기존 미디어 엔진은 변경하지 않았다.

## 구현

- 새 다운로드와 대기열을 하나의 관리자 페이지에 통합했다. URL, 분석, 썸네일, 형식, 품질, 저장 폴더, 추가·시작 버튼을 같은 화면에 배치했다.
- 전체·진행 중·대기·완료·실패/취소 필터 및 실시간 개수, 빈 상태, 작업별 취소·폴더 열기 버튼을 제공한다. 썸네일과 분석 결과의 제목·채널, 선택 품질, 단계, 진행률, 속도 및 ETA를 표시한다.
- WinUI ListView의 기본 가상화 패널 및 독립적인 목록 스크롤을 사용한다. 상태 변경 시 필터를 갱신하고 진행률 이벤트에서는 목록 전체를 재구축하지 않는다. 완료는 녹색 막대와 100%로 표시한다.
- 최대 1320 DIP 콘텐츠 너비와 중앙 정렬, 좁은 창에서 폴더 컨트롤 재배치 및 NavigationView 자동 접기를 적용했다. Mica, 네이티브 컨트롤, 브랜드 포인트 색상, 라이트·다크·시스템 테마를 유지했다.

## 빌드 및 실제 화면

Debug/Release x64 최종 빌드 모두 경고 0개, 오류 0개. Release 실행 파일에서 추출한 매니페스트와 실행 중 DPI 진단을 확인했다. 2560×1600, 175% 화면에서 프로세스/창/스레드 PerMonitorV2, WindowDpi 168, XamlRoot 1.75, 루트 Scale (1,1,1), ElementRasterizationScale 1, LayoutRounding true, MicaBackdrop을 관측했다.

| 실제 검사 | 결과 |
|---|---|
| 시스템 테마(라이트) / 다크 | 통과. 원본 PNG 보관 |
| 일반 창 | 1730×1250, 분석 및 다운로드 조작 확인 |
| 최대화 | 2560×1516, 목록 2건 및 완료 상태 확인 |
| 좁은 창 | 1280×1516, 자동 접힘, 폴더 재배치 및 버튼 조작 확인 |
| 다운로드 등록·시작·실시간 목록 | 실제 영상 분석, 대기 등록, 대기열 시작 및 즉시 시작 확인 |
| 상태 필터 | 진행 중에는 진행 항목만, 완료 후 빈 화면, 완료 2건, 대기 1건 및 취소 1건 확인 |
| 완료 상태 | 두 파일이 서로 다른 이름으로 저장되고 녹색 막대와 100% 표시 확인 |

원본 PNG와 DPI JSON은 `artifacts/alpha03-validation/`에 저장했다: `alpha03-light.png`, `alpha03-dark.png`, `alpha03-analysis.png`, `alpha03-progress.png`, `alpha03-active-filter.png`, `alpha03-maximized.png`, `alpha03-narrow.png`. XAML 실행 로그는 `alpha03-final-xaml.jsonl`, EXE 매니페스트는 `alpha03.manifest.xml`이다. 테스트 중 변경한 저장 폴더와 테마는 Downloads 및 시스템 설정으로 복원했다. 디스플레이 설정은 변경하지 않았다.

## 성능 측정

같은 PC와 175% 배율, Release 빌드에서 각각 5회 시작했다. 시작은 주 창 핸들과 제목 감지 기준이다. 대기 Working Set은 프로세스 트리 합계다. CPU는 논리 프로세서 전체에 대한 비율이며 짧은 측정 구간에서 0.00%가 관측되었다.

| 지표 | alpha02 (동일 세션) | alpha03 | 변화 |
|---|---:|---:|---:|
| 시작 평균 | 478.42 ms | 467.04 ms | -2.38% |
| 시작 중앙값 | 466.00 ms | 464.50 ms | -0.32% |
| 시작 최소 / 최대 | 432.90 / 559.10 ms | 442.80 / 501.10 ms | 범위 축소 |
| 대기 메모리 평균 | 190.06 MiB | 186.49 MiB | -1.88% |
| 대기 메모리 중앙값 | 190.20 MiB | 186.66 MiB | -1.86% |
| 대기 메모리 최소 / 최대 | 189.48 / 190.30 MiB | 186.15 / 186.75 MiB | 감소 |
| 대기 CPU 평균 | 0.00% | 0.00% | 측정 구간 기준 동일 |

이전 보고서의 alpha02 기준 192.67 MiB 대비 alpha03 186.49 MiB는 3.21% 낮다. 이전 Electron 430.67 MiB 대비 약 56.7% 낮다. 이전 측정 세션과 비교한 값은 참고값이다.

실제 영상 조회의 첫 샘플링 9개 평균은 296.04 MiB, CPU 2.63%였다. 실제 다운로드의 별도 8개 샘플 평균은 356.32 MiB, CPU 2.70%였다. 이전 alpha02 보고서의 조회 353.53 MiB 및 다운로드 381.56 MiB와 비교할 수 있으나 서로 다른 실행 세션 및 창 상태이므로 개선율을 확정하지 않는다. 두 번째 샘플링의 분석 구간은 4211.19 MiB라는 비정상적으로 큰 값이 포함되어 있어 비교에서 제외하고 원본을 보존했다. 원시 데이터는 `artifacts/alpha03-validation/benchmark/`의 JSON 파일에 있다.

## 기능 회귀

`MediaChecks` 실제 네트워크 테스트에서 NASA Goddard의 Earthrise 영상(55초, NASA 공개 자료)을 사용했다. 검사 결과는 `media-regression.log`에 보관했다.

- 상태·진행률 일치, 외부 호스트·사용자정보 사칭 URL·플레이리스트·file URL 거부 통과.
- yt-dlp, FFmpeg, FFprobe, Deno 실행 및 프로세스 취소 통과.
- 실제 영상 분석 4.56초, 지원 품질 1080/720/360/144 확인.
- MP4 360p 생성 9.46초, 1,606,863 bytes. MP3 192kbps 생성 8.71초, 1,318,509 bytes.
- 실제 다운로드 취소 및 임시 디렉터리 정리, 네트워크 오류 전달 통과.
- 실제 WinUI에서 최고 가용 MP4 다운로드 두 건 및 대기 작업 취소 확인.

## 배포 파일

| 파일 | 값 |
|---|---|
| 실행 위치 | `artifacts/2.0.0-alpha03/Release-x64/MediaDownloader.WinUI.exe` |
| EXE SHA-256 | `9A94C004DA84FA7E3AE04905CD6C1D6BE17395F057AC8F31EB4586D43DDD10C7` |
| ZIP | `artifacts/Media-Downloader-WinUI-2.0.0-alpha03-x64.zip` |
| ZIP 크기 | 239,830,485 bytes (228.72 MiB) |
| ZIP SHA-256 | `F5402859DFB0A08AB008E716BA5C5B9C50CD2AD7AC15352A82684198CFE82BE6` |
| ZIP 검증 | 523개 파일 항목별 SHA-256과 Release 폴더 비교 모두 일치 |

압축 해제 후 `MediaDownloader.WinUI.exe` 실행. 포함된 실행 도구와 WinUI 런타임은 Release에서 실제 확인했다. GitHub Releases는 게시하지 않았다.

## 미검증 및 제한

100% 최대화의 실제 캡처, 다른 DPI·다중 모니터·별도 Windows PC, 극단적인 좁은 창, 대규모 목록의 장시간 스크롤/프레임 시간 계측, GPU 사용량 정량 분석, 4K60 HDR 다운로드, ZIP을 별도 PC에서 풀고 실행하는 검증은 남았다. 장시간 스트레스나 메모리 누수 검증은 이번 결과로 단정할 수 없다. 이번 범위에서 파일 변환, 태깅, 다중 URL, 영구 기록, 업데이트 및 설치기를 이식하지 않았다.
