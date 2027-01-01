"""Cloudflare Workers 입구. /api/ 로 시작하는 요청만 여기로 온다. 화면 파일은 Cloudflare가 바로 보낸다.

/api/lesson 은 api/lesson.py 로, /api/account/... 는 account.py 로 넘긴다.
Worker에 등록된 환경 변수는 os.environ 으로 옮긴다. lesson.py 는 배포할 때 build.sh 가 이 폴더로 복사한다.
"""

import json
import os
from urllib.parse import urlsplit

from workers import Response, WorkerEntrypoint, fetch

import account
import lesson

ENV_NAMES = ("ANTHROPIC_API_KEY", "AI_BASE_URL", "AI_MODEL")

CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"


async def get_certs():
    response = await fetch(CERTS_URL)
    return json.loads(await response.text())


def d1(binding):
    async def db(sql, *values):
        statement = binding.prepare(sql)
        result = await (statement.bind(*values) if values else statement).all()
        rows = result.results
        return rows.to_py() if hasattr(rows, "to_py") else list(rows)
    return db


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        for name in ENV_NAMES:
            value = getattr(self.env, name, None)
            if isinstance(value, str) and value:
                os.environ[name] = value

        url = urlsplit(request.url)
        headers = {name: request.headers.get(name) for name in ("origin", "cookie")} | {"host": url.netloc}
        body = (await request.text()).encode("utf-8") if request.method in ("POST", "PUT") else b""
        extra = {}
        if url.path == "/api/lesson":
            ip = request.headers.get("cf-connecting-ip") or "unknown"
            status, data = await lesson.respond(request.method, headers, body, ip)
        elif url.path.startswith("/api/account/"):
            status, data, extra = await account.respond(
                request.method, url.path.removeprefix("/api/account/"), headers, body,
                d1(self.env.DB), getattr(self.env, "GOOGLE_CLIENT_ID", None) or "", get_certs)
        else:
            status, data = 404, {"error": {"code": "not_found", "message": "없는 주소입니다."}}
        return Response(
            json.dumps(data, ensure_ascii=False),
            status=status,
            headers={"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", **extra},
        )
