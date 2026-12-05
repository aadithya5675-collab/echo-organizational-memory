"""Knowledge-graph adapter over LightRAG (HKUDS, MIT): entities + relations extracted by a local Ollama model from
Echo's OWN chunks. The graph only adds retrieval/discovery signals; every id it returns is an Echo chunk/version id
inside the caller's scope, so citations and scope rules stay Echo's.

LightRAG is asyncio: one private event loop in a daemon thread owns the instance; callers block on futures.
"""
import asyncio
import json
import logging
import os
import threading
import time
from importlib.util import find_spec
from pathlib import Path

from .ingest import withhold_instructions
from .ops import atomic_write

OLLAMA = os.environ.get("ECHO_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
SEP = "<SEP>"
INDEX_TIMEOUT, QUERY_TIMEOUT = 900, 60


def _err(e: Exception) -> str:  # class + short message only, never document text
    return f"{type(e).__name__}: {str(e)[:120]}"


class KnowledgeGraph:
    def __init__(self, root: Path, enabled: bool | None = None, model: str | None = None):
        self.dir = Path(root) / "lightrag"
        self.model = model or os.environ.get("ECHO_GRAPH_MODEL", "qwen3:8b")
        self.reason = None
        if enabled is None:
            enabled = os.environ.get("ECHO_GRAPH", "1").lower() not in ("0", "off", "false", "no")
            if not enabled:
                self.reason = "ECHO_GRAPH is off"
            elif os.environ.get("ECHO_LLM_PROVIDER", "ollama").lower() == "off":
                enabled, self.reason = False, "ECHO_LLM_PROVIDER is off"
            elif find_spec("lightrag") is None:
                enabled, self.reason = False, "lightrag is not installed"
        elif not enabled:
            self.reason = "disabled"
        self.enabled = bool(enabled)
        self.last_error: str | None = None
        self._rag = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._start = threading.Lock()  # guards loop/rag creation
        self._write = threading.Lock()  # serialises index/remove
        self._idx_lock = threading.Lock()
        self._idx: dict[str, dict[str, str]] | None = None  # version id -> {lightrag chunk id: echo chunk id}

    # ---------- plumbing ----------
    def _run(self, coro, timeout: float):
        with self._start:
            if self._loop is None:
                self._loop = asyncio.new_event_loop()
                threading.Thread(target=self._loop.run_forever, daemon=True, name="echo-graph").start()
        return asyncio.run_coroutine_threadsafe(coro, self._loop).result(timeout=timeout)

    async def _get_rag(self):
        if self._rag is None:
            from lightrag import LightRAG
            from lightrag.llm.ollama import ollama_embed, ollama_model_complete
            from lightrag.utils import EmbeddingFunc
            logging.getLogger("lightrag").setLevel(logging.ERROR)
            self.dir.mkdir(parents=True, exist_ok=True)
            rag = LightRAG(
                working_dir=str(self.dir), llm_model_func=ollama_model_complete, llm_model_name=self.model,
                llm_model_kwargs={"host": OLLAMA, "options": {"num_ctx": 8192, "think": False, "temperature": 0}},
                embedding_func=EmbeddingFunc(  # .func: the undecorated function (the decorated one asserts 1024 dims)
                    embedding_dim=384, max_token_size=512, model_name="all-minilm",
                    func=lambda texts, **kw: ollama_embed.func(texts, embed_model="all-minilm", host=OLLAMA)))
            await rag.initialize_storages()
            self._rag = rag
        return self._rag

    def _index(self) -> dict:
        with self._idx_lock:
            if self._idx is None:
                f = self.dir / "echo_index.json"
                try:
                    self._idx = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
                except (OSError, ValueError):
                    self._idx = {}
            return self._idx

    def _save_index(self):
        with self._idx_lock:
            self.dir.mkdir(parents=True, exist_ok=True)
            atomic_write(self.dir / "echo_index.json", json.dumps(self._idx))

    def _owner(self) -> dict[str, tuple[str, str]]:
        """lightrag chunk id -> (echo chunk id, version id) over every indexed version."""
        return {lr: (cid, vid) for vid, m in list(self._index().items()) for lr, cid in m.items()}

    @staticmethod
    def _srcs(item: dict) -> list[str]:
        return [s for s in str(item.get("source_id") or "").split(SEP) if s]

    # ---------- public API ----------
    def status(self) -> dict:
        out = {"enabled": self.enabled, "model": self.model, "last_error": self.last_error, "indexed_versions": 0,
               "nodes": 0, "edges": 0}
        if not self.enabled:
            out["reason"] = self.reason or "disabled"
            return out
        out["indexed_versions"] = len(self._index())
        if self._rag is not None:
            try:
                g = self._rag.chunk_entity_relation_graph._graph
                out["nodes"], out["edges"] = g.number_of_nodes(), g.number_of_edges()
            except Exception as e:  # noqa: BLE001
                out["last_error"] = _err(e)
        return out

    def index_version(self, store, vid: str) -> str:
        if not self.enabled:
            return "off"
        try:
            with self._write:
                if vid in self._index():
                    return "done"
                chunks = store.chunks_of(vid)
                if not chunks:
                    return "failed"
                texts = [withhold_instructions(c["text"]) if c["flagged"] else c["text"] for c in chunks]
                from lightrag.utils import sanitize_text_for_encoding
                from lightrag.utils_pipeline import make_custom_chunk_id
                owner = {make_custom_chunk_id(vid, sanitize_text_for_encoding(t)): c["id"] for t, c in zip(texts, chunks) if t}

                async def go():
                    rag = await self._get_rag()
                    await rag.ainsert_custom_chunks("\n\n".join(texts), texts, doc_id=vid)
                self._run(go(), INDEX_TIMEOUT)
                self._index()[vid] = owner
                self._save_index()
            return "done"
        except Exception as e:  # noqa: BLE001
            self.last_error = _err(e)
            return "failed"

    def remove_version(self, vid: str) -> None:
        if not self.enabled:
            return
        try:
            with self._write:
                async def go():
                    await (await self._get_rag()).adelete_by_doc_id(vid)
                self._run(go(), INDEX_TIMEOUT)
                self._index().pop(vid, None)
                self._save_index()
        except Exception as e:  # noqa: BLE001
            self.last_error = _err(e)

    def query(self, store, text: str, versions: dict, k: int = 8, timeout: float | None = None) -> dict:
        out = {"chunks": [], "entities": [], "relations": [], "ms": 0.0}
        if not self.enabled or not versions:
            return out
        t0 = time.perf_counter()
        try:
            from lightrag import QueryParam

            async def go():
                rag = await self._get_rag()
                return await rag.aquery_data(text, param=QueryParam(mode="hybrid", top_k=10, chunk_top_k=k, enable_rerank=False))
            data = (self._run(go(), timeout or QUERY_TIMEOUT) or {}).get("data") or {}
            owner = self._owner()
            ok = lambda lr: lr in owner and owner[lr][1] in versions  # noqa: E731
            seen = set()
            for ch in data.get("chunks", []):
                lr = ch.get("chunk_id")
                if ok(lr) and owner[lr][0] not in seen:
                    seen.add(owner[lr][0])
                    out["chunks"].append({"chunk_id": owner[lr][0], "rank": len(out["chunks"]) + 1, "version_id": owner[lr][1]})
            out["chunks"] = out["chunks"][:k]
            out["entities"] = [{"name": e["entity_name"], "type": e.get("entity_type"), "description": e.get("description")}
                               for e in data.get("entities", []) if any(ok(s) for s in self._srcs(e))]
            out["relations"] = [{"source": r["src_id"], "target": r["tgt_id"], "description": r.get("description")}
                                for r in data.get("relationships", []) if any(ok(s) for s in self._srcs(r))]
        except Exception as e:  # noqa: BLE001
            self.last_error = _err(e)
            out.update(chunks=[], entities=[], relations=[])
        out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
        return out

    def _nodes_edges(self, vids: set[str]):
        """(nodes, edges) of the stored graph, each with the in-scope versions that evidence it (empty ones dropped)."""
        owner = self._owner()
        g = self._rag.chunk_entity_relation_graph._graph

        def vers(d):
            return sorted({owner[s][1] for s in self._srcs(d) if s in owner and owner[s][1] in vids})

        async def go():  # on the loop thread, so no write races the read
            nodes = {n: {**d, "versions": vers(d)} for n, d in g.nodes(data=True)}
            edges = [(a, b, {**d, "versions": vers(d)}) for a, b, d in g.edges(data=True)]
            return nodes, edges
        nodes, edges = self._run(go(), QUERY_TIMEOUT)
        return {n: d for n, d in nodes.items() if d["versions"]}, [e for e in edges if e[2]["versions"]]

    def neighbors_for_versions(self, store, vids: list[str]) -> dict:
        out = {"entities": []}
        if not self.enabled:
            return out
        try:
            if self._rag is None:
                self._run(self._get_rag(), QUERY_TIMEOUT)
            nodes, _ = self._nodes_edges(set(store.eligible(history=True)) | set(vids))
            mine = set(vids)
            for n, d in nodes.items():
                if mine & set(d["versions"]) and (others := [v for v in d["versions"] if v not in mine]):
                    out["entities"].append({"name": n, "type": d.get("entity_type"), "versions": others})
        except Exception as e:  # noqa: BLE001
            self.last_error = _err(e)
            out["entities"] = []
        return out

    def graph(self, store, project: str | None = None, limit: int = 150) -> dict:
        out = {"nodes": [], "edges": []}
        if not self.enabled:
            return out
        try:
            if self._rag is None:
                self._run(self._get_rag(), QUERY_TIMEOUT)
            elig = store.eligible()
            nodes, edges = self._nodes_edges(set(elig))
            proj = lambda d: sorted({elig[v]["project"] for v in d["versions"]})  # noqa: E731
            if project:
                nodes = {n: d for n, d in nodes.items() if project in proj(d)}
            edges = [e for e in edges if e[0] in nodes and e[1] in nodes]
            deg: dict[str, int] = {n: 0 for n in nodes}
            for a, b, _ in edges:
                deg[a] += 1
                deg[b] += 1
            top = sorted(nodes, key=lambda n: (-deg[n], n))[:limit]
            keep = set(top)
            out["nodes"] = [{"id": n, "type": nodes[n].get("entity_type"), "description": nodes[n].get("description"),
                             "degree": deg[n], "projects": proj(nodes[n]), "versions": nodes[n]["versions"]} for n in top]
            out["edges"] = [{"source": a, "target": b, "description": d.get("description"), "weight": d.get("weight", 1.0),
                             "versions": d["versions"]} for a, b, d in edges if a in keep and b in keep]
        except Exception as e:  # noqa: BLE001
            self.last_error = _err(e)
            out = {"nodes": [], "edges": []}
        return out

    def close(self) -> None:
        if self._loop is None:
            return
        try:
            if self._rag is not None:
                self._run(self._rag.finalize_storages(), 60)
        except Exception as e:  # noqa: BLE001
            self.last_error = _err(e)
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._loop = self._rag = None
