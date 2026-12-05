"""ECHO — Organizational Memory. Independent FastAPI app (standalone).

Run:  python -m echo.api            (http://127.0.0.1:8000, seeds the synthetic sample library if empty)
      python -m echo.api seed       (idempotent seed only)      python -m echo.api reset  (wipe Echo data)
Data: ECHO_DATA_DIR (default <repo>/data/echo): echo.sqlite, users.json, secret.key, demo-login.txt.
Auth: login required for everything except /health and the UI files. Viewers may read and may POST only to the
read-only /ask and /search; every write is admin-only. CSRF guard: non-GET requests need X-Echo-Client: 1.
"""
import json
import mimetypes
import os
import secrets
import subprocess
import sys
import threading
import time
import traceback
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from . import ai as echo_ai, discovery as echo_discovery, ops, verifier
from .auth import AuthError, Users
from .ingest import KINDS, MAX_BYTES, IngestError, extract
from .retrieval import EMBED, index_version, search
from .store import Store

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("ECHO_DATA_DIR", ROOT / "data" / "echo")).resolve()
UI = Path(os.environ.get("ECHO_UI_DIR", ROOT / "frontend" / "dist")).resolve()
SAMPLES = Path(os.environ.get("ECHO_SAMPLES_DIR", ROOT / "samples")).resolve()
MAX_FILES = 10
VIEWER_POSTS = ("/ask", "/search")  # read-only inference endpoints a viewer may call


def _version() -> str:
    v = os.environ.get("ECHO_VERSION") or os.environ.get("RENDER_GIT_COMMIT")
    if v:
        return v[:12]
    try:
        return subprocess.run(["git", "rev-parse", "--short=12", "HEAD"], cwd=ROOT, capture_output=True, text=True,
                              timeout=5).stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


VERSION = _version()
mimetypes.add_type("font/woff2", ".woff2")  # not in every OS mime table; fonts are self-hosted
STATE: dict = {}


def store() -> Store:
    if "store" not in STATE:
        STATE["store"] = Store(DATA)
    return STATE["store"]


def active_policy() -> dict | None:
    from . import policy
    return policy.load(policy.active_id(DATA) or "")


def graph():
    """LightRAG knowledge graph (optional local AI layer; off in the cloud or when not installed)."""
    if "graph" not in STATE:
        from .graph import KnowledgeGraph
        STATE["graph"] = KnowledgeGraph(DATA)
    return STATE["graph"]


def facts():
    """Graphiti temporal fact memory (optional local AI layer)."""
    if "facts" not in STATE:
        from .facts import FactMemory
        STATE["facts"] = FactMemory(DATA)
    return STATE["facts"]


# ---------- background work ----------
# _POOL: embeddings then discovery for each new version (fast; a new upload's card never waits for the slow layers).
# _SLOW: knowledge-graph and fact extraction (minutes per document with a local model), one at a time.
_POOL = ThreadPoolExecutor(max_workers=1, thread_name_prefix="echo-index")
_SLOW = ThreadPoolExecutor(max_workers=1, thread_name_prefix="echo-graph")
_JOB_LOCK = threading.Lock()
_JOBS: dict[tuple[str, bool], Future] = {}


def _submit_slow(vid: str):
    try:
        _SLOW.submit(_layers, vid)
    except RuntimeError:  # the process is shutting down (restart/redeploy): optional layers resume at next start
        pass


def _layers(vid: str):
    if not (graph().enabled or facts().enabled):
        return
    try:
        st = store()
        if graph().enabled:
            graph().index_version(st, vid)
        if facts().enabled:
            facts().add_version(st, vid)
    except Exception:
        ops.log.error(json.dumps({"echo_layers_error": vid, "error": traceback.format_exc()[-800:]}))


