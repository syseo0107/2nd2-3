"""/api/account/... : 구글 로그인과 내 수업안 저장, 수정, 삭제.

GET    /api/account/me              로그인한 사람과 구글 클라이언트 ID
POST   /api/account/login           구글이 준 ID 토큰을 확인하고 로그인
POST   /api/account/logout          로그아웃
GET    /api/account/lessons         내 수업안 목록
PUT    /api/account/lessons/{id}    저장하거나 고치기
DELETE /api/account/lessons/{id}    지우기

수업안을 읽고 쓰는 SQL에는 항상 로그인한 사람의 user_id 조건이 들어간다.
db(sql, *값) 은 SQL을 실행해 행 목록을 돌려주는 함수다. Worker에서는 D1, 내 컴퓨터와 테스트에서는 sqlite3를 쓴다.
"""

import base64
import hashlib
import json
import logging
import re
import secrets
import time
from http.cookies import CookieError, SimpleCookie
from urllib.parse import urlsplit

from lesson import MAX_AUDIENCE, MAX_TOPIC, STYLES, RequestError

log = logging.getLogger("account")

# Vercel 화면의 요청도 Vercel을 거쳐 이 Worker로 온다. 그래서 허용할 화면 주소를 적어 둔다.
ORIGINS = {"2nd2-3.vercel.app", "2nd2-3.uxdbea.com"}
COOKIE = "__Host-session"
SESSION_SECONDS = 30 * 24 * 60 * 60
CERTS_SECONDS = 60 * 60
MAX_BODY_BYTES = 60_000
MAX_LESSONS = 200

_certs: dict = {"keys": {}, "until": 0.0}


def bad_login() -> RequestError:
    return RequestError(401, "bad_login", "구글 로그인을 확인하지 못했습니다. 다시 로그인하세요.")


def bad_request() -> RequestError:
    return RequestError(400, "bad_request", "요청 형식이 잘못됐습니다.")


# ---------- 구글 ID 토큰 확인 ----------

def _decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def signature_ok(message: bytes, signature: bytes, n: int, e: int) -> bool:
    """RS256 서명 확인 (RFC 8017 RSASSA-PKCS1-v1_5, SHA-256)."""
    size = (n.bit_length() + 7) // 8
    if len(signature) != size or int.from_bytes(signature, "big") >= n:
        return False
    digest = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(message).digest()
    expected = b"\x00\x01" + b"\xff" * (size - len(digest) - 3) + b"\x00" + digest
    return secrets.compare_digest(pow(int.from_bytes(signature, "big"), e, n).to_bytes(size, "big"), expected)


async def find_key(kid: str, get_certs, now: float):
    if kid not in _certs["keys"] or now >= _certs["until"]:
        keys = (await get_certs()).get("keys", [])
        _certs["keys"] = {k["kid"]: k for k in keys if k.get("kty") == "RSA"}
        _certs["until"] = now + CERTS_SECONDS
    return _certs["keys"].get(kid)


async def verify(credential, client_id: str, get_certs, now: float) -> tuple[str, str]:
    """구글이 이 서비스에 발급한 토큰이 맞으면 (사용자 번호, 이름)을 돌려준다."""
    try:
        head, payload, signature = credential.split(".")
        header, claims = json.loads(_decode(head)), json.loads(_decode(payload))
        if header["alg"] != "RS256":
            raise bad_login()
        key = await find_key(header["kid"], get_certs, now)
        n, e = (int.from_bytes(_decode(key[name]), "big") for name in ("n", "e"))
        good = (
            signature_ok(f"{head}.{payload}".encode(), _decode(signature), n, e)
            and claims["aud"] == client_id
            and claims["iss"] in ("accounts.google.com", "https://accounts.google.com")
            and claims["exp"] > now
        )
        user_id, name = claims["sub"], claims.get("name") or "이름 없음"
    except (AttributeError, KeyError, TypeError, ValueError):
        raise bad_login() from None
    if not good or not isinstance(user_id, str) or not user_id:
        raise bad_login()
    return user_id, str(name)[:60]


# ---------- 로그인 상태 ----------

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def read_token(headers: dict) -> str:
    try:
        cookie = SimpleCookie(headers.get("cookie") or "").get(COOKIE)
    except CookieError:
        return ""
    return cookie.value if cookie else ""


def cookie_header(token: str, seconds: int) -> dict:
    return {"Set-Cookie": f"{COOKIE}={token}; Path=/; Max-Age={seconds}; HttpOnly; Secure; SameSite=Lax"}


async def find_user(db, headers: dict, now: float):
    token = read_token(headers)
    if not token:
        return None
    rows = await db("SELECT user_id, name FROM sessions WHERE token_hash = ? AND expires_at > ?", _hash(token), int(now))
    return rows[0] if rows else None


# ---------- 수업안 ----------

