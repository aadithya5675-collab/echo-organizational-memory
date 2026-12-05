"""Shared fixtures: deterministic fake embedder and LLM (no Ollama, no network), isolated data dirs."""
import hashlib
from pathlib import Path

import numpy as np
import pytest

from echo import ai as echo_ai, api, auth, discovery, ops, retrieval
from echo.ingest import extract
from echo.retrieval import terms
from echo.store import Store

REPO = Path(__file__).resolve().parent.parent
SAMPLES = REPO / "samples"


class FakeEmbed:
    """Hashed bag-of-words, 256 dims, L2-normalised: texts sharing words get a higher cosine."""
    DIM = 256

    def __init__(self, model="fake-embed"):
        self.model, self.ok, self.error, self.calls = model, None, None, 0

    def __call__(self, texts):
        self.calls += 1
        out = np.zeros((len(texts), self.DIM), dtype=np.float32)
        for r, t in enumerate(texts):
            for w in terms(t):
                out[r, int(hashlib.md5(w.encode()).hexdigest(), 16) % self.DIM] += 1
            if not out[r].any():
                out[r, 0] = 1
        self.ok, self.error = True, None
        return out / np.linalg.norm(out, axis=1, keepdims=True)


class FakeLLM:
    """Records every call. `handler(system, user, schema)` may return an object, raise, or be None for defaults."""

    def __init__(self):
        self.calls, self.handler = [], None

    def __call__(self, system, user, schema, max_tokens=900):
        self.calls.append({"system": system, "user": user, "schema": schema})
        obj = self.handler(system, user, schema) if self.handler else self.default(schema)
        return obj, {"model": "fake-llm", "ms": 1, "eval_tokens": 1}

    @staticmethod
    def default(schema):
        if "relation" in schema["properties"]:
            return {"relation": "not_related"}
        return {"status": "answered", "claims": [{"text": "Per the source.", "evidence_ids": ["S1"], "support_excerpt": ""}]}


C_QUOTE = "Restarting the pool clears the stale connections and requests recover"
H_QUOTE = "Restarting the pool cleared the stale connections and requests recovered"


def card(cites_c="C1", cites_h="H1", relation="same_kind_of_problem"):
    """A well-supported card for the connection-pool texts used by the discovery tests (quotes are verbatim)."""
    return {"relation": relation, "headline": "Horizon hit the same problem in February",
            "current_problem": {"text": "Restarting the pool clears stale connections.", "ids": [cites_c], "quote": C_QUOTE},
            "past_problem": {"text": "Restarting the pool cleared stale connections.", "ids": [cites_h], "quote": H_QUOTE},
            "tried": [{"action": "Restarted the pool", "outcome": "worked", "ids": [cites_h], "quote": H_QUOTE}],
            "why_relevant": {"text": "Restarting the pool recovers requests in both.", "ids": [cites_c, cites_h],
                             "c_quote": C_QUOTE, "h_quote": H_QUOTE},
            "differences": "Unknown cause.", "suggestion": "Check the pool settings."}


@pytest.fixture(autouse=True)
def fake_embed(monkeypatch):
    f = FakeEmbed()
    for mod in (retrieval, discovery, api):
        monkeypatch.setattr(mod, "EMBED", f)
    return f


@pytest.fixture(autouse=True)
def _clean_globals(monkeypatch):
    ops._HITS.clear()
    auth._fails.clear()
    monkeypatch.setattr(echo_ai, "PROVIDER", "ollama")  # AI "on"; chat itself is always replaced by FakeLLM
    monkeypatch.setenv("ECHO_GRAPH", "0")  # the optional LightRAG / Graphiti layers never start in tests unless a test opts in
    monkeypatch.setenv("ECHO_FACTS", "0")
    monkeypatch.setenv("ECHO_MEMORY", "0")  # the memory compiler would call the real model from the background worker
    yield
    ops._HITS.clear()
    auth._fails.clear()


@pytest.fixture
def llm():
    return FakeLLM()


@pytest.fixture
def store(tmp_path):
    return Store(tmp_path / "unit")


def add(st, key, text, project="Horizon", occurred="2026-02-03", title=None, kind="lesson", version_of=None, name="x.md"):
    meta = {"title": title or key, "project": project, "kind": kind, "occurred_at": occurred, "doc_key": key}
    return st.add(meta, extract(name, text.encode()), user="t", version_of=version_of)


def index(st, vid, embed):
    return retrieval.index_version(st, vid, embed)


def wait_pool():
    """Drain both background pools (fast, then slow, then fast again for anything the slow work queued)."""
    for pool in (api._POOL, api._SLOW, api._POOL):
        pool.submit(lambda: None).result(timeout=60)


@pytest.fixture
def api_env(tmp_path, monkeypatch, llm):
    """api module pointed at a fresh data dir, LLM replaced, auto-seed off."""
    monkeypatch.setenv("ECHO_SEED", "0")
    monkeypatch.setenv("ECHO_SECRET_KEY", "k" * 40)
    monkeypatch.delenv("ECHO_REQUIRE_SECRET_KEY", raising=False)
    monkeypatch.setattr(api, "DATA", tmp_path / "data")
    monkeypatch.setattr(api, "SAMPLES", SAMPLES)
    api.STATE.clear()
    real_answer, real_scan = echo_ai.answer, discovery.scan
    monkeypatch.setattr(echo_ai, "answer", lambda q, h, hits, **kw: real_answer(q, h, hits, call=llm, **kw))
    monkeypatch.setattr(discovery, "scan", lambda st, vid, **kw: real_scan(st, vid, call=llm, **kw))
    auth.Users(api.DATA).add("admin", "admin-password-1", "admin")
    auth.Users(api.DATA).add("viewer", "viewer-password-1", "viewer")
    yield api
    wait_pool()
    api.STATE.clear()


@pytest.fixture
def client(api_env):
    from fastapi.testclient import TestClient
    with TestClient(api_env.app) as c:
        yield c


def _hdr(name):
    return {"Authorization": "Bearer " + auth.Users(api.DATA).issue(name), "X-Echo-Client": "1"}


@pytest.fixture
def admin(api_env):
    return _hdr("admin")


@pytest.fixture
def viewer(api_env):
    return _hdr("viewer")


@pytest.fixture
def seeded(client, api_env):
    """Client whose library holds the sample corpus (embeddings done)."""
    api_env.seed()
    wait_pool()
    return client
