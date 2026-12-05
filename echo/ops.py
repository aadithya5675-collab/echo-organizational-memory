"""Small operational helpers. Adapted from the pre-existing ADE project (ade/ops.py, ade/llm.py) by the same
owner. Request logs carry metadata only (method, path, status, time, user), never bodies."""
import json
import logging
import sys
import tempfile
import time
from collections import deque
from pathlib import Path

log = logging.getLogger("echo")
if not log.handlers:
    _sh = logging.StreamHandler(sys.stdout)
    _sh.setFormatter(logging.Formatter("%(message)s"))
    log.addHandler(_sh)
    log.setLevel(logging.INFO)
    log.propagate = False


def log_request(rid: str, method: str, path: str, status: int, seconds: float, user: str | None) -> None:
    rec = {"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "request_id": rid, "method": method,
           "path": path, "status": status, "ms": round(seconds * 1000, 1)}
    if user:
        rec["user"] = user
    log.info(json.dumps(rec))


def atomic_write(path: Path, text: str) -> None:
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as f:
            tmp = Path(f.name)
            f.write(text)
        tmp.replace(path)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


_HITS: dict[str, deque] = {}


def rate_limited(key: str, limit: int, window: float = 60.0) -> int | None:
    """Sliding window, in memory (single process). Seconds to wait if `key` is over `limit`, else records the hit."""
    now, q = time.monotonic(), _HITS.setdefault(key, deque())
    while q and now - q[0] >= window:
        q.popleft()
    if len(q) >= limit:
        return max(1, int(window - (now - q[0]) + 1))
    q.append(now)
    return None


def json_obj(text) -> dict:
    """Parse a model's JSON object, tolerating a ```json fence or stray prose around it."""
    if not isinstance(text, str):
        raise ValueError("reply has no text content")
    start, end = text.find("{"), text.rfind("}")
    return json.loads(text[start:end + 1] if 0 <= start < end else text)
