# 4단계 음악 태그와 앨범 커버

## 기준과 구현

- Windows v1.2.1 기준은 `15634a7`이다. 3단계 Android 마일스톤 `f6ac5ca` 및 로컬 보존 APK의 SHA-256 `4202b7682223b7523a87044538a2671911c2c91a6a05709f14a8c5df3260fae0`을 확인했다.
- Windows의 MusicBrainz 제목·아티스트 정규화, 길이 ±5초, 음악 버전 비교, 공식 발매 판본 선택 규칙을 이식했다. 앱에서 조회를 직렬화하고 동일 요청의 JSON 결과를 캐시한다. 서버 요청 제한 및 일시적 연결 오류는 서버가 제시한 대기 시간을 존중한다. 곡별 저장과 검색 취소가 가능하다. [MusicBrainz API 요청 제한](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)
- 자동 태깅의 초기값은 꺼짐이다. 음악 검토 화면에서 곡별로 제목·아티스트·앨범·앨범 아티스트·연도·트랙·장르·작곡가를 확인하며, 확정한 곡만 입력 순서대로 등록한다. 초안과 확정 정보는 Room에 저장한다. Room v1과 v2 모두 v3으로 이행할 수 있다.
- 판본 앞표지, 사용자 이미지, 썸네일과 영상 프레임, 커버 제외를 지원한다. 썸네일과 프레임은 대체 사용 동의가 필요하다. Windows의 여백 검출 기준을 이식했고 원본·결과 비교, 수동 크롭과 중앙 정사각형 크롭을 제공한다. JPEG·PNG·WebP를 읽고 EXIF 방향을 적용한다. 비율을 유지하고 작은 이미지를 확대하지 않으며, 수정이 없고 크기 한도 안에 있는 JPEG·PNG는 원본 바이트를 사용한다. 투명 이미지의 인코딩은 PNG로 유지한다. [Cover Art Archive API](https://musicbrainz.org/doc/Cover_Art_Archive/API)
- MusicBrainz의 아티스트 관계를 이용해 Wikidata와 Wikimedia Commons에서 사진과 라이선스를 확인하고, 선택한 폴더에 사진과 출처를 함께 내보낸다.
- 확정한 커버 파일을 작업별로 복사하고 SHA-256으로 고정한다. ID3v2.3 태그를 별도 사본으로 기록하면서 원래 MPEG 바이트 및 Xing 정보를 보존한다. 입력·출력 오디오 영역의 스트리밍 SHA-256을 비교하고 기존 MediaStore 저장 절차를 이용한다. 실패 시 원본·커버를 보존한 채 결정 대기로 전환하므로 다음 작업이 실행된다. 사용자는 태깅 재시도, 태그 없이 원본 저장, 나중에 결정, 원본 삭제 중에서 선택할 수 있다.

## 검증 범위

- Windows 원본 테스트 7개 통과. 커버 검출 좌표, 메뉴에서 허용하는 썸네일 주소, 음악 매칭, 공급자 오류를 검사했다.
- Android JVM 테스트 14개와 Pixel 6a 계측 테스트 17개를 통과했다. 영상 프레임 대기 시간과 이미지 크기 제한을 보완한 보존 APK에서 음악·마이그레이션·대기열·로컬 변환 계측 테스트 16개를 재실행해 모두 통과했다. 동일 입력의 음악 매칭 및 커버 좌표, 다국어 MP3 태그, 중복 태그 방지, PNG 투명 커버, EXIF 회전, 수동 크롭, Room 마이그레이션과 기존 변환·HDR·대기열을 확인했다.
- Pixel 6a에서 태깅 오류를 실제 서비스에 유도했다. 다음 작업이 계속 실행됐고, 태깅 재시도와 태그 없이 원본 저장이 모두 성공했다. FFmpeg 압축 스트림 해시와 원본 내보내기 파일 바이트가 일치했다.
- Pixel 6a의 YouTube Music을 실제로 열어 합성 테스트 파일을 재생했다. 제목 `푸른 밤 · 星の歌 · 中文`, 다국어 아티스트명, 파란색 PNG 앨범 커버와 재생 완료 시간을 확인했다.
- 실제 YouTube Music 링크의 `Monkeys Spinning Monkeys`와 YouTube 링크의 `Glass Half`를 함께 조회했다. 두 곡이 개별 초안으로 표시됐고, 앱 강제 종료 후에도 작업 ID와 초안 내용이 일치했다. 모호한 음악 결과에는 앨범 판본을 자동 적용하지 않았다.
- 별도의 실기기 공급자 테스트에서 실제 MusicBrainz 후보의 1987년 캐나다 공식 발매판을 선택해, Cover Art Archive 전면 이미지 495×500의 바이트를 확인했다. 같은 아티스트의 Wikimedia Commons 사진과 라이선스 정보도 조회했다. [MusicBrainz 발매 정보](https://musicbrainz.org/release/58a1c084-332d-4012-86af-88b0cf8e47a7)
- 새로 다운로드한 공개 영상 `Elephants Dream`의 MP3 19,058,514바이트를 저장했다. 검토 때 확정한 1280×720 썸네일이 실제 ID3 커버 바이트와 일치했고, Android에서 최종 한국어 제목을 읽었다. [Blender의 영상과 라이선스](https://orange.blender.org/download/)
- `Glass Half`의 짧은 영상 구간 1,151,996바이트에서 JPEG 프레임 327,971바이트를 실제로 추출했다. 프레임 후보 비교는 제한 시간 내 순차 진행되며 중간에 취소할 수 있다.
- Pixel 6a를 ADB로 실제 재부팅했다. 재부팅 전후 같은 ID의 사용자 결정 대기 작업, 확정 태그와 커버, 원본 MP3의 오디오 SHA-256, 미등록 초안의 커버 SHA-256이 일치했다.
- `1.0.0-alpha04`의 ARM64 검증 APK는 `android/artifacts/stage4/media-downloader-stage4-arm64.apk`에 보존했다. 크기는 101,702,361바이트이고 SHA-256은 `17f9d4be675bfe83fb572806bcc07f8c1fd891e02b34dbbaa9b70a5d456283c7`다. APK v2 서명, 16KB ZIP 정렬, 번들 내부 ARM64 ELF 259개의 16KB 정렬을 검증했다.
- 아티스트 사진의 실제 사용자 지정 폴더 내보내기와 영상 프레임을 확정해 MP3에 삽입하는 전체 UI 경로는 별도 실기기 확인 대상으로 남겼다. 16KB ARM64 런타임, 실제 저장 공간 고갈 및 서버별 부분 다운로드 이어받기도 별도로 추적한다. HDR10+·Dolby Vision의 동적 메타데이터 보존은 미지원이다.

## 실기기 테스트 재현

`android` 디렉터리에서 [빌드 환경 설정](../README.md)을 마친 뒤 앱 APK와 테스트 APK를 설치한다. 일반 계측 테스트는 `MusicIntegrationTest`, `MusicServiceTest`, `ConversionMigrationTest`, `QueueIntegrationTest`, `LocalConversionIntegrationTest`를 실행한다.

- 공식 판본과 커버 실제 조회는 `MusicProviderTest`에 `-e musicProvider live`를 추가한다.
- 실제 영상 프레임 추출은 `MusicProviderTest#extractsBoundedRemoteVideoFrame`에 `-e musicFrames live`를 추가한다.
- 다운로드부터 태그 저장까지 실제 검증하려면 `MusicServiceTest#downloadsCreativeCommonsSourceWithConfirmedThumbnail`에 `-e musicDownload live`를 추가한다. 일시정지 상태라면 앱에서 **대기열 재개**를 누른다.
- 기기 재시작 검증은 `MusicRebootTest`에 `-e musicReboot prepare`를 전달해 샘플을 준비하고, ADB 재부팅 후 `-e musicReboot verify`로 검증한다.
