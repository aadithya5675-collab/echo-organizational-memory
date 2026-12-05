"""Temporal fact memory: a Graphiti (Zep, Apache-2.0) adapter with the embedded relate-db, local Ollama LLM/embedder.

Each Echo version becomes one Graphiti episode (episode name = version id), so every extracted fact maps back to the
Echo versions that support it. Graphiti is asyncio: one private event loop in a daemon thread; writes are serialized.
Nothing here raises to callers: failures return "failed"/[] and set `last_error` (class + short message, no document text).
"""
import asyncio
import json
import logging
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

from .ingest import withhold_instructions
from .ops import atomic_write

GROUP = "main"
OLLAMA = os.environ.get("ECHO_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
WRITE_TIMEOUT, READ_TIMEOUT = 900, 120


def _dt(d):
    return d.isoformat() if d else None


def _span(f):  # (start, end) as comparable iso strings; None start = unbounded past, None end = unbounded future
    return f["valid_at"] or "", f["invalid_at"] or "￿"


class FactMemory:
    def __init__(self, root: Path, enabled: bool | None = None, model: str | None = None):
        self.root, self.model = Path(root), model or os.environ.get("ECHO_FACTS_MODEL", "qwen3:8b")
        self.last_error: str | None = None
        self._reason = ""
        if enabled is None:
            flag = os.environ.get("ECHO_FACTS", "1").strip().lower()
            enabled = flag not in ("0", "off", "false", "no") and os.environ.get("ECHO_LLM_PROVIDER", "ollama").lower() != "off"
            if not enabled:
                self._reason = "disabled by ECHO_FACTS or ECHO_LLM_PROVIDER=off"
            else:
                try:
                    import graphiti_core  # noqa: F401
                except Exception:
                    enabled, self._reason = False, "graphiti-core is not installed"
        elif not enabled:
            self._reason = "disabled"
        self.enabled = bool(enabled)
        self._g = None  # Graphiti instance, created lazily on the private loop
        self._loop: asyncio.AbstractEventLoop | None = None
        self._lock, self._wlock = threading.Lock(), threading.Lock()
        self._map_path = self.root / "facts-episodes.json"

    # ---------- plumbing ----------
    def _fail(self, e: Exception):
        self.last_error = f"{type(e).__name__}: {str(e)[:120]}"

    def _run(self, coro, timeout):
        with self._lock:
            if self._loop is None:
                self._loop = asyncio.new_event_loop()
                threading.Thread(target=self._loop.run_forever, daemon=True, name="echo-facts").start()
        return asyncio.run_coroutine_threadsafe(coro, self._loop).result(timeout)

    async def _graph(self):
        if self._g is None:
            os.environ["GRAPHITI_TELEMETRY_ENABLED"] = "false"
            from graphiti_core import Graphiti
            from graphiti_core.cross_encoder.openai_reranker_client import OpenAIRerankerClient
            from graphiti_core.driver.relate_driver import RelateDriver
            from graphiti_core.embedder.openai import OpenAIEmbedder, OpenAIEmbedderConfig
            from graphiti_core.llm_client.config import LLMConfig
            from graphiti_core.llm_client.openai_generic_client import OpenAIGenericClient
            for n in ("graphiti_core", "neo4j", "httpx", "openai"):
                logging.getLogger(n).setLevel(logging.ERROR)
            self.root.mkdir(parents=True, exist_ok=True)
            cfg = LLMConfig(api_key="ollama", model=self.model, small_model=self.model, base_url=OLLAMA + "/v1", temperature=0)
            llm = OpenAIGenericClient(config=cfg)
            create = llm.client.chat.completions.create  # qwen3 "thinks" by default on /v1 (minutes per episode): turn it off

            async def no_think(*a, **kw):
                return await create(*a, **{**kw, "extra_body": {"reasoning_effort": "none"}})
            llm.client.chat.completions.create = no_think
            g = Graphiti(graph_driver=RelateDriver(str(self.root / "facts.relate")), llm_client=llm,
                         embedder=OpenAIEmbedder(OpenAIEmbedderConfig(api_key="ollama", embedding_model="all-minilm",
                                                                      embedding_dim=384, base_url=OLLAMA + "/v1")),
                         cross_encoder=OpenAIRerankerClient(config=cfg))
            await g.build_indices_and_constraints()
            self._g = g
        return self._g

    def _map(self) -> dict:
        try:
            return json.loads(self._map_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def _save_map(self, m: dict):
        self.root.mkdir(parents=True, exist_ok=True)
        atomic_write(self._map_path, json.dumps(m))

    # ---------- graph reads (overridable in tests) ----------
    @staticmethod
    def _norm(e, names: dict) -> dict:
        return {"uuid": e.uuid, "fact": e.fact, "valid_at": _dt(e.valid_at), "invalid_at": _dt(e.invalid_at),
                "expired_at": _dt(e.expired_at), "episodes": list(e.episodes or []),
                "subject": names.get(e.source_node_uuid, ""), "object": names.get(e.target_node_uuid, "")}

    async def _names(self, g, edges) -> dict:
        from graphiti_core.nodes import EntityNode
        ids = list({u for e in edges for u in (e.source_node_uuid, e.target_node_uuid)})
        return {n.uuid: n.name for n in await EntityNode.get_by_uuids(g.driver, ids)} if ids else {}

    async def _a_all(self) -> list[dict]:
        from graphiti_core.edges import EntityEdge
        g = await self._graph()
        edges = await EntityEdge.get_by_group_ids(g.driver, [GROUP])
        names = await self._names(g, edges)
        return [self._norm(e, names) for e in edges]

    async def _a_search(self, query: str, k: int) -> list[dict]:
        g = await self._graph()
        edges = await g.search(query, group_ids=[GROUP], num_results=k)
        names = await self._names(g, edges)
        return [self._norm(e, names) for e in edges]

    async def _a_add(self, **kw) -> str:
        g = await self._graph()
        from graphiti_core.nodes import EpisodeType
        r = await g.add_episode(source=EpisodeType.text, group_id=GROUP, **kw)
        return r.episode.uuid

    async def _a_remove(self, uuid: str):
        await (await self._graph()).remove_episode(uuid, group_id=GROUP)

    # ---------- public API ----------
    def status(self) -> dict:
        out = {"enabled": self.enabled, "model": self.model, "episodes": len(self._map()), "facts": 0, "invalidated": 0,
               "last_error": self.last_error}
        if not self.enabled:
            out["reason"] = self._reason
            return out
        try:  # short wait: while an episode is being extracted the loop is busy; show the last known counts
            allf = self._run(self._a_all(), 2)
            self._counts = (len(allf), sum(1 for f in allf if f["invalid_at"] or f["expired_at"]))
        except Exception as e:
            if type(e).__name__ != "TimeoutError":
                self._fail(e)
                out["last_error"] = self.last_error
        out["facts"], out["invalidated"] = getattr(self, "_counts", (0, 0))
        return out

    def add_version(self, store, vid: str) -> str:
        if not self.enabled:
            return "off"
        try:
            with self._wlock:
                m = self._map()
                if vid in m.values():
                    return "done"
                v = store.version(vid)
                chunks = store.chunks_of(vid)
                if not chunks:
                    return "failed"
                body = "\n\n".join(withhold_instructions(c["text"]) if c["flagged"] else c["text"] for c in chunks)
                day = v["occurred_at"] or v["created_at"]
                ref = datetime.fromisoformat(day)
                if ref.tzinfo is None:
                    ref = ref.replace(tzinfo=timezone.utc)
                uuid = self._run(self._a_add(name=vid, episode_body=body, reference_time=ref,
                                             source_description=f"{v['project']} · {v['title']} · v{v['n']}"), WRITE_TIMEOUT)
                m[uuid] = vid
                self._save_map(m)
            return "done"
        except Exception as e:
            self._fail(e)
            return "failed"

    def remove_version(self, vid: str) -> None:
        if not self.enabled:
            return
        try:
            with self._wlock:
                m = self._map()
                for uuid in [u for u, v in m.items() if v == vid]:
                    self._run(self._a_remove(uuid), WRITE_TIMEOUT)
                    m.pop(uuid)
                self._save_map(m)
        except Exception as e:
            self._fail(e)

    def _shape(self, store, raw: list[dict]) -> list[dict]:
        m, cache, out = self._map(), {}, []

        def alive(vid):  # version info if it still exists and its document is not archived
            if vid not in cache:
                try:
                    v = store.version(vid)
                    cache[vid] = None if v["archived"] else v
                except KeyError:
                    cache[vid] = None
            return cache[vid]

        for f in raw:
            vs = [v for v in dict.fromkeys(m.get(u) for u in f["episodes"]) if v and alive(v)]
            if not vs:
                continue
            out.append({"id": f["uuid"], "fact": f["fact"], "valid_at": f["valid_at"], "invalid_at": f["invalid_at"],
                        "expired_at": f["expired_at"], "subject": f["subject"], "object": f["object"], "source_versions": vs,
                        "status": "invalidated" if f["invalid_at"] or f["expired_at"] else "valid",
                        "_docs": {cache[v]["doc_id"] for v in vs}, "_projects": {cache[v]["project"] for v in vs}})
        return out

    @staticmethod
    def _public(fs):
        return [{k: v for k, v in f.items() if not k.startswith("_")} for f in fs]

    def search(self, store, query: str, k: int = 10, project: str | None = None) -> list[dict]:
        if not self.enabled:
            return []
        try:
            matches = self._shape(store, self._run(self._a_search(query, k), READ_TIMEOUT))
            if project:
                matches = [f for f in matches if project in f["_projects"]]
            return self._public(matches)
        except Exception as e:
            self._fail(e)
            return []

    def _all(self, store, project=None) -> list[dict]:
        fs = self._shape(store, self._run(self._a_all(), READ_TIMEOUT))
        if project:
            fs = [f for f in fs if project in f["_projects"]]
        return sorted(fs, key=lambda f: f["valid_at"] or "")

    def facts(self, store, project: str | None = None, limit: int = 300) -> list[dict]:
        if not self.enabled:
            return []
        try:
            return self._public(self._all(store, project)[:limit])
        except Exception as e:
            self._fail(e)
            return []

    def changes(self, store) -> list[dict]:
        if not self.enabled:
            return []
        try:
            fs = self._all(store)
        except Exception as e:
            self._fail(e)
            return []
        out = []
        for old in (f for f in fs if f["status"] == "invalidated"):
            cut = old["invalid_at"] or old["expired_at"] or ""
            later = [f for f in fs if f["status"] == "valid" and f["subject"].lower() == old["subject"].lower()
                     and (f["valid_at"] or "") >= cut[:10] and f["id"] != old["id"]]
            new = min(later, key=lambda f: f["valid_at"] or "", default=None)
            out.append({"kind": "invalidated", "old": self._public([old])[0], "new": self._public([new])[0] if new else None})
        live = [f for f in fs if f["status"] == "valid"]
        for i, a in enumerate(live):
            for b in live[i + 1:]:
                if (a["subject"].lower(), a["object"].lower()) == (b["subject"].lower(), b["object"].lower()) and a["subject"] \
                        and a["fact"].strip().lower() != b["fact"].strip().lower() and a["_docs"].isdisjoint(b["_docs"]) \
                        and _span(a)[0] < _span(b)[1] and _span(b)[0] < _span(a)[1]:
                    out.append({"kind": "possible conflict — needs review", "facts": self._public([a, b])})
        return out

    def close(self) -> None:
        try:
            if self._g is not None and self._loop:
                self._run(self._g.close(), 20)
            if self._loop:
                self._loop.call_soon_threadsafe(self._loop.stop)
        except Exception as e:
            self._fail(e)