def clean(data) -> tuple[str, str]:
    """화면에서 쓰는 값만 골라 (저장 시각, JSON)으로 만든다. 길이가 지나치거나 모양이 다르면 거절한다."""
    def text(value, limit: int) -> str:
        if not isinstance(value, str):
            raise bad_request()
        if len(value) > limit:
            raise RequestError(400, "too_long", "글이 너무 깁니다. 내용을 줄이세요.")
        return value

    def number(value, high: int) -> int:
        if type(value) is not int or not 1 <= value <= high:
            raise bad_request()
        return value

    def items(value, limit: int) -> list:
        if not isinstance(value, list):
            raise bad_request()
        if len(value) > limit:
            raise RequestError(400, "too_long", f"단계와 준비물은 {limit}개까지 적을 수 있습니다.")
        return value

    try:
        lesson, req = data["lesson"], data["req"]
        saved_at = text(data["savedAt"], 30)
        if not re.fullmatch(r"\d{4}-\d\d-\d\dT[\d:.]+Z", saved_at) or req["style"] not in STYLES:
            raise bad_request()
        if not lesson["blocks"]:
            raise bad_request()
        kept = {
            "lesson": {
                "title": text(lesson["title"], 300),
                "goal": text(lesson["goal"], 2000),
                "materials": [text(m, 300) for m in items(lesson["materials"], 30)],
                "blocks": [{
                    "name": text(b["name"], 300),
                    "minutes": number(b["minutes"], 180),
                    "activity": text(b["activity"], 3000),
                    "say": text(b["say"], 3000),
                } for b in items(lesson["blocks"], 30)],
                "question": text(lesson["question"], 2000),
                "caution": text(lesson["caution"], 3000),
            },
            "req": {
                "topic": text(req["topic"], MAX_TOPIC),
                "audience": text(req["audience"], MAX_AUDIENCE),
                "minutes": number(req["minutes"], 5400),
                "style": req["style"],
            },
        }
    except (KeyError, TypeError):
        raise bad_request() from None
    return saved_at, json.dumps(kept, ensure_ascii=False)


async def save(db, user_id: str, lesson_id: str, data) -> None:
    saved_at, kept = clean(data)
    # 개수를 세는 일과 넣는 일을 한 문장으로 한다. 이미 있는 수업안은 개수와 상관없이 고칠 수 있다.
    rows = await db(
        "INSERT INTO lessons (user_id, id, saved_at, data) SELECT ?, ?, ?, ?"
        " WHERE (SELECT COUNT(*) FROM lessons WHERE user_id = ?) < ?"
        " OR EXISTS (SELECT 1 FROM lessons WHERE user_id = ? AND id = ?)"
        " ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data RETURNING id",
        user_id, lesson_id, saved_at, kept, user_id, MAX_LESSONS, user_id, lesson_id,
    )
    if not rows:
        raise RequestError(409, "full", f"{MAX_LESSONS}개까지 저장할 수 있습니다. 쓰지 않는 수업안을 지우세요.")


# ---------- 요청 처리 ----------

def check_origin(headers: dict) -> None:
    """바꾸는 요청은 이 서비스의 화면에서 보낸 것만 받는다."""
    origin = urlsplit(headers.get("origin") or "").netloc
    if not origin or origin not in ORIGINS | {headers.get("host")}:
        raise RequestError(403, "origin", "이 서비스 화면에서만 쓸 수 있습니다.")


def read_json(body: bytes) -> dict:
    if len(body) > MAX_BODY_BYTES:
        raise RequestError(413, "too_large", "내용이 너무 깁니다. 내용을 줄이세요.")
    try:
        data = json.loads(body)
    except ValueError:
        raise bad_request() from None
    if not isinstance(data, dict):
        raise bad_request()
    return data


async def handle(method, path, headers, body, db, client_id, get_certs, now) -> tuple[dict, dict]:
    if method != "GET":
        check_origin(headers)

    if (method, path) == ("GET", "me"):
        user = await find_user(db, headers, now) if client_id else None
        return {"clientId": client_id, "user": user and {"name": user["name"]}}, {}

    if (method, path) == ("POST", "login"):
        if not client_id:
            raise RequestError(503, "no_client_id", "구글 로그인을 준비하고 있습니다.")
        user_id, name = await verify(read_json(body).get("credential"), client_id, get_certs, now)
        token = secrets.token_urlsafe(32)
        await db("DELETE FROM sessions WHERE expires_at <= ?", int(now))
        await db("INSERT INTO sessions (token_hash, user_id, name, expires_at) VALUES (?, ?, ?, ?)",
                 _hash(token), user_id, name, int(now) + SESSION_SECONDS)
        return {"user": {"name": name}}, cookie_header(token, SESSION_SECONDS)

    if (method, path) == ("POST", "logout"):
        await db("DELETE FROM sessions WHERE token_hash = ?", _hash(read_token(headers)))
        return {}, cookie_header("", 0)

    found = re.fullmatch(r"lessons(?:/([A-Za-z0-9-]{1,40}))?", path)
    if not found:
        raise RequestError(404, "not_found", "없는 주소입니다.")
    lesson_id = found[1]
    user = await find_user(db, headers, now)
    if not user:
        raise RequestError(401, "login", "로그인이 필요합니다. 다시 로그인하세요.")
    user_id = user["user_id"]
    if method == "GET" and not lesson_id:
        rows = await db("SELECT id, saved_at, data FROM lessons WHERE user_id = ? ORDER BY saved_at DESC", user_id)
        return {"lessons": [{"id": r["id"], "savedAt": r["saved_at"], **json.loads(r["data"])} for r in rows]}, {}
    if method == "PUT" and lesson_id:
        await save(db, user_id, lesson_id, read_json(body))
        return {}, {}
    if method == "DELETE" and lesson_id:
        await db("DELETE FROM lessons WHERE user_id = ? AND id = ?", user_id, lesson_id)
        return {}, {}
    raise RequestError(405, "method", "쓸 수 없는 요청입니다.")


async def respond(method, path, headers, body, db, client_id, get_certs, now=None) -> tuple[int, dict, dict]:
    """(상태 코드, 응답 JSON, 더할 헤더)를 돌려준다. path는 /api/account/ 뒤의 주소다."""
    try:
        data, extra = await handle(method, path, headers, body, db, client_id, get_certs, time.time() if now is None else now)
        return 200, data, extra
    except RequestError as exc:
        return exc.status, {"error": {"code": exc.code, "message": exc.message}}, {}
    except Exception as exc:
        log.error("예상하지 못한 오류: %s", type(exc).__name__)
        return 500, {"error": {"code": "server", "message": "서버 오류입니다. 잠시 후 다시 시도하세요."}}, {}
