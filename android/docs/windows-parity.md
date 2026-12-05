# Windows v1.2.1 기능 대응표

| Windows 기능 | Android 구현 경로 | 단계 |
|---|---|---|
| YouTube·YouTube Music 링크, 영상 정보, 화질 선택 | Kotlin 링크 검증, yt-dlp 조회, Compose 다운로드 화면 | 1단계 |
| MP4 다운로드·병합, MP3 변환, 진행률·취소 | yt-dlp·QuickJS·FFmpeg, MediaStore Downloads 및 작업 공간 정리 | 1단계 |
| 여러 링크, 순서 변경, 정지·재시도 및 작업 복구 | Room, 사용자 재개, 알림과 Android 15 서비스 타임아웃 | 2단계 |
| 로컬 파일 변환, MP4 원본·호환 모드, HDR 유지·SDR 변환 | Android 파일 선택기, FFprobe·FFmpeg, MediaCodec과 소프트웨어 대체 경로 | 3단계 |
| MusicBrainz, 판본 선택, 태그, 앨범·사용자 커버, 영상 프레임, 크롭, 아티스트 사진 | 검색·캐시, Compose 편집, MP3 오디오 재인코딩 없이 태그 기록 | 4단계 |
| 기록, 설정, 테마, 저장 경로, 앱·엔진 업데이트 | Room·설정 저장, 영구 문서 URI 권한, Android 전용 릴리스와 엔진 롤백 | 5단계 |
| 정식 서명, 기기별 호환성, 설치 검증 | 정식 서명 APK, 16KB 런타임, 칩셋별 테스트 및 배포 기록 | 6단계 |

검증 APK 패키지 ID는 `io.github.jstetgse.mediadownloader.verification`입니다. 검증 APK에는 디버그 서명을 사용합니다. 정식 패키지와 서명 키는 별도로 관리하며, 키와 비밀번호는 Git에 포함하지 않습니다.
