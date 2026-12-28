# Media Downloader 2.0.0-alpha04

기준은 experimental/winui3의 2e937b7이다. 배포 폴더는 artifacts/2.0.0-alpha04/Release-x64이고 실행 파일은 MediaDownloader.WinUI.exe다. Windows x64 Debug 빌드 경고·오류 0건, Release 게시 성공. artifacts/Media-Downloader-WinUI-2.0.0-alpha04-x64.zip은 239,844,870 bytes이며 압축된 523개 파일의 SHA-256이 빌드 폴더와 모두 일치했다.

ZIP SHA-256 `4179c0fb3c3ec8fd6caf59e9c45cacea81826ec18a9414cae80b94f6cced7b51`

## Electron v1.2.1 이식 범위

| 비교한 소스 | WinUI 구현 및 차이 |
|---|---|
| tools.ts, media.ts | 단일 영상 ID 정규화, 플레이리스트 차단, yt-dlp 인자 배열 및 Deno, 스트림 재조회. Electron의 분석 캐시와 디스크 여유량 사전 계산은 미이식 |
| mp4.ts | 최고 가용 또는 실제 해상도, FPS·동적 범위·코덱 표시, MP4 원본 복사와 호환성 H.264/AAC CPU 경로. GPU와 Dolby Vision 예외 처리 동등성 미확인 |
| media.ts | MP3 목표 128/192/256/320 kbps, 파일명 지정과 예약명 처리, 충돌 시 번호 부여 |
| main.ts, queue.ts | 한 줄에 한 URL, 중복 ID 및 실패 분리, 공통 품질은 교집합, 개별 품질과 체크 선택. 기본 순차, 최대 4개, 다음 작업부터 중지, 취소·재시도·대기 제거. 대기열은 세션 단위이며 Electron의 영구 대기열 복구와 순서 이동은 미이식 |
| main.ts | WinUI 전용 history.json에 완료 기록 원자적 저장. 목록 검색, 파일·폴더 열기, URL 복사, 개별 및 전체 기록 삭제, 누락된 파일 표시. 품질은 요청값이며 최고 가용은 그대로 표시 |
| 화면 | Mica, NavigationView, 테마, 목록 가상화, PerMonitorV2 유지. 여러 링크 모드에서 등록 버튼 잘림을 발견해 스크롤 바깥에 고정 |

## 검증

artifacts/alpha04 아래에 light, dark, multiple, advanced, history, progress 원본 PNG 및 DPI JSON을 저장했다. 2560×1600 화면의 175%, 168 DPI, 일반 및 최대화 창에서 실제 앱을 실행했다. 별도 테스트 설정으로 NASA Goddard Earthrise를 분석하고 정상 링크, 동일 영상의 단축 주소, 잘못된 도메인을 함께 입력해 정상·중복·실패가 분리되는 것을 확인했다. 앱에서 같은 영상을 두 건 병렬 완료하고 재실행 후 기록 화면을 열었다. 최종 화면 수정 후 한 건을 다시 저장했다.

checks.log 및 parallel.log에서 URL 거부 4건, 상태와 진행률, 프로세스 종료, 스트림 분석, MP4 360p, MP3 192kbps, 다운로드 도중 취소와 임시 폴더 정리, 연결 실패 전달을 확인했다. 재시험에서 분석 5.73초, MP4 11.30초, MP3 10.39초였다. 동일 한글·이모지 파일명으로 원본 복사와 호환 변환 병렬 2건이 11.49초에 끝났다. 기록 저장·재조회·개별 삭제·전체 삭제 후 두 파일의 존재를 확인했다.

## 메모리 이상 조사

alpha03-validation/benchmark/alpha03-download.json 분석 5개 표본 평균 4211.19 MiB, 최대 5301.34 MiB. 당시 최대 표본에서 미디어 도구 합계는 101.72 MiB이고 나머지는 5199.62 MiB였다. 기존 AppMiB는 전체에서 미디어 도구만 뺀 값이었다. HashSet으로 PID 중복은 제거했지만 부모 PID 재사용 시 이전 프로세스의 자손까지 포함할 수 있고 CIM과 Get-Process의 시점이 달랐다. 당시 PID나 Private Bytes 기록이 없어 원인은 미해결이다.

