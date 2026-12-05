"""Echo authentication, adapted from the pre-existing ADE project (ade/auth.py, same owner; see DISCLOSURE.md).

Local users with scrypt-hashed passwords, HMAC-signed bearer tokens, two roles.

- admin: everything. viewer: read-only (GET).
- Users live in <data>/users.json; the signing key comes from ECHO_SECRET_KEY, else <data>/secret.key (created on
  first use). With ECHO_REQUIRE_SECRET_KEY=1 (cloud) the environment key is mandatory.
- Tokens are stateless and expire after ECHO_TOKEN_HOURS (default 12). Rotating secret.key logs everyone out.

Users: `python -m echo.api` creates `demo` (admin); ECHO_VIEWER_PASSWORD adds `viewer`.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Literal

Role = Literal["admin", "viewer"]
TOKEN_HOURS = float(os.environ.get("ECHO_TOKEN_HOURS", "12"))
MAX_FAILS, LOCK_S = 5, 60
_fails: dict[str, list[float]] = {}
_lock = threading.Lock()


class AuthError(Exception):
    pass


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _hash(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


class Users:
    def __init__(self, root: Path):
        self.root = root
        self.path = root / "users.json"

    def _load(self) -> dict:
        return json.loads(self.path.read_text()) if self.path.exists() else {}

    def _save(self, users: dict):
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(users, indent=2))
        tmp.replace(self.path)

    def exists(self) -> bool:
        return bool(self._load())

    def add(self, username: str, password: str, role: Role = "viewer"):
        if not username.replace("_", "").replace("-", "").isalnum() or len(username) > 32:
            raise AuthError("Username: 1-32 letters, digits, - or _.")
        if len(password) < 10:
            raise AuthError("Password must be at least 10 characters.")
        if role not in ("admin", "viewer"):
            raise AuthError("Role must be admin or viewer.")
        users = self._load()
        salt = secrets.token_bytes(16)
        users[username] = {"role": role, "salt": _b64(salt), "hash": _b64(_hash(password, salt))}
        self._save(users)

    def remove(self, username: str):
        users = self._load()
        users.pop(username, None)
        self._save(users)

    def verify(self, username: str, password: str) -> Role:
        now = time.time()
        with _lock:
            recent = [t for t in _fails.get(username, []) if now - t < LOCK_S]
            if recent:
                _fails[username] = recent
            else:
                _fails.pop(username, None)  # no unbounded growth from arbitrary usernames
            if len(recent) >= MAX_FAILS:
                raise AuthError(f"Too many failed attempts; try again in {LOCK_S} seconds.")
        u = self._load().get(username)
        # hash even for unknown users so response time doesn't reveal which usernames exist
        salt = _unb64(u["salt"]) if u else b"x" * 16
        ok = hmac.compare_digest(_hash(password, salt), _unb64(u["hash"]) if u else b"\0" * 32)
        if not (u and ok):
            with _lock:
                _fails.setdefault(username, []).append(now)
            raise AuthError("Invalid username or password.")
        with _lock:
            _fails.pop(username, None)
        return u["role"]

    def role_of(self, username: str) -> Role | None:
        u = self._load().get(username)
        return u["role"] if u else None

    # ----- tokens -----
    def _key(self) -> bytes:
        env = os.environ.get("ECHO_SECRET_KEY")
        if env is not None:
            if len(env) < 32:
                raise AuthError("ECHO_SECRET_KEY must be at least 32 characters.")
            return env.encode()
        if os.environ.get("ECHO_REQUIRE_SECRET_KEY") == "1":  # cloud: never mint a key on a disk that may be shared or wiped
            raise AuthError("ECHO_SECRET_KEY is not set; this deployment requires it.")
        p = self.root / "secret.key"
        if not p.exists():
            self.root.mkdir(parents=True, exist_ok=True)
            fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(secrets.token_bytes(32))
        return p.read_bytes()

    def issue(self, username: str) -> str:
        body = _b64(json.dumps({"u": username, "exp": int(time.time() + TOKEN_HOURS * 3600)}).encode())
        return f"{body}.{_b64(hmac.new(self._key(), body.encode(), hashlib.sha256).digest())}"

    def check(self, token: str) -> tuple[str, Role]:
        try:
            body, sig = token.split(".")
            good = _b64(hmac.new(self._key(), body.encode(), hashlib.sha256).digest())
            if not hmac.compare_digest(sig, good):
                raise ValueError
            claims = json.loads(_unb64(body))
        except Exception:
            raise AuthError("Invalid token.")
        if claims["exp"] < time.time():
            raise AuthError("Session expired; log in again.")
        role = self.role_of(claims["u"])  # role read live: removing a user or changing a role applies at once
        if role is None:
            raise AuthError("User no longer exists.")
        return claims["u"], role
