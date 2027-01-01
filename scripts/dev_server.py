"""내 컴퓨터에서 화면과 API를 함께 띄운다. 배포에는 쓰지 않는다.

  python scripts/dev_server.py          .env 의 키로 실제 AI를 부른다
  python scripts/dev_server.py --fake   키 없이 미리 적어 둔 답으로 화면만 확인한다
"""

import asyncio
import json
import os
import sys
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


class Dev(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/lesson":
            return self.answer(b"")
        if any(part.startswith(".") for part in path.split("/")):
            return self.send_error(404)  # .env 같은 숨김 파일은 보내지 않는다.
        if not Path(self.translate_path(self.path)).exists():
            page = (ROOT / "404.html").read_bytes()  # 배포 환경처럼 안내 화면을 보낸다.
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            return self.wfile.write(page)
        return super().do_GET()

    def do_POST(self):
        if self.path != "/api/lesson":
            return self.send_error(404)
        length = int(self.headers.get("content-length") or 0)
        return self.answer(self.rfile.read(min(length, lesson.MAX_BODY_BYTES + 1)))

    def answer(self, body: bytes):
        headers = {name.lower(): value for name, value in self.headers.items()}
        status, data = asyncio.run(lesson.respond(self.command, headers, body, self.client_address[0]))
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == "__main__":
    if "--fake" in sys.argv:
        async def fake(_prompt):
            await asyncio.sleep(1)
            return json.dumps(FAKE, ensure_ascii=False)
        lesson.call_ai = fake
    port = int(os.getenv("PORT", "8000"))
    print(f"http://localhost:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Dev).serve_forever()
