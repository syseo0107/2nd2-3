# 막간수업

주제, 대상, 시간을 적으면 분 단위 수업안을 만들어 주는 AI 웹 서비스입니다.

- 배포 URL: https://2nd2-3.vercel.app
- 추가 배포: https://2nd2-3.uxdbea.com (Cloudflare Workers)
- 기획: [서비스기획서.md](서비스기획서.md)
- 설계: [IA](docs/막간수업_IA.xlsx), [정책 설계](docs/막간수업_정책설계.xlsx), [화면설계서(Figma)](https://www.figma.com/design/nqWE5YROZi5FhjX07li1fb)
- 예시 결과: [화면](https://2nd2-3.vercel.app/make.html#sample), [PDF](docs/예시결과.pdf)
- 증빙: [스크린샷](docs/screenshots/), [AI 코딩 도구 사용 과정](docs/AI도구사용기록.md)
- 동작 원리: [docs/동작설명.md](docs/동작설명.md)

## 기술 스택

| 구분 | 사용한 것 |
|---|---|
| 화면 | HTML, CSS, JavaScript (프레임워크 없음) |
| 서버 | Vercel Serverless Functions, Python 3.13 |
| AI | Claude (`anthropic` 라이브러리, Codyssey가 제공하는 API 주소) |
| 로그인과 저장 | Google 로그인, Cloudflare Workers(Python)와 D1 |
| 배포 | GitHub와 연동한 Vercel (추가로 Cloudflare Workers) |

## 폴더 구조

```
index.html  make.html  saved.html  guide.html  404.html   화면
css/  js/  images/                              화면에서 쓰는 파일
api/lesson.py                                   서버 코드 (POST /api/lesson)
requirements.txt                                서버에 필요한 패키지
vercel.json                                     Vercel 함수 실행 시간 설정
cloudflare/                                     Cloudflare 배포 설정과 입구
cloudflare/src/account.py                       로그인과 보관함 서버 코드 (/api/account/...)
cloudflare/schema.sql                           로그인 정보와 수업안을 두는 표
scripts/dev_server.py                           내 컴퓨터에서 실행할 때만 사용
tests/                                          서버 테스트
```

수업안 PDF는 브라우저에서 만듭니다(`js/pdf.js`). PDF에 쓰는 글꼴 Paperlogy와 Pretendard는 처음 저장할 때 jsDelivr에서 받습니다.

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
pip install pytest cryptography
python -m pytest -q
```

## 배포

### Vercel (제출 주소)

1. [Vercel 새 프로젝트](https://vercel.com/new)에서 이 저장소를 Import 합니다.
2. Application Preset은 `Other`, 나머지는 기본값으로 둡니다.
3. Settings > Environment Variables에 `ANTHROPIC_API_KEY` 를 넣습니다. 배포한 뒤에 넣었다면 다시 배포해야 반영됩니다.
4. 이후에는 `main` 에 푸시할 때마다 다시 배포됩니다.

`api/lesson.py` 는 Vercel Serverless Function(Python)으로 실행되어 `/api/lesson` 주소가 됩니다.

### Cloudflare (추가 배포)

같은 코드를 Cloudflare Workers에도 배포했습니다. 설정은 `cloudflare/` 에 있습니다. Worker의 Variables and Secrets에 `ANTHROPIC_API_KEY` 를 Secret으로 넣습니다.

## 로그인과 보관함

로그인하지 않으면 수업안은 브라우저(localStorage)에 저장됩니다. 구글로 로그인하면 계정에 저장되어 다른 기기에서도 보고, 고치고, 지울 수 있습니다.

- 두 주소의 로그인과 보관함은 Cloudflare Worker 한 곳에서 처리합니다. Vercel은 `/api/account/` 요청을 그쪽으로 넘깁니다(`vercel.json` 의 `rewrites`).
- 구글 클라이언트 ID는 비밀 값이 아니어서 `cloudflare/wrangler.jsonc` 의 `GOOGLE_CLIENT_ID` 에 적습니다. 비어 있으면 로그인 버튼이 나오지 않습니다. 클라이언트 보안 비밀번호는 쓰지 않습니다.
- 구글이 준 토큰은 서버에서 서명, 발급 대상, 만료를 확인합니다. 로그인 상태는 자바스크립트로 읽을 수 없는 쿠키(HttpOnly)에 30일 동안 둡니다.
- 서버에는 수업안, 이름, 구글 사용자 번호만 저장합니다. 이메일은 저장하지 않습니다.

## 호출 비용을 줄이는 장치

- 입력 길이 제한, AI 답변 길이 제한(2,000토큰), 자동 재시도 없음
- 같은 IP에서 1분에 6번까지. 서버 함수가 여러 개로 늘어나면 따로 세므로 완전한 차단은 아닙니다.
- 다른 사이트의 화면에서 보낸 요청은 거절
