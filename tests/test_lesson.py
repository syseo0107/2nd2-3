import json
import sys
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer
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
    monkeypatch.setattr(lesson, "call_ai", lambda prompt: json.dumps(ANSWER, ensure_ascii=False))
    server = HTTPServer(("127.0.0.1", 0), lesson.handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def send(body, headers=None):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/api/lesson", raw, headers or {})
        try:
            with opener.open(req) as res:
                return res.status, json.load(res)
        except urllib.error.HTTPError as err:
            return err.code, json.load(err)

    yield send
    server.shutdown()
    server.server_close()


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
    assert post(GOOD, {"Origin": "https://example.com"})[0] == 403


def test_rate_limit(post):
    codes = [post(GOOD)[0] for _ in range(lesson.RATE_LIMIT + 1)]
    assert codes == [200] * lesson.RATE_LIMIT + [429]
    lesson.check_rate("127.0.0.1", now=lesson._recent["127.0.0.1"][-1] + 61)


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
        lesson.call_ai("x")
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

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(
        "anthropic.resources.messages.Messages.create",
        lambda self, **kw: reply(httpx.Request("POST", "https://example.com")))
    with pytest.raises(lesson.RequestError) as err:
        lesson.call_ai("x")
    assert err.value.status == status
    assert "secret-detail" not in err.value.message
