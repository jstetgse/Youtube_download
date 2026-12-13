# 5.1단계 최종 검증

최종 채택 버전은 `1.0.0-alpha09`다. Pixel 6a에서 Classic Material의 라이트·다크 테마, 양방향 가로 화면, 헤더와 공식 DrawerArrowDrawable, 드래그, 연속 탭, 방향 반전과 뒤로가기를 확인했다. 기존 계측 회귀 테스트 24개가 통과했고 설치 전후 대기열·음악 초안·설정의 비교값이 일치했다. [alpha09 검증 기록](alpha09-drawer-motion.md)

| 보존 파일 | SHA-256 |
| --- | --- |
| `artifacts/alpha09/media-downloader-alpha09-arm64.apk` | `c3be63169fdd96e08f1607d512eaeb9c6e170aaebd1ab6f21f25b8b94b2be2af` |
| `artifacts/alpha09/alpha09-android-source.zip` | `a9a2f63a0cf29c0bae4e6d7c00cf1e26adca876df42c95c4ae9860facd499c45` |

보존 APK는 `Android Debug` 인증서로 서명된 검증판이다. v2 서명과 16KB ZIP 정렬을 확인했다. 매니페스트의 계측 선언과 DEX의 Drawer 실험 및 계측 러너 이름을 검사했다. Perfetto 원본 22개, 분석 JSON 22개, 화면 녹화 8개와 실험 소스는 `artifacts/alpha10/`에 있다. [alpha10 실험 기록](alpha10-drawer-rendering.md)

## 후속 성능 과제

alpha09의 반복 동작 드롭률은 라이트 3.20%, 다크 3.45%다. 라이트 최초 열기 프레임 시간 P95는 두 비교에서 44.49ms와 41.77ms였고 버튼 열기·닫기도 16.67ms 목표를 넘겼다. 후속 조사에서는 시작 직후와 반복 버튼 동작을 따로 측정하고 자동 전환과 드래그를 비교한다. 채택한 UI와 Drawer 구조는 6단계의 검증 기준으로 사용한다.
