# alpha10 Drawer 렌더링 비교

## 기준

- 설치용 alpha09 APK SHA-256은 `C3BE63169FDD96E08F1607D512EAEB9C6E170AAEBD1AB6F21F25B8B94B2BE2AF`이다. `android/artifacts/alpha09/alpha09-android-source.zip`에 당시 작업 소스를 보존했다.
- Pixel 6a 60Hz와 비디버그 `.motion` 빌드를 사용했다. 실제 사용자 데이터가 담긴 검증 앱과 실험 패키지는 별개다. 성능 측정과 화면 녹화는 별도 실행이다. 최초 열기는 프로세스 재시작 뒤 첫 Drawer 열기이며 휴대폰 재부팅 직후의 측정은 아니다.
- Compose 후보는 Drawer가 가리는 본문 영역의 그리기를 줄인다. Drawer가 이미 불투명하게 덮은 영역만 제외하며, 본문은 레이어에 유지한다.
- 공개 API 후보는 AndroidX DrawerLayout 1.2.0과 ActionBarDrawerToggle을 쓴다. 실험용 View 측정은 동일 DrawerLayout에 패키지 내부 위치 메서드를 호출하는 접점을 붙여 기존 Compose 진행률로 구동한다. 두 View 후보는 기존 헤더·메뉴·본문을 ComposeView에 배치한다. 이 코드는 격리된 실험 프로젝트에만 있다.
- alpha09에서 1672×941 헤더는 화면 구성 시 로드되고 `prepareToDraw()`도 시작된다. 아이콘 Drawable은 `remember`로 재사용한다. 아래 트레이스는 앱 첫 화면이 표시된 후 캡처했으므로 앱 시작 중 이미지 디코딩 비용은 포함하지 않는다.

## 트레이스 분석

- alpha09의 재연결 라이트 트레이스에서 앱 마감 지연 프레임이 최대 27.04ms였다. 기록 전체에서 `AndroidOwner:measureAndLayout` 최대 2.97ms, `dequeueBuffer` 최대 7.09ms, `syncFrameState` 최대 0.41ms를 확인했다. 각 최댓값은 개별 트레이스 구간이므로 서로 더하거나 전체 지연 원인으로 간주할 수 없다.
- Drawer 표식에 앞뒤 한 프레임을 포함한 기존 범위에서 앱 프레임 토큰을 중복 제거한다. 최초 열기는 반복 동작 집계에서 분리한다. SurfaceFlinger 분류는 DisplayFrame 토큰으로 확인하고, 표시 간격과 연속 지연 길이는 동작 경계를 넘겨 이어 붙이지 않는다.
- 프레임 시간 분포, 앱 마감 지연, SurfaceFlinger 지연, 표시 간격과 연속 지연 집계는 `android/artifacts/alpha10/`의 원본 및 JSON에 기록한다. [Perfetto FrameTimeline](https://perfetto.dev/docs/data-sources/frametimeline)

### alpha09 재측정 중 Drawer 구간의 스레드별 시간

| Perfetto 구간 | 라이트 P95 / 최대 (ms) | 다크 P95 / 최대 (ms) |
| --- | ---: | ---: |
| UI 스레드 재구성 | 1.88 / 14.61 | 1.97 / 13.17 |
| UI 스레드 측정·배치 | 0.15 / 7.22 | 0.15 / 2.67 |
| 렌더 스레드 버퍼 확보 | 3.48 / 15.05 | 3.52 / 5.72 |
| GPU 완료 대기 | 5.80 / 8.58 | 4.97 / 7.62 |
| 프레임 상태 동기화 | 0.20 / 0.35 | 0.20 / 1.44 |

GPU 완료 대기는 제출 이후 펜스가 완료될 때까지의 관측 구간이다. 이 값은 GPU 하드웨어의 실제 실행 시간이나 UI 구성 요소별 GPU 비용으로 환산할 수 없다. 스레드별 최대치도 서로 다른 프레임에서 나올 수 있다. SurfaceFlinger 지연은 별도로 FrameTimeline에서 분류했다.

### 공개 DrawerLayout 동작 검증

첫 실행 묶음에서 버튼 열기·닫기와 메뉴 표시를 확인했다. 공통 제스처 준비 동작 이후에는 두 테마 모두 정상적인 반복 Drawer 측정 구간을 얻지 못했다. 따라서 이 묶음의 빈 행은 미관측이다. 두 번째는 버튼 열기·닫기·반전만 측정했다. 공개 API 기준 빌드는 정상적으로 완주한 버튼 전환도 약 400ms가 걸려 alpha09의 300ms 열기와 250ms 닫기 조건에 맞지 않는다.
