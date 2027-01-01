# 막간수업

주제, 대상, 시간을 적으면 분 단위 수업안을 만들어 주는 AI 웹 서비스입니다.

- 배포 URL: https://2nd2-3.uxdbea.com
- 기획: [서비스기획서.md](서비스기획서.md)
- 증빙: [스크린샷](docs/screenshots/), [AI 코딩 도구 사용 과정](docs/AI도구사용기록.md)
- 동작 원리: [docs/동작설명.md](docs/동작설명.md)

## 기술 스택

| 구분 | 사용한 것 |
|---|---|
| 화면 | HTML, CSS, JavaScript (프레임워크 없음) |
| 서버 | Cloudflare Workers, Python 3.13 |
| AI | Claude (`anthropic` 라이브러리, Codyssey가 제공하는 API 주소) |
| 배포 | GitHub와 연동한 Cloudflare Workers Builds |

## 폴더 구조

```
index.html  make.html  saved.html  guide.html   화면
css/  js/  images/                              화면에서 쓰는 파일
api/lesson.py                                   서버 코드 (POST /api/lesson)
requirements.txt                                서버에 필요한 패키지
cloudflare/                                     배포 설정과 Worker 입구
scripts/dev_server.py                           내 컴퓨터에서 실행할 때만 사용
tests/                                          서버 테스트
```

## 환경 변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `ANTHROPIC_API_KEY` | 예 | Codyssey에서 받은 Anthropic 방식 키 |
| `AI_BASE_URL` | 아니요 | 기본값 `https://copa.codyssey.kr` |
| `AI_MODEL` | 아니요 | 기본값 `claude-haiku-4` |

Anthropic 공식 키를 쓰려면 `AI_BASE_URL` 을 `https://api.anthropic.com` 으로, `AI_MODEL` 을 공식 모델 이름으로 바꿉니다.

키는 코드, README, 스크린샷에 적지 않습니다. 유출이 의심되면 키를 먼저 폐기하고 새로 발급한 뒤, 커밋에 남은 키도 이력에서 지웁니다.

## 내 컴퓨터에서 실행

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # .env 를 열어 키를 넣습니다
python scripts/dev_server.py  # http://localhost:8000
```

키 없이 화면만 볼 때는 `python scripts/dev_server.py --fake` 를 씁니다. 이때 나오는 수업안은 AI가 쓴 것이 아닙니다.

테스트:

```bash
pip install pytest
python -m pytest -q
```

## Cloudflare에 배포

1. Cloudflare 대시보드에서 Worker `2nd2-3` 을 이 저장소와 연결합니다. Root directory는 `cloudflare`, Deploy command는 `npx wrangler deploy` 입니다.
2. Worker의 Settings > Variables and Secrets에 `ANTHROPIC_API_KEY` 를 Secret으로 넣습니다.
3. 이후에는 `main` 에 푸시할 때마다 다시 배포됩니다. 문서와 테스트만 바꾼 푸시는 배포하지 않습니다.

화면과 서버가 같은 Worker에 있습니다. `/api/` 로 시작하는 요청은 Python 서버가 받고, 나머지는 화면 파일을 보냅니다.

## 미션 조건과 다른 점

미션은 Vercel과 Vercel Serverless Functions(Python)를 쓰라고 합니다. 이 프로젝트는 Cloudflare Workers(Python)에 배포했습니다. 화면에서 `fetch('/api/...')` 로 Python 서버를 부르고, 키를 서버의 환경 변수에 두는 구조는 같습니다.

## 호출 비용을 줄이는 장치

- 입력 길이 제한, AI 답변 길이 제한(2,000토큰), 자동 재시도 없음
- 같은 IP에서 1분에 6번까지. Worker가 여러 개로 늘어나면 따로 세므로 완전한 차단은 아닙니다.
- 다른 사이트의 화면에서 보낸 요청은 거절