def _process(vid: str, discover: bool):
    try:
        st = store()
        v = st.version(vid)
        embeddings_ready = (v["embed_status"] == "done" and EMBED.model
                            and all(ch["emb_model"] == EMBED.model for ch in st.chunks_of(vid)))
        if not embeddings_ready and not (v["embed_status"] == "off" and not EMBED.model):
            index_version(st, vid)
        if os.environ.get("ECHO_MEMORY", "1") == "1":
            from . import memory  # compiled before discovery, so the new record's memory can recall older ones
            compiled = st.memory(vid)
            if (compiled["status"] not in ("done", "partial") or compiled["policy"] != memory.POLICY
                    or compiled["provider"] != echo_ai.PROVIDER or compiled["model"] != echo_ai.MODEL):
                memory.compile_version(st, vid)
        if discover:
            echo_discovery.scan(st, vid, kg=graph(), policy=active_policy())
        _submit_slow(vid)
    except Exception:
        ops.log.error(json.dumps({"echo_index_error": vid, "error": traceback.format_exc()[-800:]}))
        if discover:
            try:
                store().set_status(vid, discovery_status="failed", discovery_note="Discovery failed; see the server log.")
            except Exception:
                pass


def enqueue(vid: str, discover: bool, *, rescan: bool = False) -> bool:
    key = (vid, discover)
    with _JOB_LOCK:
        pending = _JOBS.get(key)
        if pending is not None and not pending.done():
            return False
        if rescan:
            store().set_status(vid, discovery_status="pending", discovery_note=None)
        job = _JOBS[key] = _POOL.submit(_process, vid, discover)

    def finished(done):
        with _JOB_LOCK:
            if _JOBS.get(key) is done:
                del _JOBS[key]

    job.add_done_callback(finished)
    return True


def resume_pending():
    st = store()
    discovery_pending = dict.fromkeys(st.pending_versions("discovery_status"))
    for vid in st.versions_needing_embeddings(EMBED.model):
        if vid not in discovery_pending:
            enqueue(vid, False)
    for vid in discovery_pending:
        enqueue(vid, True)
    if not EMBED.model and not echo_ai.enabled():
        for vid in st.pending_lexical_refresh(echo_discovery.lexical_discovery.METHOD):
            if vid not in discovery_pending:
                enqueue(vid, True, rescan=True)
    for vid in st.eligible(history=True):  # layers skip versions they already hold
        _submit_slow(vid)


# ---------- seed + demo login ----------
def seed(st: Store | None = None, background: bool = True) -> dict:
    """Load samples/manifest.json (synthetic Northstar Engineering corpus). Idempotent: identical content is a
    duplicate; no discovery runs on the seed (it is the history). Embeddings are computed in the background."""
    st = st or store()
    manifest = json.loads((SAMPLES / "manifest.json").read_text(encoding="utf-8"))
    added = dup = 0
    for d in manifest["documents"]:
        path = SAMPLES / d["file"]
        meta = {k: d.get(k) for k in ("title", "project", "kind", "occurred_at", "author", "doc_key", "note")}
        meta.update(source_name=path.name, source_type=path.suffix.lstrip("."))
        version_of = None
        if d.get("version_of"):
            with st.conn() as c:
                r = c.execute("SELECT id FROM documents WHERE doc_key=?", (d["version_of"],)).fetchone()
            version_of = r["id"] if r else None
            meta["doc_key"] = None
        v = st.add(meta, extract(path.name, path.read_bytes()), user="seed", version_of=version_of)
        if v["duplicate"]:
            dup += 1
        else:
            added += 1
            if background:
                enqueue(v["id"], False)
            else:
                index_version(st, v["id"])  # eval/tests: embeddings only; graph and facts are built on demand
    return {"added": added, "duplicates": dup}