수정한 벤치마크는 같은 CIM 스냅샷에서 생성 시각으로 부모·자식을 확인한다. sample-media.ps1은 PID, 부모, 생성 시각, WorkingSetSize와 PrivatePageCount를 기록한다. 실제 이번 측정에서도 yt-dlp가 종료된 뒤 PID 26728이 다음 앱에 재사용됐다. 이는 과거 이상값의 원인을 입증하지는 않는다.

active.json의 병렬 시험에서 프로세스 트리 최대 932.78 MiB, 앱 PID 2816 최대 WS/Private 239.22/138.68 MiB, 마지막 WS 238.21 MiB였다. 개별 yt-dlp 최대 94.32/79.53 MiB, Deno 253.99/247.27 MiB였다. FFmpeg와 FFprobe는 짧은 실행으로 이 표본에 잡히지 않았다. 분석 21표본 평균 360.54 MiB 및 CPU 1.98%, 다운로드 9표본 436.12 MiB 및 CPU 3.56%였다. 작업 후 자식은 종료됐지만 앱 WS는 초기 211.12 MiB보다 높았다. 화면 변경과 목록에 남은 작업도 포함한다. 분석 변경 시 썸네일 참조와 이전 행을 제거하며 작업별 토큰을 해제한다. 네이티브 이미지 캐시 회수와 장시간 누수 여부는 미확인이다.

## 동일 세션 성능

artifacts/alpha04/benchmark.json의 최초 측정에서는 alpha03 둘째 실행의 트리 WS 526.84 MiB와 루트 186.52 MiB가 달랐다. 백그라운드 회귀 검사와 시간이 겹친 초기 기록은 보존했다. 계측 수정 후 별도로 재측정한 final/benchmark.json에서는 매번 단일 프로세스였다. 시작은 창 제목 및 핸들 감지 기준이며 첫 렌더 완료 시간은 별도 측정하지 않았다.

| 각 5회 | alpha03 | alpha04 |
|---|---:|---:|
| 평균 시작 ms | 490.18 | 464.38 |
| 중앙값 ms | 460.40 | 462.80 |
| 최소~최대 ms | 450.10~620.50 | 451.00~481.50 |
| 평균 대기 WS MiB | 186.74 | 191.52 |
| 대기 CPU % | 0.00 | 0.00 |

대기 WS는 4.78 MiB 증가했다. 새 XAML 컨트롤과 기록 페이지도 시작 시 생성된다. 개별 컨트롤의 할당량은 미계측이다. 이전 기준 186.49 MiB 대비 2.70% 증가다. alpha03 첫 실행이 평균에 크게 영향을 주었고 중앙값 차이는 2.4ms다.

NASA 동일 URL을 버전별로 2회 조회했다. alpha03-repeat.json의 PID 12764에서 분석 19표본 평균 313.09 MiB / CPU 2.07%, 트리 최대 582.77 MiB, 종료 전 앱 223.33 MiB였다. alpha04-repeat.json의 PID 18024에서 분석 17표본 평균 315.33 MiB / CPU 2.35%, 트리 최대 557.79 MiB, 종료 전 앱 226.26 MiB였다. 두 버전 모두 기존의 4 GiB 초과 현상이 재현되지 않았다.

최종 Release의 1180×1250 좁은 창(narrow.png)에서 대기 취소 후 실패·취소 1건으로 전환되고 재시도 후 완료 1건으로 바뀌었다. EXE SHA-256은 `07D8B19487798DF479F61B3363C8FE52847B5A6C6CA979B73DBC447CE5955641`이다.

## 검증 한계

실제 영상은 1080p30 SDR까지 제공했다. 다운로드 권한이 확인된 4K60 HDR 원본이 없어 해당 출력과 FFprobe HDR 메타데이터 보존은 미검증이다. 같은 세션에서 두 버전의 다운로드 단계별 자원 사용량 직접 비교, 서로 다른 정상 영상의 일괄 처리, 대규모 기록과 목록 스크롤, 장시간 안정성, 네트워크 실패 직후 재시도, 3~4개 병렬 작업과 중지, 기록의 파일 실행 및 링크 복사, 별도 PC와 다중 DPI는 미검증이다. 테스트용 프로필은 MD_WINUI_TEST_PROFILE=1로 분리했다. GitHub Releases에는 게시하지 않았다.
