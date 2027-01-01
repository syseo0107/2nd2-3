import asyncio
import json
import sys
from pathlib import Path

import httpx2 as httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import lesson

GOOD = {"topic": "회의록 쓰기", "audience": "신입 사원", "minutes": 30, "style": "practice"}
ANSWER = {
    "title": "제목", "goal": "목표", "materials": ["종이"], "question": "질문", "caution": "주의",
    "blocks": [{"name": n, "minutes": m, "activity": "활동", "say": "말"} for n, m in (("가", 10), ("나", 10), ("다", 10))],
}


@pytest.fixture
def post(monkeypatch):
    lesson._recent.clear()

    async def fake(prompt):
        return json.dumps(ANSWER, ensure_ascii=False)

    monkeypatch.setattr(lesson, "call_ai", fake)

    def send(body, headers=None, method="POST"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        return asyncio.run(lesson.respond(method, {"host": "my.site", **(headers or {})}, raw, "1.1.1.1"))

    return send


def test_success(post):
    status, body = post(GOOD)
    assert status == 200
    assert body["lesson"]["title"] == "제목"


@pytest.mark.parametrize("change, code", [
    ({"topic": "  "}, "empty_topic"), ({"topic": None}, "empty_topic"), ({"audience": ""}, "empty_audience"),
    ({"topic": "가" * 301}, "long_topic"), ({"audience": "가" * 61}, "long_audience"),
    ({"minutes": 20}, "bad_minutes"), ({"minutes": "30"}, "bad_minutes"), ({"style": "x"}, "bad_style"), ({"style": []}, "bad_style"),
])
def test_bad_input(post, change, code):
    status, body = post({**GOOD, **change})
    assert (status, body["error"]["code"]) == (400, code)


def test_long_topic_at_limit(post):
    assert post({**GOOD, "topic": "가" * 300})[0] == 200


def test_broken_json_and_large_body(post):
    assert post(b"{")[0] == 400
    assert post(b"[]")[0] == 400
    assert post(b" " * 8001)[0] == 413


def test_other_site_is_blocked(post):
    assert post(GOOD, {"origin": "https://example.com"})[0] == 403
    assert post(GOOD, {"origin": "https://my.site"})[0] == 200


def test_get_is_rejected(post):
    assert post(b"", method="GET")[0] == 405


def test_rate_limit(post):
    codes = [post(GOOD)[0] for _ in range(lesson.RATE_LIMIT + 1)]
    assert codes == [200] * lesson.RATE_LIMIT + [429]
    lesson.check_rate("1.1.1.1", now=lesson._recent["1.1.1.1"][-1] + 61)


@pytest.mark.parametrize("values, total", [([5, 10, 10], 30), ([20, 20, 20], 30), ([1, 1, 58], 15), ([7, 7, 7], 15), ([1] * 8, 15)])
def test_fit_minutes(values, total):
    fitted = lesson.fit_minutes(values, total)
    assert sum(fitted) == total and min(fitted) >= 1


def test_answer_with_code_fence():
    assert lesson.parse_lesson(f"```json\n{json.dumps(ANSWER)}\n```", 45)["blocks"][0]["minutes"] == 15


@pytest.mark.parametrize("text", ["", "죄송합니다", "{broken", "{}", '{"title":"a","goal":"b","blocks":[]}'])
def test_bad_answer(text):
    with pytest.raises(lesson.RequestError) as err:
        lesson.parse_lesson(text, 30)
    assert err.value.status == 502


def test_refused():
    with pytest.raises(lesson.RequestError) as err:
        lesson.parse_lesson('{"refused": true}', 30)
    assert err.value.status == 422


def test_missing_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(lesson.RequestError) as err:
        asyncio.run(lesson.call_ai("x"))
    assert err.value.code == "no_key"


@pytest.mark.parametrize("upstream, status", [(401, 502), (429, 503), (500, 502), ("timeout", 504), ("connect", 502)])
def test_ai_failures(monkeypatch, upstream, status):
    """AI 서버가 실패할 때 사용자용 안내로 바뀌고, 내부 내용이 새지 않는지 본다."""
    def reply(request):
        if upstream == "timeout":
            raise lesson.anthropic.APITimeoutError(request)
        if upstream == "connect":
            raise lesson.anthropic.APIConnectionError(request=request)
        raise lesson.anthropic.APIStatusError(
            "secret-detail", response=httpx.Response(upstream, request=request), body=None)

    async def fail(self, **kwargs):
        reply(httpx.Request("POST", "https://example.com"))

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(
        "anthropic.resources.messages.AsyncMessages.create", fail)
    with pytest.raises(lesson.RequestError) as err:
        asyncio.run(lesson.call_ai("x"))
    assert err.value.status == status
    assert "secret-detail" not in err.value.message


def test_vercel_entry(post):
    """나뉘어 온 본문을 이어 읽고, 상태 코드와 JSON을 돌려주는지 본다."""
    raw = json.dumps(GOOD).encode()
    parts = [{"type": "http.request", "body": raw[:10], "more_body": True}, {"type": "http.request", "body": raw[10:]}]
    sent = []

    async def receive():
        return parts.pop(0)

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": "POST", "headers": [(b"Host", b"my.site"), (b"origin", b"https://my.site")]}
    asyncio.run(lesson.app(scope, receive, send))
    assert sent[0]["status"] == 200
    assert json.loads(sent[1]["body"])["lesson"]["title"] == "제목"
