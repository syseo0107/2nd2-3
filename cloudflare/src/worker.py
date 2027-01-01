"""Cloudflare Workers 입구. /api/ 로 시작하는 요청만 여기로 온다. 화면 파일은 Cloudflare가 바로 보낸다.

Worker에 등록된 환경 변수를 os.environ 으로 옮긴 뒤 api/lesson.py 의 respond() 에 넘긴다.
lesson.py 는 배포할 때 build.sh 가 이 폴더로 복사한다.
"""

import json
import os
from urllib.parse import urlsplit

from workers import Response, WorkerEntrypoint

import lesson

ENV_NAMES = ("ANTHROPIC_API_KEY", "AI_BASE_URL", "AI_MODEL")


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        for name in ENV_NAMES:
            value = getattr(self.env, name, None)
            if isinstance(value, str) and value:
                os.environ[name] = value

        url = urlsplit(request.url)
        if url.path != "/api/lesson":
            status, data = 404, {"error": {"code": "not_found", "message": "없는 주소예요."}}
        else:
            headers = {"host": url.netloc, "origin": request.headers.get("origin")}
            body = (await request.text()).encode("utf-8") if request.method == "POST" else b""
            ip = request.headers.get("cf-connecting-ip") or "unknown"
            status, data = await lesson.respond(request.method, headers, body, ip)
        return Response(
            json.dumps(data, ensure_ascii=False),
            status=status,
            headers={"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"},
        )