def bootstrap_users() -> dict:
    users = Users(DATA)
    given = os.environ.get("ECHO_DEMO_PASSWORD")
    if os.environ.get("ECHO_REQUIRE_SECRET_KEY") == "1" and not given:
        raise SystemExit("ECHO_DEMO_PASSWORD must be set on this deployment.")
    if not users.exists() or given:
        password = given or secrets.token_urlsafe(12)
        users.add("demo", password, "admin")
        if not given:  # never printed: read it from this owner-only file
            fd = os.open(DATA / "demo-login.txt", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(f"user: demo\npassword: {password}\n")
    if os.environ.get("ECHO_VIEWER_PASSWORD"):
        users.add("viewer", os.environ["ECHO_VIEWER_PASSWORD"], "viewer")
    return {"from_env": bool(given)}


@asynccontextmanager
async def lifespan(_app):
    st = store()
    if os.environ.get("ECHO_SEED", "1") == "1" and st.stats()["documents"] == 0 and (SAMPLES / "manifest.json").exists():
        seed(st)
    resume_pending()
    yield


app = FastAPI(title="ECHO — Organizational Memory", version="0.1.0", lifespan=lifespan, docs_url=None, redoc_url=None,
              openapi_url=None)


# ---------- middleware (innermost first) ----------
@app.middleware("http")
async def authenticate(request: Request, call_next):
    path = request.scope["path"]
    if request.method != "GET" and request.headers.get("x-echo-client") != "1":
        return JSONResponse({"detail": "Missing X-Echo-Client header"}, status_code=403)
    if path in ("/health", "/auth/login") or _is_ui(path):
        return await call_next(request)
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer "):
        return JSONResponse({"detail": "Login required"}, status_code=401)
    try:
        user, role = Users(DATA).check(header[7:])
    except AuthError as e:
        return JSONResponse({"detail": str(e)}, status_code=401)
    if role != "admin" and request.method != "GET" and path not in VIEWER_POSTS:
        return JSONResponse({"detail": "Read-only account: an admin must do this"}, status_code=403)
    request.state.user, request.state.role = user, role
    if request.method != "GET":
        wait = ops.rate_limited(f"echo:{user}", int(os.environ.get("ECHO_RATE_LIMIT_PER_MIN", "60")))
        if wait:
            return JSONResponse({"detail": "Rate limit exceeded"}, status_code=429, headers={"Retry-After": str(wait)})
    return await call_next(request)


def _is_ui(path: str) -> bool:
    return path in ("/", "/index.html", "/favicon.svg") or path.startswith("/assets/")


@app.middleware("http")
async def strip_api_prefix(request: Request, call_next):
    if request.scope["path"].startswith("/api/"):
        request.scope["path"] = request.scope["path"][4:]
    elif not (_is_ui(request.scope["path"]) or request.scope["path"] == "/health"):
        return JSONResponse({"detail": "Not found"}, status_code=404)  # only /api/*, /health and the UI are served
    return await call_next(request)


@app.middleware("http")
async def observe(request: Request, call_next):
    rid, t0 = uuid.uuid4().hex[:12], time.perf_counter()
    try:
        resp = await call_next(request)
    except Exception:
        ops.log.error(json.dumps({"request_id": rid, "error": traceback.format_exc()[-1500:]}))
        resp = JSONResponse({"detail": "Internal error", "request_id": rid}, status_code=500)
    resp.headers.update({"X-Request-ID": rid, "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                         "Referrer-Policy": "no-referrer", "Content-Security-Policy":
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'"})
    path = request.scope["path"]
    if path in ("/", "/index.html"):
        resp.headers["Cache-Control"] = "no-cache"  # always revalidate, so a deploy never serves a page whose assets are gone
    elif path.startswith("/assets/"):
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"  # file names carry a content hash
    else:
        resp.headers["Cache-Control"] = "no-store"
    # metadata only: never request bodies, questions or document text
    ops.log_request(rid, request.method, request.scope["path"], resp.status_code, time.perf_counter() - t0,
                    getattr(request.state, "user", None))
    return resp


def _user(request: Request) -> str:
    return request.state.user


def _404(fn, *a):
    try:
        return fn(*a)
    except KeyError:
        raise HTTPException(404, "Not found") from None


# ---------- routes ----------
@app.get("/health")
def health():
    try:
        s = store().stats()
        return {"status": "ok", "service": "echo", "version": VERSION, "index": "ready", "documents": s["documents"]}
    except Exception:
        return JSONResponse({"status": "error", "service": "echo", "version": VERSION}, status_code=503)


class Login(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=256)


@app.post("/auth/login")
def login(body: Login):
    users = Users(DATA)
    try:
        role = users.verify(body.username, body.password)
    except AuthError as e:
        raise HTTPException(401, str(e)) from None
    return {"token": users.issue(body.username), "user": body.username, "role": role}


@app.get("/auth/me")
def me(request: Request):
    return {"user": request.state.user, "role": request.state.role}


@app.get("/status")
def status():
    st = store()
    s = st.stats(EMBED.model or "")
    return {**s, "version": VERSION, "generation": {**echo_ai.info(), "usage": dict(echo_ai.USAGE), "health": echo_ai.health()},
            "embedding": {"model": EMBED.model, "last_call_ok": EMBED.ok, "error": EMBED.error},
            "retrieval_mode": "hybrid (BM25 + embeddings, RRF)" if s["embedded"] else "lexical (BM25)",
            "pending": {"embeddings": len(st.pending_versions("embed_status", ("pending",))),
                        "discovery": len(st.pending_versions("discovery_status"))},
            "graph": graph().status(), "facts": facts().status(),
            "kinds": KINDS, "limits": {"file_mb": MAX_BYTES // (1024 * 1024), "files_per_upload": MAX_FILES}}


def _ingest(meta: dict, name: str, data: bytes, user: str, version_of: str | None, discover: bool) -> dict:
    segs = extract(name, data)
    v = store().add(meta, segs, user=user, version_of=version_of, discover=discover)
    if not v["duplicate"]:
        enqueue(v["id"], discover)
    return v


@app.post("/documents")
def upload(request: Request, files: list[UploadFile] = File(...), project: str = Form(...), kind: str = Form("other"),
           occurred_at: str = Form(""), author: str = Form(""), title: str = Form(""), version_of: str = Form(""),
           discover: bool = Form(True)):
    if len(files) > MAX_FILES:
        raise HTTPException(422, f"At most {MAX_FILES} files per upload.")
    results = []
    for f in files:
        name = os.path.basename(f.filename or "upload")[:120]
        data = f.file.read(MAX_BYTES + 1)
        meta = {"project": project, "kind": kind, "occurred_at": occurred_at or None, "author": author,
                "title": title if (title and len(files) == 1) else name.rsplit(".", 1)[0].replace("_", " "),
                "source_name": name, "source_type": name.rsplit(".", 1)[-1].lower() if "." in name else "?"}
        try:
            results.append({"file": name, "ok": True, **_ingest(meta, name, data, _user(request), version_of or None, discover)})
        except IngestError as e:
            results.append({"file": name, "ok": False, "error": str(e)})
    return {"results": results}


class Paste(BaseModel):
    text: str = Field(min_length=1, max_length=100_000)
    title: str = Field(min_length=1, max_length=120)
    project: str = Field(min_length=1, max_length=40)
    kind: str = "update"
    occurred_at: str | None = None
    author: str | None = Field(None, max_length=60)
    version_of: str | None = None
    discover: bool = True


@app.post("/documents/text")
def paste(request: Request, body: Paste):
    meta = body.model_dump(exclude={"text", "version_of", "discover"})
    meta.update(source_name="pasted text", source_type="paste")
    try:
        return _ingest(meta, "pasted.txt", body.text.encode(), _user(request), body.version_of, body.discover)
    except IngestError as e:
        raise HTTPException(422, str(e)) from None


@app.get("/documents")
def documents(project: str | None = None, kind: str | None = None, archived: bool = False):
    return store().documents(project, kind, archived)


@app.get("/documents/{doc_id}")
def document(doc_id: str):
    return _404(store().document, doc_id)


@lru_cache(maxsize=64)
def _compare_versions(st: Store, old: str, new: str, provider: str, model: str):
    return echo_ai.compare_versions(st.chunks_of(old), st.chunks_of(new))


@app.get("/documents/{doc_id}/changes")
def changes(doc_id: str, frm: str | None = None, to: str | None = None):
    """What changed between two versions (default: the current one and the one it superseded), with citations."""
    st = store()
    d = _404(st.document, doc_id)
    vs = {v["id"]: v for v in d["versions"]}
    if len(vs) < 2:
        raise HTTPException(422, "This document has only one version.")
    if (frm is not None and frm not in vs) or (to is not None and to not in vs):
        raise HTTPException(422, "Pick two different versions of this document.")
    new = vs.get(to) or d["versions"][0]
    old = vs.get(frm) or vs.get(new["supersedes"]) or d["versions"][1]
    if old["id"] == new["id"] or old["doc_id"] != doc_id or new["doc_id"] != doc_id:
        raise HTTPException(422, "Pick two different versions of this document.")
    base = {"from": old, "to": new}
    try:
        result = _compare_versions(st, old["id"], new["id"], echo_ai.PROVIDER, echo_ai.MODEL)
    except echo_ai.AIError as e:
        return {**base, "summary": f"AI unavailable ({e}); compare the two versions below.", "changes": [], "generated": False,
                "sources": {}}
    return {**base, **result, "generated": True}


@app.get("/versions/{vid}")
def version(vid: str):
    st = store()
    return {**_404(st.version, vid), "chunk_list": st.chunks_of(vid), "discoveries": st.discoveries(new_version=vid),
            "memory": st.memory(vid)}


@app.get("/chunks/{cid}")
def chunk(cid: str):
    return _404(store().chunk, cid)


class Archive(BaseModel):
    archived: bool = True


@app.post("/documents/{doc_id}/archive")
def archive(doc_id: str, body: Archive):
    if not store().archive(doc_id, body.archived):
        raise HTTPException(404, "Not found")
    return {"ok": True}


@app.delete("/documents/{doc_id}")
def delete(doc_id: str, confirm: str = ""):
    if confirm != doc_id:
        raise HTTPException(422, "Permanent delete: pass confirm=<document id>.")
    vids = [v["id"] for v in _404(store().document, doc_id)["versions"]]
    for v in vids:  # derived layers first, so nothing extracted from a deleted record survives
        if graph().enabled:
            graph().remove_version(v)
        if facts().enabled:
            facts().remove_version(v)
    if not store().delete(doc_id):
        raise HTTPException(404, "Not found")
    return {"ok": True}


class Turn(BaseModel):
    q: str = Field(max_length=600)
    a: str | None = Field(None, max_length=1200)


class Ask(BaseModel):
    question: str = Field(min_length=2, max_length=600)
    history: list[Turn] = Field(default_factory=list, max_length=4)
    project: str | None = Field(None, max_length=40)
    as_of: str | None = None
    include_history: bool | None = None  # None = decide from the question wording
    use_graph: bool = False  # add graph-ranked chunks to the fusion (measured: no gain on our set, see docs/RESULTS.md)


def _scope(body: Ask) -> tuple[dict, str]:
    if body.as_of:
        try:
            if date.fromisoformat(body.as_of).isoformat() != body.as_of:
                raise ValueError
        except ValueError:
            raise HTTPException(422, "as_of must be YYYY-MM-DD") from None
    hist = body.include_history if body.include_history is not None else echo_ai.wants_history(body.question)
    versions = store().eligible(history=hist, as_of=body.as_of, projects=[body.project] if body.project else None)
    label = f"as of {body.as_of}" if body.as_of else "current and superseded versions" if hist else "current versions"
    return versions, label


@app.post("/search")
def search_route(body: Ask):
    versions, scope = _scope(body)
    q = echo_ai.retrieval_query(body.question, [t.model_dump() for t in body.history])
    res = search(store(), q, versions)
    return {"query": q, "scope": scope, **res}


@app.post("/ask")
def ask(body: Ask):
    t0 = time.perf_counter()
    history = [t.model_dump() for t in body.history]
    versions, scope = _scope(body)
    q = echo_ai.retrieval_query(body.question, history)
    # context shown with the answer; never let a busy graph (still indexing) delay the answer itself
    kg = graph().query(store(), q, versions, timeout=None if body.use_graph else 1.5) if graph().enabled else None
    res = search(store(), q, versions, graph=[c["chunk_id"] for c in kg["chunks"]] if kg and body.use_graph else None)
    t1 = time.perf_counter()
    out = echo_ai.answer(body.question, history, res["hits"], scope=scope)
    if kg:
        out["graph"] = {"entities": kg["entities"][:8], "relations": kg["relations"][:8]}
    return {**out, "retrieval": {"mode": res["mode"], "query": q, "scope": scope, "ms": res["ms"]},
            "ms": {"retrieval": round((t1 - t0) * 1000), "total": round((time.perf_counter() - t0) * 1000)}}


@app.get("/discoveries")
def discoveries(version: str | None = None, include_hidden: bool = False):
    return store().discoveries(new_version=version, include_hidden=include_hidden)


class Feedback(BaseModel):
    value: str = Field(pattern="^(useful|not_useful|dismissed)$")


@app.post("/discoveries/{did}/feedback")
def feedback(request: Request, did: str, body: Feedback):
    if not store().feedback(did, body.value, _user(request)):
        raise HTTPException(404, "Not found")
    return {"ok": True}


class Review(BaseModel):
    verdict: str = Field(pattern="^(correct|incorrect)$")
    corrected_relation: str | None = Field(None, pattern="^(not_related|same_kind_of_problem|same_decision_or_proposal|same_risk)$")
    reason: str = Field("", max_length=500)


@app.post("/discoveries/{did}/review")
def review(request: Request, did: str, body: Review):
    rid = store().add_review(did, body.verdict, body.corrected_relation, body.reason, _user(request))
    if not rid:
        raise HTTPException(404, "Not found")
    return {"id": rid}


@app.get("/reviews")
def reviews():
    return store().reviews()


@app.post("/reviews/{rid}/approve")
def approve_review(request: Request, rid: str):
    if not store().approve_review(rid, _user(request)):
        raise HTTPException(404, "Not found or already approved")
    return {"ok": True}


@app.get("/reviews/export")
def export_reviews(request: Request):
    """Verified reviewer corrections as task rows for the next adaptation cycle (admin only; operator decides on upload).
    Exported: approved reviews that say "incorrect" -> not_related, and approved corrections whose relation matches an
    explanation whose cited labels all exist in the card's stored sources. Anything else is skipped, never relabelled."""
    from .discovery import CARD_SYSTEM
    from .ai import source_block
    if request.state.role != "admin":
        raise HTTPException(403, "Admin only")
    rows, skipped, seen = [], 0, set()
    for r in store().reviews():  # one row per discovery: the first approved review that qualifies
        if r["discovery_id"] in seen or not r["approved_by"]:
            continue
        card, rel = r["card"], r["corrected_relation"]
        ins = card["insight"] or {}
        labels = {s["label"] for s in card["sources"]}
        if r["verdict"] == "incorrect" and rel == "not_related":
            out = {"relation": "not_related", "headline": "-", "current_problem": {"text": "-", "ids": []},
                   "past_problem": {"text": "-", "ids": []}, "tried": [], "why_relevant": {"text": "-", "ids": []},
                   "differences": "-", "suggestion": "-"}
        elif rel and rel != "not_related" and ins.get("relation") == rel and _cited(ins) and _cited(ins) <= labels:
            out = {k: v for k, v in ins.items() if k != "meta"}
        else:
            skipped += 1  # a different relation would need new reviewer-supplied evidence, which is not recorded
            continue
        ctx = "\n\n".join(source_block(s["label"], store().chunk(s["chunk_id"])) for s in card["sources"])
        vids = [s["version_id"] for s in card["sources"]]
        with store().conn() as c:
            by = {x[0] for x in c.execute("SELECT created_by FROM versions WHERE id IN (SELECT value FROM json_each(?))",
                                          (json.dumps(vids),))}
        row = {"instruction": CARD_SYSTEM, "context": ctx, "output": json.dumps(out, ensure_ascii=False),
               "review_id": r["id"], "discovery_id": r["discovery_id"], "reason": r["reason"]}
        # synthetic only if every source came from the seeded sample corpus; otherwise a human must check for personal data
        row.update({"synthetic_or_deidentified": True} if by == {"seed"} else {"requires_deidentification_review": True})
        rows.append(row)
    return {"rows": rows, "skipped": skipped,
            "note": "Approved, verified reviewer corrections only. Upload to Adaption only with operator approval."}


def _cited(ins: dict) -> set:
    ids = set()
    for k in ("current_problem", "past_problem", "why_relevant"):
        ids |= set((ins.get(k) or {}).get("ids") or [])
    for t in ins.get("tried") or []:
        ids |= set(t.get("ids") or [])
    return ids


@app.get("/learning")
def learning():
    from . import policy
    root = ROOT / "adapt"
    man = json.loads((root / "manifest.json").read_text(encoding="utf-8")) if (root / "manifest.json").exists() else {}
    results = []
    for f in sorted((root / "results").glob("*.json")) if (root / "results").exists() else []:
        results.append(json.loads(f.read_text(encoding="utf-8")))
    rec = policy.active_record(DATA)
    return {"active_policy": rec["id"] if rec else None, "experiment": bool(rec and rec.get("experiment")),
            "active_record": rec, "effective_policy": policy.active_id(DATA),
            "override_source": policy.override_source(DATA), "policies": policy.available(), "manifest": man,
            "results": results, "generation": {**echo_ai.info(), "usage": dict(echo_ai.USAGE)},
            "verifier": {"enabled": verifier.ENABLED, "set": verifier.SET_ID or None}}


class PolicyChoice(BaseModel):
    id: str | None = Field(None, pattern="^[a-z0-9_-]{1,40}$")
    experiment: bool = False


@app.post("/learning/policy")
def set_policy(request: Request, body: PolicyChoice):
    from . import policy
    f = DATA / "active_policy.json"
    if not body.id:
        f.unlink(missing_ok=True)  # rollback to no worked examples is always allowed
        return {"active_policy": None, "experiment": False}
    if policy.load(body.id) is None:
        raise HTTPException(404, "Unknown policy")
    d = policy.decision(body.id)
    if d["status"] != "promoted" and not body.experiment:
        raise HTTPException(409, f"Policy {body.id} is {d['status']}, not promoted"
                            + (f": {d['reason']}" if d["reason"] else "")
                            + ". Activate it only as an explicit experiment (experiment: true).")
    exp = d["status"] != "promoted"
    ops.atomic_write(f, json.dumps({"id": body.id, "experiment": exp, "activated_by": _user(request),
                                    "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}))
    return {"active_policy": body.id, "experiment": exp}


@app.post("/versions/{vid}/rescan")
def rescan(vid: str):
    v = _404(store().version, vid)
    if v["archived"]:
        raise HTTPException(422, "Restore this document before rescanning.")
    enqueue(vid, True, rescan=True)
    return {"ok": True}


@app.post("/embeddings/retry")
def retry_embeddings():
    vids = store().versions_needing_embeddings(EMBED.model) if EMBED.model else []
    return {"queued": sum(enqueue(v, False) for v in vids)}


@app.get("/graph")
def knowledge_graph(project: str | None = None, limit: int = 150):
    if not graph().enabled:
        return {"enabled": False, "reason": graph().status().get("reason"), "nodes": [], "edges": []}
    return {"enabled": True, **graph().graph(store(), project, min(max(limit, 10), 400))}


@app.get("/facts")
def fact_list(q: str | None = None, project: str | None = None):
    if not facts().enabled:
        return {"enabled": False, "reason": facts().status().get("reason"), "facts": []}
    items = facts().search(store(), q, 15, project) if q and q.strip() else facts().facts(store(), project)
    seen, unique = set(), []  # the extractor sometimes states the same fact twice for one source
    for f in items:
        key = (f.get("fact"), f.get("valid_at"), f.get("invalid_at"), tuple(f.get("source_versions") or []))
        if key not in seen:
            seen.add(key)
            unique.append(f)
    return {"enabled": True, "facts": unique}


@app.get("/facts/changes")
def fact_changes():
    if not facts().enabled:
        return {"enabled": False, "reason": facts().status().get("reason"), "changes": []}
    return {"enabled": True, "changes": facts().changes(store())}


@app.get("/timeline")
def timeline(project: str | None = None):
    return store().timeline(project)


# ---------- UI ----------
@app.get("/")
@app.get("/index.html")
def index():
    f = UI / "index.html"
    if not f.exists():
        return JSONResponse({"detail": "UI not built: npm --prefix frontend run build"}, status_code=404)
    return FileResponse(f)


@app.get("/favicon.svg")
def favicon():
    f = UI / "favicon.svg"
    if not f.exists():
        raise HTTPException(404)
    return FileResponse(f)


@app.get("/assets/{name}")
def asset(name: str):
    f = (UI / "assets" / name).resolve()
    if f.parent != (UI / "assets").resolve() or not f.is_file():
        raise HTTPException(404)
    return FileResponse(f)


def main():
    import shutil

    import uvicorn
    cmd = sys.argv[1] if len(sys.argv) > 1 else "serve"
    DATA.mkdir(parents=True, exist_ok=True)
    if cmd == "reset":
        if input(f"Delete all Echo data in {DATA}? type yes: ").strip() == "yes":
            shutil.rmtree(DATA)
            print("Removed.")
        return
    if cmd == "seed":
        print(seed())
        _POOL.shutdown(wait=True)
        return
    creds = bootstrap_users()
    port = int(os.environ.get("PORT", "8000"))
    host = os.environ.get("ECHO_HOST", "127.0.0.1")
    print(f"ECHO on http://{host if host != '0.0.0.0' else '127.0.0.1'}:{port}  version {VERSION}\n"
          f"  login: user demo, password {'from ECHO_DEMO_PASSWORD' if creds['from_env'] else 'in ' + str(DATA / 'demo-login.txt')}\n"
          f"  AI: {echo_ai.info()}  embeddings: {EMBED.model or 'off'}", flush=True)
    uvicorn.run(app, host=host, port=port, log_level="warning")


if __name__ == "__main__":
    main()
