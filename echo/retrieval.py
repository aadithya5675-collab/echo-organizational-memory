"""Echo retrieval: FTS5 BM25 (lexical) + local embeddings with exhaustive cosine (semantic), fused by Reciprocal
Rank Fusion. Both lists are filtered to the caller's eligible versions *before* ranking. Scores are ranks, not
calibrated confidence.

Embeddings: Ollama `POST /api/embed` with ECHO_EMBED_MODEL (default all-minilm: 384 dims, 512-token context, refuses
longer input because we send truncate=false). Off or unreachable -> lexical-only, reported as such.
"""
import json
import os
import re
import threading
import time
import unicodedata

import httpx
import numpy as np

from .store import Store

OLLAMA = os.environ.get("ECHO_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
STOP = set("""a about above after again against all also am an and any are as at be because been before being below
between both but by can could did do does doing down during each few for from further had has have having he her here
hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our ours
out over own same she should so some such than that the their theirs them then there these they this those through to
too under until up very was we were what when where which while who whom why will with would you your yours
was were tell know please show give find get any anything something did does done happen happened""".split())
RRF_K = 60


def embed_model() -> str | None:
    m = os.environ.get("ECHO_EMBED_MODEL", "all-minilm")
    return None if m.lower() in ("", "off", "none") else m


class Embedder:
    """Batches to Ollama; remembers whether the last call worked so the status page can say which mode is live."""

    def __init__(self):
        self.model = embed_model()
        self.ok: bool | None = None
        self.error: str | None = None
        self._lock = threading.Semaphore(2)

    def __call__(self, texts: list[str]) -> np.ndarray:
        if not self.model:
            raise RuntimeError("embeddings off")
        out = []
        with self._lock:
            try:
                for i in range(0, len(texts), 16):
                    r = httpx.post(f"{OLLAMA}/api/embed", json={"model": self.model, "input": texts[i:i + 16],
                                                                "truncate": False, "keep_alive": "60m"}, timeout=60)
                    r.raise_for_status()
                    out.extend(r.json()["embeddings"])
                v = np.asarray(out, dtype=np.float32)
            except (httpx.HTTPError, KeyError, TypeError, ValueError) as e:
                self.ok, self.error = False, type(e).__name__
                raise RuntimeError(f"embedding failed: {type(e).__name__}") from None
        if v.ndim != 2 or len(v) != len(texts) or not v.shape[1] or not np.isfinite(v).all():
            self.ok, self.error = False, "bad vectors"
            raise RuntimeError("embedding returned invalid vectors")
        norms = np.linalg.norm(v, axis=1, keepdims=True)
        self.ok, self.error = True, None
        return v / np.where(norms == 0, 1, norms)


EMBED = Embedder()


def index_version(store: Store, vid: str, embed=None) -> str:
    """Embed every chunk of a version (title + heading + text, the same string FTS indexes). Status: done|failed|off."""
    embed = embed or EMBED
    if not embed.model:
        store.set_status(vid, embed_status="off")
        return "off"
    v = store.version(vid)
    chunks = store.chunks_of(vid)
    sents = [(c["id"], i, s) for c in chunks for i, s in enumerate(sentences(c["text"]))]
    try:
        vecs = embed([f"{v['title']}\n{c['heading'] or ''}\n{c['text']}" for c in chunks])
        svecs = embed([s for _, _, s in sents]) if sents else []
    except RuntimeError:
        store.set_status(vid, embed_status="failed")
        return "failed"
    store.save_embeddings([(c["id"], vecs[i].tobytes(), embed.model) for i, c in enumerate(chunks)],
                          [(cid, i, s, svecs[k].tobytes(), embed.model) for k, (cid, i, s) in enumerate(sents)])
    store.set_status(vid, embed_status="done")
    return "done"


META_RE = re.compile(r"^(date|dates|author|authors|attendees|owner|from|to|cc|subject|status|project|reviewer|"
                     r"decision date|kind|time|location)\s*:", re.I)


def sentences(text: str, min_words: int = 5) -> list[str]:
    """Sentences used for discovery matching. Very short ones and metadata lines (date, author, attendees...) carry no
    problem description and would make unrelated records look alike."""
    return [s for s in re.split(r"(?<=[.!?;])\s+", " ".join(text.split()))
            if len(s.split()) >= min_words and not META_RE.match(s)][:60]


def terms(text: str) -> list[str]:
    seen, out = set(), []
    folded = "".join(ch for ch in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(ch))
    for t in re.findall(r"[^\W_]+", folded):  # same folding as FTS5 unicode61 (remove_diacritics)
        if len(t) > 1 and t not in STOP and t not in seen:
            seen.add(t)
            out.append(t)
    return out


def fts_query(text: str, cap: int = 32) -> str | None:
    """User text -> a safe FTS5 expression: quoted terms joined by OR. No user-supplied FTS syntax survives."""
    ts = terms(text)[:cap]
    return " OR ".join(f'"{t}"' for t in ts) or None


def lexical(store: Store, text: str, versions: dict, limit: int = 30) -> list[dict]:
    q = fts_query(text)
    if not q or not versions:
        return []
    with store.conn() as c:
        rows = c.execute("SELECT f.chunk_id, bm25(chunks_fts) AS s FROM chunks_fts f JOIN chunks c ON c.id=f.chunk_id"
                         " WHERE chunks_fts MATCH ? AND c.version_id IN (SELECT value FROM json_each(?))"
                         " ORDER BY s LIMIT ?", (q, json.dumps(list(versions)), limit)).fetchall()
    return [{"chunk_id": r["chunk_id"], "bm25": round(-r["s"], 3)} for r in rows]  # FTS5: lower is better


def semantic(store: Store, qvec: np.ndarray | None, versions: dict, limit: int = 30) -> list[dict]:
    if qvec is None or not versions or not EMBED.model:
        return []
    with store.conn() as c:
        rows = c.execute("SELECT id, emb FROM chunks WHERE emb_model=? AND length(emb)=? AND version_id IN"
                         " (SELECT value FROM json_each(?))",
                         (EMBED.model, qvec.size * np.dtype(np.float32).itemsize, json.dumps(list(versions)))).fetchall()
    if not rows:
        return []
    m = np.frombuffer(b"".join(r["emb"] for r in rows), dtype=np.float32).reshape(len(rows), -1)
    sims = m @ qvec
    top = np.argsort(-sims)[:limit]
    return [{"chunk_id": rows[i]["id"], "cosine": round(float(sims[i]), 4)} for i in top]


def query_vec(text: str) -> np.ndarray | None:
    if not EMBED.model:
        return None
    try:
        return EMBED([text])[0]
    except RuntimeError:
        return None


def search(store: Store, text: str, versions: dict, k: int = 8, per_version: int = 3, qvec="auto",
           use: tuple = ("lexical", "semantic"), graph: list[str] | None = None) -> dict:
    """Hybrid search. Returns {hits: [...], mode, timings}. Each hit: chunk + version metadata + rank signals.
    `graph`: Echo chunk ids ranked by the LightRAG knowledge graph (already restricted to `versions` by the caller),
    fused as a third list."""
    t0 = time.perf_counter()
    lex = lexical(store, text, versions) if "lexical" in use else []
    t1 = time.perf_counter()
    if "semantic" not in use:
        qvec = None
    elif isinstance(qvec, str):
        qvec = query_vec(text) if versions else None
    sem = semantic(store, qvec, versions)
    t2 = time.perf_counter()
    fused: dict[str, dict] = {}
    graph_ids = list(dict.fromkeys(graph or []))
    ids = list(dict.fromkeys([h["chunk_id"] for h in lex + sem] + graph_ids))
    chunks = store.chunks_by_ids(ids, include_archived=False)
    gl = [{"chunk_id": cid} for cid in graph_ids if cid in chunks and chunks[cid]["version_id"] in versions]
    for name, lst in (("lexical", lex), ("semantic", sem), ("graph", gl)):
        for rank, h in enumerate(lst, 1):
            f = fused.setdefault(h["chunk_id"], {"chunk_id": h["chunk_id"], "rrf": 0.0})
            f["rrf"] += 1 / (RRF_K + rank)
            f[f"{name}_rank"] = rank
            f.update({kk: vv for kk, vv in h.items() if kk != "chunk_id"})
    order = sorted(fused.values(), key=lambda f: -f["rrf"])
    hits, count = [], {}
    for f in order:
        ch = chunks.get(f["chunk_id"])
        if ch is None:
            continue  # removed or archived after the rank lists were produced
        vid = ch["version_id"]
        if count.get(vid, 0) >= per_version:
            continue  # diversity: at most `per_version` chunks from one version
        count[vid] = count.get(vid, 0) + 1
        hits.append({**f, **ch, "rrf": round(f["rrf"], 5)})
        if len(hits) >= k:
            break
    mode = ("hybrid (BM25 + embeddings, RRF)" if sem and lex else "semantic (embeddings)" if sem else
            "lexical (BM25)" + ("" if EMBED.model is None or "semantic" not in use else " - embeddings unavailable"))
    if gl:
        mode = mode.replace(", RRF)", " + knowledge graph, RRF)") if "RRF" in mode else mode + " + knowledge graph"
    return {"hits": hits, "mode": mode, "lexical": len(lex), "semantic": len(sem), "graph": len(gl),
            "ms": {"lexical": round((t1 - t0) * 1000, 1), "semantic": round((t2 - t1) * 1000, 1)}}
