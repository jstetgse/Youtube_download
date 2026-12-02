# Media Downloader

Railway에서 운영하는 개인용 미디어 작업실입니다. 유튜브 링크로 제목, 채널, 길이, 썸네일과 미리보기를 확인합니다. MP4와 MP3는 직접 업로드한 파일에서 생성합니다.

## 환경 변수

| 이름 | 값 |
| --- | --- |
| `APP_ORIGIN` | 접속 주소. Railway는 `https://서비스.up.railway.app`, 로컬 Docker는 `http://localhost:3000` |
| `APP_PASSWORD_HASH` | 아래 명령에서 얻은 비밀번호 해시 |
| `SESSION_SECRET` | 32자 이상의 임의 값 |
| `YOUTUBE_API_KEY` | YouTube Data API v3 키. 생략하면 업로드 변환을 계속 사용할 수 있음 |
| `MAX_UPLOAD_BYTES` | 최대 업로드 바이트. 기본 200000000 |
| `MAX_TEMP_BYTES` | 전체 작업 파일 바이트 예산. 기본 1000000000 |
| `CONVERSION_TIMEOUT_SECONDS` | 파일 검사와 변환의 합산 제한 시간. 기본 900 |
| `RESULT_TTL_SECONDS` | 변환 결과 보관 시간. 기본 3600 |
| `PORT` | HTTP 포트. Railway에서 주입하며 로컬 기본값은 3000 |

`scripts/password.mjs`는 표준 입력에서 비밀번호를 읽습니다. 로컬에서 `node scripts/password.mjs`를 실행해 12자 이상의 비밀번호를 입력하고 EOF를 보냅니다. PowerShell에서는 `Read-Host -MaskInput`으로 읽어 스크립트에 파이프로 전달할 수도 있습니다. 세션 키는 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`로 생성합니다.

## Docker에서 실행

`.env.example`을 `.env.local`로 복사한 후 환경 변수를 채웁니다. Docker 설치가 필요하며 최종 사용자는 브라우저로 접속합니다.

```sh
docker build -t media-downloader .
docker run --rm --env-file .env.local -p 127.0.0.1:3000:3000 media-downloader
```

브라우저에서 `http://localhost:3000`을 열어 로그인합니다. 개발 환경은 Node.js 24 및 PATH에 등록한 FFmpeg와 FFprobe에서 `npm ci`, `npm run dev`로 실행합니다.

## Railway 배포

1. GitHub의 `main` 브랜치에 프로젝트를 올립니다.
2. Railway에서 GitHub 저장소를 연결합니다. 루트 Dockerfile과 `railway.json`을 사용합니다.
3. 공개 도메인을 생성하고 Variables에 환경 변수를 추가합니다. `APP_ORIGIN`에는 공개 도메인의 HTTPS 주소를 끝 슬래시 없이 입력합니다.
4. 서비스 설정에서 복제본 1개와 복제본당 CPU 2 vCPU, RAM 2 GB로 설정합니다. 계속 접속할 수 있게 Serverless 절전 기능은 끕니다.
5. 배포 후 HTTPS 주소에서 로그인, 조회, 변환, 다운로드를 확인합니다. 이후 연결한 브랜치에 푸시하면 새 배포가 시작됩니다.

세션과 파일은 재시작이나 배포 때 초기화됩니다. 업로드는 4분 안에 끝나야 하며 변환은 별도 작업에서 실행됩니다. 브라우저의 서버 파일 삭제 옵션은 서버가 스트림 전송을 정상 종료했을 때 적용됩니다. 브라우저가 파일을 디스크에 저장했다는 확인은 HTTP 다운로드로 전달되지 않습니다.

### 운영 비용

Railway는 실제 CPU, RAM, 전송량을 기준으로 청구합니다. 예를 들어 한 달 평균 0.1 vCPU, 0.25 GB RAM, 외부 전송 5 GB라면 현재 공개 단가 기준 리소스 사용액은 약 $4.75입니다. Hobby 기본 구독료가 적용되는 경우 이 예의 월 청구액은 약 $5입니다. 실제 사용량을 Railway Metrics에서 확인해 계산하세요. [Railway 요금](https://docs.railway.com/pricing)

Workspace Usage에서 사용량 이메일 알림과 Compute 하드 한도를 정합니다. 하드 한도에 도달하면 해당 워크스페이스의 서비스가 중단됩니다. [Railway 비용 제어](https://docs.railway.com/pricing/cost-control)

## 구조와 검증

- `app/`에는 화면, 반응형 스타일과 HTTP API가 있습니다.
- `lib/`에는 환경 설정, 인증·요청 제한, 유튜브 조회, 변환과 임시 파일 관리가 있습니다.
- `scripts/`에는 비밀번호 해시 생성과 HTTP 기능 테스트가 있습니다.

```sh
npm ci
npm run typecheck
npm run build
```

기능 테스트는 FFmpeg를 사용할 수 있는 격리된 로컬 인스턴스에서 실행합니다. 서버의 `APP_ORIGIN`과 같은 주소를 `TEST_ORIGIN`에 설정하고 `TEST_PASSWORD`에 테스트용 비밀번호를 설정합니다. 테스트 세션은 실제 변환과 임시 파일 삭제를 수행합니다.

```sh
npm test
```
