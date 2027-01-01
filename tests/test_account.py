import asyncio
import base64
import json
import sqlite3
import sys
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "api"), str(ROOT / "cloudflare" / "src")]
import account

NOW = 1_800_000_000
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
SITE = {"host": "2nd2-3.uxdbea.com", "origin": "https://2nd2-3.vercel.app"}
ITEM = {
    "savedAt": "2027-01-01T04:00:00.000Z",
    "lesson": {"title": "제목", "goal": "목표", "materials": ["종이"], "question": "", "caution": "",
               "blocks": [{"name": "가", "minutes": 30, "activity": "활동", "say": ""}]},
    "req": {"topic": "주제", "audience": "대상", "minutes": 30, "style": "practice"},
}


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def number(value: int) -> str:
    return b64(value.to_bytes((value.bit_length() + 7) // 8, "big"))


def token(key=KEY, alg="RS256", kid="k1", **changes) -> str:
    claims = {"iss": "https://accounts.google.com", "aud": "my-client", "sub": "u1", "name": "가나", "exp": NOW + 60, **changes}
    head = f'{b64(json.dumps({"alg": alg, "kid": kid}).encode())}.{b64(json.dumps(claims).encode())}'
    return f"{head}.{b64(key.sign(head.encode(), padding.PKCS1v15(), hashes.SHA256()))}"


async def get_certs():
    public = KEY.public_key().public_numbers()
    return {"keys": [{"kty": "RSA", "kid": "k1", "n": number(public.n), "e": number(public.e)}]}


@pytest.fixture
def call():
    account._certs.update(keys={}, until=0.0)
    connection = sqlite3.connect(":memory:", isolation_level=None)
    connection.row_factory = sqlite3.Row
    connection.executescript((ROOT / "cloudflare" / "schema.sql").read_text(encoding="utf-8"))

    async def db(sql, *values):
        return [dict(row) for row in connection.execute(sql, values).fetchall()]

    def send(method, path, body=None, cookie="", now=NOW, client_id="my-client", **headers):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        return asyncio.run(account.respond(method, path, {**SITE, "cookie": cookie, **headers}, raw, db, client_id, get_certs, now))

    send.connection = connection
    return send


def login(call, **claims) -> str:
    status, _, extra = call("POST", "login", {"credential": token(**claims)})
    assert status == 200
    return extra["Set-Cookie"].split(";")[0]


def test_login_and_logout(call):
    assert call("GET", "me")[1] == {"clientId": "my-client", "user": None}
    status, body, extra = call("POST", "login", {"credential": token()})
    assert (status, body) == (200, {"user": {"name": "가나"}})
    for part in ("HttpOnly", "Secure", "SameSite=Lax", "Path=/"):
        assert part in extra["Set-Cookie"]
    cookie = extra["Set-Cookie"].split(";")[0]
    assert cookie.split("=", 1)[1] not in str([tuple(r) for r in call.connection.execute("SELECT * FROM sessions")])
    assert call("GET", "me", cookie=cookie)[1]["user"] == {"name": "가나"}
    assert "Max-Age=0" in call("POST", "logout", cookie=cookie)[2]["Set-Cookie"]
    assert call("GET", "me", cookie=cookie)[1]["user"] is None


@pytest.mark.parametrize("credential", [
    token(aud="other-client"), token(iss="https://evil.example"), token(exp=NOW), token(key=OTHER_KEY),
    token(alg="none"), token(alg="HS256"), token(kid="unknown"), token(sub=""), token(sub=None),
    token()[:-8] + "AAAAAAAA", "a.b.c", "", None, 3,
])
def test_bad_credential(call, credential):
    status, body, extra = call("POST", "login", {"credential": credential})
    assert (status, body["error"]["code"], extra) == (401, "bad_login", {})


def test_changed_claims_are_rejected(call):
    head, _, signature = token().split(".")
    payload = token(sub="u2").split(".")[1]
    assert call("POST", "login", {"credential": f"{head}.{payload}.{signature}"})[0] == 401


def test_session_expires(call):
    cookie = login(call)
    assert call("GET", "lessons", cookie=cookie, now=NOW + account.SESSION_SECONDS + 1)[0] == 401


def test_save_edit_delete(call):
    cookie = login(call)
    assert call("PUT", "lessons/1", ITEM, cookie)[0] == 200
    edited = {**ITEM, "lesson": {**ITEM["lesson"], "title": "고친 제목"}}
    assert call("PUT", "lessons/1", edited, cookie)[0] == 200
    assert call("GET", "lessons", cookie=cookie)[1]["lessons"] == [{"id": "1", **edited}]
    assert call("DELETE", "lessons/1", cookie=cookie)[0] == 200
    assert call("GET", "lessons", cookie=cookie)[1]["lessons"] == []


def test_other_user_cannot_touch(call):
    mine, other = login(call), login(call, sub="u2")
    call("PUT", "lessons/1", ITEM, mine)
    assert call("GET", "lessons", cookie=other)[1]["lessons"] == []
    call("DELETE", "lessons/1", cookie=other)
    call("PUT", "lessons/1", {**ITEM, "lesson": {**ITEM["lesson"], "title": "남의 것"}}, other)
    assert call("GET", "lessons", cookie=mine)[1]["lessons"][0]["lesson"]["title"] == "제목"


@pytest.mark.parametrize("method, path", [("GET", "lessons"), ("PUT", "lessons/1"), ("DELETE", "lessons/1")])
def test_login_required(call, method, path):
    for cookie in ("", "__Host-session=wrong", ";;=bad"):
        assert call(method, path, ITEM, cookie)[0] == 401


@pytest.mark.parametrize("origin", ["https://evil.example", "", None, "null"])
def test_other_sites_cannot_change(call, origin):
    cookie = login(call)
    for method, path in (("PUT", "lessons/1"), ("DELETE", "lessons/1"), ("POST", "logout"), ("POST", "login")):
        assert call(method, path, ITEM, cookie, origin=origin)[0] == 403


@pytest.mark.parametrize("change", [
    {"lesson": None}, {"req": {}}, {"savedAt": "<b>"}, {"savedAt": 1},
    {"lesson": {**ITEM["lesson"], "blocks": []}}, {"lesson": {**ITEM["lesson"], "blocks": ["x"]}},
    {"lesson": {**ITEM["lesson"], "title": "가" * 301}}, {"lesson": {**ITEM["lesson"], "materials": ["x"] * 31}},
    {"req": {**ITEM["req"], "minutes": "30"}}, {"req": {**ITEM["req"], "style": "x"}}, {"req": {**ITEM["req"], "style": []}},
])
def test_bad_lesson(call, change):
    assert call("PUT", "lessons/1", {**ITEM, **change}, login(call))[0] == 400


def test_unknown_values_are_dropped(call):
    cookie = login(call)
    call("PUT", "lessons/1", {**ITEM, "user_id": "u2", "lesson": {**ITEM["lesson"], "extra": 1}}, cookie)
    assert "extra" not in call("GET", "lessons", cookie=cookie)[1]["lessons"][0]["lesson"]


def test_limits(call, monkeypatch):
    monkeypatch.setattr(account, "MAX_LESSONS", 1)
    cookie = login(call)
    assert call("PUT", "lessons/1", ITEM, cookie)[0] == 200
    assert call("PUT", "lessons/2", ITEM, cookie)[0] == 409
    assert call("PUT", "lessons/1", ITEM, cookie)[0] == 200
    assert call("PUT", "lessons/1", b"x" * (account.MAX_BODY_BYTES + 1), cookie)[0] == 413
    assert call("PUT", "lessons/1", b"[]", cookie)[0] == 400


def test_odd_requests(call):
    cookie = login(call)
    assert call("GET", "nothing")[0] == 404
    assert call("PUT", "lessons/a b", ITEM, cookie)[0] == 404
    assert call("POST", "lessons", ITEM, cookie)[0] == 405
    assert call("POST", "login", {"credential": token()}, client_id="")[0] == 503
    assert call("GET", "me", client_id="")[1] == {"clientId": "", "user": None}
