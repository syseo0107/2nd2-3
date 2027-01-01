"""내 컴퓨터에서 화면과 API를 함께 띄운다. 배포에는 쓰지 않는다.

  python scripts/dev_server.py          .env 의 키로 실제 AI를 부른다
  python scripts/dev_server.py --fake   키 없이 미리 적어 둔 답으로 화면만 확인한다
"""

import json
import os
import sys
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "api"))

env_file = ROOT / ".env"
if env_file.exists():
    for row in env_file.read_text(encoding="utf-8").splitlines():
        name, sep, value = row.partition("=")
        if sep and not name.lstrip().startswith("#"):
            os.environ.setdefault(name.strip(), value.strip())

import lesson  # noqa: E402

FAKE = {
    "title": "[가짜 응답] 화면 확인용 수업안",
    "goal": "이 글은 AI가 쓴 것이 아니라 화면을 확인하려고 적어 둔 것입니다.",
    "materials": ["노트북", "메모지"],
    "blocks": [
        {"name": "열기", "minutes": 5, "activity": "확인용 문장입니다.", "say": "확인용 멘트입니다."},
        {"name": "보여 주기", "minutes": 8, "activity": "확인용 문장입니다.", "say": "확인용 멘트입니다."},
        {"name": "해 보기", "minutes": 12, "activity": "확인용 문장입니다.", "say": "확인용 멘트입니다."},
        {"name": "닫기", "minutes": 5, "activity": "확인용 문장입니다.", "say": "확인용 멘트입니다."},
    ],
    "question": "확인용 질문입니다.",
    "caution": "확인용 주의점입니다.",
}


class Dev(lesson.handler, SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        SimpleHTTPRequestHandler.__init__(self, *args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/lesson":
            return lesson.handler.do_GET(self)
        if any(part.startswith(".") for part in path.split("/")):
            return self.send_error(404)  # .env 같은 숨김 파일은 보내지 않는다.
        return SimpleHTTPRequestHandler.do_GET(self)

    def do_POST(self):
        if self.path == "/api/lesson":
            return lesson.handler.do_POST(self)
        return self.send_error(404)


if __name__ == "__main__":
    if "--fake" in sys.argv:
        def fake(_prompt):
            time.sleep(1)
            return json.dumps(FAKE, ensure_ascii=False)
        lesson.call_ai = fake
    port = int(os.getenv("PORT", "8000"))
    print(f"http://localhost:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Dev).serve_forever()
