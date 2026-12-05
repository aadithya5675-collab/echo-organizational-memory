"""Echo storage: one SQLite file (WAL) holding documents, immutable versions, located chunks, an FTS5 index,
optional embeddings, pattern-extracted memory items and discovery cards.

- A document is a logical record (`doc_key`, project). Each upload of new content is a new immutable version; the
  previous one is kept and marked superseded (never overwritten). Identical content on the same document is a no-op.
- Writes are one transaction: version + chunks + FTS rows + memory items, or nothing.
- Every read goes through `eligible()` which applies the workspace scope, archive flag and current/as-of versions.
"""
import hashlib
import json
import re
import sqlite3
import uuid
from contextlib import closing, contextmanager
from datetime import date, datetime, timezone
from pathlib import Path

from .ingest import KINDS, IngestError, chunk, clean

WORKSPACE = "main"  # one shared, authenticated demo workspace (no multi-tenancy is claimed)
MAX_CHUNKS = 20_000  # workspace capacity: keeps exhaustive vector search and FTS bounded

SCHEMA = """
CREATE TABLE IF NOT EXISTS documents(
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL, doc_key TEXT NOT NULL, project TEXT NOT NULL,
  active_version TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, UNIQUE(workspace, doc_key));
CREATE TABLE IF NOT EXISTS versions(
  id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, n INTEGER NOT NULL,
  title TEXT NOT NULL, kind TEXT NOT NULL, occurred_at TEXT, author TEXT, source_name TEXT, source_type TEXT,
  sha256 TEXT NOT NULL, chars INTEGER NOT NULL, pages INTEGER, supersedes TEXT, note TEXT,
  created_at TEXT NOT NULL, created_by TEXT, embed_status TEXT NOT NULL DEFAULT 'pending',
  discovery_status TEXT NOT NULL DEFAULT 'skipped', discovery_note TEXT, UNIQUE(doc_id, n));
CREATE TABLE IF NOT EXISTS chunks(
  id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE, ordinal INTEGER NOT NULL,
  page INTEGER, loc TEXT NOT NULL, heading TEXT, text TEXT NOT NULL, flagged INTEGER NOT NULL DEFAULT 0,
  emb BLOB, emb_model TEXT, indexed_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS chunks_version ON chunks(version_id);
CREATE TABLE IF NOT EXISTS sentences(
  chunk_id TEXT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE, ord INTEGER NOT NULL, text TEXT NOT NULL,
  emb BLOB NOT NULL, emb_model TEXT NOT NULL, PRIMARY KEY(chunk_id, ord));
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(body, chunk_id UNINDEXED, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS memory_items(
  id TEXT PRIMARY KEY, chunk_id TEXT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  quote TEXT NOT NULL, method TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS memory_items_chunk ON memory_items(chunk_id);
CREATE TABLE IF NOT EXISTS reviews(
  id TEXT PRIMARY KEY, discovery_id TEXT NOT NULL REFERENCES discoveries(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL, corrected_relation TEXT, reason TEXT, reviewer TEXT NOT NULL, created_at TEXT NOT NULL,
  approved_by TEXT, approved_at TEXT);
CREATE INDEX IF NOT EXISTS reviews_discovery ON reviews(discovery_id);
CREATE TABLE IF NOT EXISTS memory_entries(
  id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  chunk_id TEXT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE, kind TEXT NOT NULL, data TEXT NOT NULL,
  excerpt TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS memory_entries_version ON memory_entries(version_id);
CREATE INDEX IF NOT EXISTS memory_entries_chunk ON memory_entries(chunk_id);
CREATE TABLE IF NOT EXISTS memory_status(
  version_id TEXT PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE, policy TEXT NOT NULL, status TEXT NOT NULL,
  entries INTEGER NOT NULL DEFAULT 0, dropped INTEGER NOT NULL DEFAULT 0, terms TEXT, provider TEXT, model TEXT,
  error TEXT, updated_at TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(body, version_id UNINDEXED, tokenize='porter unicode61');
CREATE TABLE IF NOT EXISTS discoveries(
  id TEXT PRIMARY KEY, new_version TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  old_version TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE, score REAL NOT NULL, signals TEXT NOT NULL,
  sources TEXT NOT NULL, insight TEXT, mode TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
  feedback TEXT, feedback_by TEXT, UNIQUE(new_version, old_version));
CREATE INDEX IF NOT EXISTS discoveries_old_version ON discoveries(old_version);
"""

# Pattern-based memory extraction: exact sentences, labelled as such; a hint for people, not verified truth.
DECISION_RE = re.compile(r"\b(decided|decision|agreed|we chose|chose|approved|supersedes|replaces|will now|going forward)\b", re.I)
LESSON_RE = re.compile(r"\b(lesson|root cause|remed(y|iation)|fixed by|resolved by|workaround|did not work|failed to|made it worse)\b", re.I)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Store:
    def __init__(self, root: Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.path = root / "echo.sqlite"
        with closing(sqlite3.connect(self.path, timeout=15)) as c:
            c.execute("PRAGMA journal_mode=WAL")
            c.executescript(SCHEMA)

    @contextmanager
    def conn(self, *, write: bool = False):
        """Reserve the writer lock before any reads in a read-modify-write transaction."""
        with closing(sqlite3.connect(self.path, timeout=15)) as c:
            c.row_factory = sqlite3.Row
            c.execute("PRAGMA foreign_keys=ON")
            with c:
                c.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield c

    # ---------- writes ----------
    @staticmethod
    def _meta(meta: dict) -> dict:
        def text(k, n, required=False):
            v = clean(str(meta.get(k) or "")).replace("\n", " ").strip()[:n]
            if required and not v:
                raise IngestError(f"{k} is required.")
            return v or None

        project = text("project", 40, True)
        if not re.fullmatch(r"[\w .&-]+", project):
            raise IngestError("Project: letters, digits, spaces, . & - _ only.")
        kind = meta.get("kind") or "other"
        if kind not in KINDS:
            raise IngestError(f"kind must be one of {', '.join(KINDS)}.")
        occurred = meta.get("occurred_at") or None
        if occurred:
            try:
                occurred = date.fromisoformat(str(occurred)[:10]).isoformat()
            except ValueError:
                raise IngestError("Event date must be YYYY-MM-DD.") from None
        key = meta.get("doc_key") or None
        if key and not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", key):
            raise IngestError("Document key: lowercase letters, digits, - and _ (max 80).")
        return {"title": text("title", 120, True), "project": project, "kind": kind, "occurred_at": occurred,
                "author": text("author", 60), "note": text("note", 200), "doc_key": key,
                "source_name": text("source_name", 120), "source_type": meta.get("source_type") or "text"}

    def add(self, meta: dict, segments: list[dict], user: str | None = None, version_of: str | None = None,
            *, discover: bool = False) -> dict:
        """Register one immutable version. `version_of` = an existing document id to extend (explicit, never guessed
        from the title). Returns the version summary plus `duplicate: True` if identical content was already there."""
        m = self._meta(meta)
        full = "\n\n".join(s["text"] for s in segments)
        sha = hashlib.sha256(full.encode()).hexdigest()
        chunks = chunk(segments)
        if not chunks:
            raise IngestError("No text to index.")
        with self.conn(write=True) as c:
            if version_of:
                doc = c.execute("SELECT * FROM documents WHERE id=? AND workspace=?", (version_of, WORKSPACE)).fetchone()
                if not doc:
                    raise IngestError("Document to version was not found.")
                if doc["project"] != m["project"]:
                    raise IngestError(f"A new version must stay in project {doc['project']}.")
            else:
                if not m["doc_key"]:  # no explicit key: the same content already current in this project is a duplicate
                    same = c.execute("SELECT v.id FROM versions v JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND"
                                     " d.project=? AND d.active_version=v.id AND v.sha256=?", (WORKSPACE, m["project"], sha)).fetchone()
                    if same:
                        return {**self.version(same["id"], c), "duplicate": True}
                key = m["doc_key"] or re.sub(r"[^a-z0-9]+", "-", m["title"].lower()).strip("-")[:60] + "-" + uuid.uuid4().hex[:6]
                doc = c.execute("SELECT * FROM documents WHERE workspace=? AND doc_key=?", (WORKSPACE, key)).fetchone()
                if doc:  # same logical key: content it already holds is a duplicate, new content must be an explicit version
                    same = c.execute("SELECT id FROM versions WHERE doc_id=? AND sha256=? ORDER BY n DESC", (doc["id"], sha)).fetchone()
                    if same:
                        return {**self.version(same["id"], c), "duplicate": True}
                    raise IngestError(f"Document key '{key}' already exists; add a new version to it instead.")
                doc_id = uuid.uuid4().hex
                c.execute("INSERT INTO documents(id, workspace, doc_key, project, created_at) VALUES(?,?,?,?,?)",
                          (doc_id, WORKSPACE, key, m["project"], now_iso()))
                doc = c.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
            prev = doc["active_version"]
            if prev and c.execute("SELECT sha256 FROM versions WHERE id=?", (prev,)).fetchone()["sha256"] == sha:
                return {**self.version(prev, c), "duplicate": True}
            if c.execute("SELECT COUNT(*) FROM chunks").fetchone()[0] + len(chunks) > MAX_CHUNKS:
                raise IngestError("Workspace is full (chunk limit reached).")
            vid = uuid.uuid4().hex
            n = (c.execute("SELECT MAX(n) FROM versions WHERE doc_id=?", (doc["id"],)).fetchone()[0] or 0) + 1
            c.execute("INSERT INTO versions(id, doc_id, n, title, kind, occurred_at, author, source_name, source_type, sha256,"
                      " chars, pages, supersedes, note, created_at, created_by, discovery_status)"
                      " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      (vid, doc["id"], n, m["title"], m["kind"], m["occurred_at"], m["author"], m["source_name"],
                       m["source_type"], sha, len(full), sum(1 for s in segments if s["page"]) or None, prev, m["note"],
                       now_iso(), user, "pending" if discover else "skipped"))
            t = now_iso()
            for ch in chunks:
                cid = f"{vid[:12]}-{ch['ordinal']:03d}"
                c.execute("INSERT INTO chunks(id, version_id, ordinal, page, loc, heading, text, flagged, indexed_at)"
                          " VALUES(?,?,?,?,?,?,?,?,?)", (cid, vid, ch["ordinal"], ch["page"], ch["loc"], ch["heading"],
                                                       ch["text"], int(ch["flagged"]), t))
                c.execute("INSERT INTO chunks_fts(body, chunk_id) VALUES(?,?)",
                          (f"{m['title']}\n{ch['heading'] or ''}\n{ch['text']}", cid))
                for s in re.split(r"(?<=[.!?])\s+", ch["text"]):
                    kind = "decision" if DECISION_RE.search(s) else "lesson" if LESSON_RE.search(s) else None
                    if kind and len(s) > 25:
                        c.execute("INSERT INTO memory_items(id, chunk_id, kind, quote, method) VALUES(?,?,?,?,?)",
                                  (uuid.uuid4().hex, cid, kind, s[:400], "pattern"))
            c.execute("UPDATE documents SET active_version=?, archived=0 WHERE id=?", (vid, doc["id"]))
            return {**self.version(vid, c), "duplicate": False}

    def set_status(self, vid: str, **fields):
        allowed = {"embed_status", "discovery_status", "discovery_note"}
        sets = {k: v for k, v in fields.items() if k in allowed}
        with self.conn() as c:
            c.execute(f"UPDATE versions SET {', '.join(f'{k}=?' for k in sets)} WHERE id=?", (*sets.values(), vid))

    def save_embeddings(self, rows: list[tuple[str, bytes, str]], sentences: list[tuple[str, int, str, bytes, str]] = ()):
        with self.conn() as c:
            c.executemany("UPDATE chunks SET emb=?, emb_model=? WHERE id=?", [(b, m, cid) for cid, b, m in rows])
            c.executemany("INSERT OR REPLACE INTO sentences(chunk_id, ord, text, emb, emb_model) VALUES(?,?,?,?,?)", sentences)

    def archive(self, doc_id: str, archived: bool = True) -> bool:
        with self.conn() as c:
            return c.execute("UPDATE documents SET archived=? WHERE id=? AND workspace=?",
                             (int(archived), doc_id, WORKSPACE)).rowcount > 0

    def delete(self, doc_id: str) -> bool:
        """Permanent: versions, chunks, FTS rows, vectors, memory items and discovery cards that cite it."""
        with self.conn(write=True) as c:
            ids = [r[0] for r in c.execute("SELECT c.id FROM chunks c JOIN versions v ON v.id=c.version_id WHERE v.doc_id=?", (doc_id,))]
            c.execute("DELETE FROM chunks_fts WHERE chunk_id IN (SELECT value FROM json_each(?))", (json.dumps(ids),))
            c.execute("DELETE FROM memory_fts WHERE version_id IN (SELECT id FROM versions WHERE doc_id=?)", (doc_id,))
            # cards cite secondary sources by chunk id inside JSON (no FK), so remove every card citing ANY of these chunks
            c.execute("DELETE FROM discoveries WHERE EXISTS (SELECT 1 FROM json_each(discoveries.sources) s"
                      " WHERE json_extract(s.value, '$.chunk_id') IN (SELECT value FROM json_each(?)))", (json.dumps(ids),))
            return c.execute("DELETE FROM documents WHERE id=? AND workspace=?", (doc_id, WORKSPACE)).rowcount > 0

    # ---------- compiled memory (derived index, never evidence) ----------
    def save_memory(self, vid: str, policy: str, status: str, entries: list[dict], terms: list[str], dropped: int,
                    provider: str | None, model: str | None, error: str | None = None) -> bool:
        """Replace a version's compiled memory in one transaction. Refused if the version or a cited chunk is gone or
        the document is archived (an extraction that finished after a delete never resurrects anything)."""
        with self.conn(write=True) as c:
            ok = c.execute("SELECT 1 FROM versions v JOIN documents d ON d.id=v.doc_id WHERE v.id=? AND d.workspace=?"
                           " AND d.archived=0", (vid, WORKSPACE)).fetchone()
            live = {r[0] for r in c.execute("SELECT id FROM chunks WHERE version_id=?", (vid,))}
            if not ok or any(e["chunk_id"] not in live for e in entries):
                return False
            c.execute("DELETE FROM memory_entries WHERE version_id=?", (vid,))
            c.execute("DELETE FROM memory_fts WHERE version_id=?", (vid,))
            for e in entries:
                c.execute("INSERT INTO memory_entries(id, version_id, chunk_id, kind, data, excerpt) VALUES(?,?,?,?,?,?)",
                          (uuid.uuid4().hex, vid, e["chunk_id"], e["kind"], json.dumps(e["data"]), e["excerpt"]))
            body = "\n".join(terms +[" ".join(str(v) for v in e["data"].values() if isinstance(v, str)) for e in entries])
            if body.strip():
                c.execute("INSERT INTO memory_fts(body, version_id) VALUES(?,?)", (body, vid))
            c.execute("INSERT OR REPLACE INTO memory_status(version_id, policy, status, entries, dropped, terms, provider,"
                      " model, error, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                      (vid, policy, status, len(entries), dropped, json.dumps(terms), provider, model, error, now_iso()))
            return True

    def memory(self, vid: str) -> dict:
        with self.conn() as c:
            st = c.execute("SELECT * FROM memory_status WHERE version_id=?", (vid,)).fetchone()
            rows = c.execute("SELECT m.kind, m.data, m.excerpt, m.chunk_id, ch.loc FROM memory_entries m JOIN chunks ch"
                             " ON ch.id=m.chunk_id WHERE m.version_id=? ORDER BY m.kind, ch.ordinal", (vid,)).fetchall()
        out = {"status": "not compiled", "entries": []} if not st else {**dict(st), "terms": json.loads(st["terms"] or "[]")}
        out["entries"] = [{"kind": r["kind"], **json.loads(r["data"]), "excerpt": r["excerpt"], "chunk_id": r["chunk_id"],
                           "loc": r["loc"]} for r in rows]
        return out

    def memory_search(self, query: str, versions: dict, limit: int = 10) -> list[str]:
        """Version ids ranked by BM25 over compiled memory, restricted to `versions` (scope applied before ranking)."""
        from .retrieval import fts_query
        q = fts_query(query)
        if not q or not versions:
            return []
        with self.conn() as c:
            return [r[0] for r in c.execute(
                "SELECT version_id FROM memory_fts WHERE memory_fts MATCH ? AND version_id IN (SELECT value FROM json_each(?))"
                " ORDER BY bm25(memory_fts) LIMIT ?", (q, json.dumps(list(versions)), limit))]

    # ---------- discovery cards ----------
    @staticmethod
    def _sources_state(c, chunk_ids: list[str]) -> dict[str, sqlite3.Row]:
        """chunk id -> (version status, archived) for the cited chunks that still exist in this workspace."""
        return {r["id"]: r for r in c.execute(
            "SELECT ch.id, v.id AS vid, d.active_version, d.archived FROM chunks ch JOIN versions v ON v.id=ch.version_id"
            " JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND ch.id IN (SELECT value FROM json_each(?))",
            (WORKSPACE, json.dumps(chunk_ids)))}

    def save_discovery(self, card: dict) -> bool:
        """Saves only if every cited chunk still exists in a non-archived document (a scan may race a delete)."""
        ids = [s["chunk_id"] for s in card["sources"]]
        with self.conn(write=True) as c:
            state = self._sources_state(c, ids)
            if not ids or len(state) != len(set(ids)) or any(r["archived"] for r in state.values()):
                return False
            return c.execute(
                "INSERT INTO discoveries(id, new_version, old_version, score, signals, sources, insight, mode, status,"
                " created_at) VALUES(?,?,?,?,?,?,?,?,?,?)"
                # A rescan can refresh retrieval-only evidence or replace it with the AI verdict.
                " ON CONFLICT(new_version, old_version) DO UPDATE SET score=excluded.score, signals=excluded.signals,"
                " sources=excluded.sources, insight=excluded.insight, mode=excluded.mode, status=excluded.status"
                " WHERE discoveries.mode LIKE 'retrieval-only%' AND discoveries.feedback IS NULL"
                " AND (excluded.mode NOT LIKE 'retrieval-only%' OR discoveries.status='superseded'"
                " OR (json_extract(excluded.signals, '$.lexical_method') IS NOT NULL"
                " AND json_extract(discoveries.signals, '$.lexical_method') IS NOT json_extract(excluded.signals, '$.lexical_method')))"
                " AND NOT EXISTS(SELECT 1 FROM reviews r WHERE r.discovery_id=discoveries.id)",
                (uuid.uuid4().hex, card["new_version"], card["old_version"], card["score"], json.dumps(card["signals"]),
                 json.dumps(card["sources"]), json.dumps(card.get("insight")) if card.get("insight") else None,
                 card["mode"], card["status"], now_iso())).rowcount > 0

    @staticmethod
    def _unreviewed_lexical_cards() -> str:
        return ("discoveries.status='shown' AND discoveries.mode LIKE 'retrieval-only%' AND discoveries.feedback IS NULL"
                " AND json_extract(discoveries.signals, '$.mode') LIKE 'lexical%'"
                " AND NOT EXISTS(SELECT 1 FROM reviews r WHERE r.discovery_id=discoveries.id)")

    def supersede_lexical_matches(self, vid: str, selected: list[str]):
        with self.conn() as c:
            c.execute("UPDATE discoveries SET status='superseded' WHERE new_version=? AND "
                      + self._unreviewed_lexical_cards()
                      + " AND old_version NOT IN (SELECT value FROM json_each(?))", (vid, json.dumps(selected)))

    def pending_lexical_refresh(self, method: str) -> list[str]:
        with self.conn() as c:
            return [r[0] for r in c.execute(
                "SELECT DISTINCT new_version FROM discoveries JOIN versions v ON v.id=new_version"
                " JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND d.archived=0 AND "
                + self._unreviewed_lexical_cards() + " AND json_extract(signals, '$.lexical_method') IS NOT ?",
                (WORKSPACE, method))]

    def feedback(self, did: str, value: str, user: str) -> bool:
        with self.conn() as c:  # recorded for people only: it never edits sources and never trains anything
            return c.execute("UPDATE discoveries SET feedback=?, feedback_by=? WHERE id=?", (value, user, did)).rowcount > 0

    # ---------- reviewer corrections (queue only: nothing trains or changes sources automatically) ----------
    def add_review(self, did: str, verdict: str, corrected: str | None, reason: str, user: str) -> str | None:
        with self.conn(write=True) as c:
            if not c.execute("SELECT 1 FROM discoveries WHERE id=?", (did,)).fetchone():
                return None
            rid = uuid.uuid4().hex
            c.execute("INSERT INTO reviews(id, discovery_id, verdict, corrected_relation, reason, reviewer, created_at)"
                      " VALUES(?,?,?,?,?,?,?)", (rid, did, verdict, corrected, reason[:500], user, now_iso()))
            return rid

    def approve_review(self, rid: str, user: str) -> bool:
        with self.conn() as c:
            return c.execute("UPDATE reviews SET approved_by=?, approved_at=? WHERE id=? AND approved_by IS NULL",
                             (user, now_iso(), rid)).rowcount > 0

    def reviews(self) -> list[dict]:
        """Reviews whose card is still visible to the read path (a deleted/archived source hides its review too)."""
        visible = {d["id"]: d for d in self.discoveries(include_hidden=True, limit=500)}
        with self.conn() as c:
            rows = [dict(r) for r in c.execute("SELECT * FROM reviews ORDER BY created_at DESC")]
        return [{**r, "card": visible[r["discovery_id"]]} for r in rows if r["discovery_id"] in visible]

    def discoveries(self, new_version: str | None = None, include_hidden: bool = False, limit: int = 30) -> list[dict]:
        q = ("SELECT d.* FROM discoveries d JOIN versions nv ON nv.id=d.new_version JOIN documents nd ON nd.id=nv.doc_id"
             " JOIN versions ov ON ov.id=d.old_version JOIN documents od ON od.id=ov.doc_id"
             " WHERE nd.workspace=? AND od.workspace=? AND nd.archived=0 AND od.archived=0")
        args: list = [WORKSPACE, WORKSPACE]
        if new_version:
            q += " AND d.new_version=?"
            args.append(new_version)
        if not include_hidden:
            q += " AND d.status='shown' AND COALESCE(d.feedback,'')!='dismissed'"
        q += " ORDER BY d.created_at DESC, d.score DESC LIMIT ?"
        with self.conn() as c:
            out = []
            for r in (dict(x) for x in c.execute(q, (*args, limit * 3))):
                for k in ("signals", "sources", "insight"):
                    r[k] = json.loads(r[k]) if r[k] else None
                ids = [s.get("chunk_id") for s in r["sources"] or []]
                state = self._sources_state(c, ids)
                # every cited source must still exist and not be archived, or the card is not shown at all
                if not ids or len(state) != len(set(ids)) or any(x["archived"] for x in state.values()):
                    continue
                r["new"] = self.version(r["new_version"], c)
                r["old"] = self.version(r["old_version"], c)
                # stale if ANY cited source has a newer version since the card was made
                r["stale"] = any(x["vid"] != x["active_version"] for x in state.values())
                if r["new"]["occurred_at"] and r["old"]["occurred_at"]:
                    r["gap_days"] = (date.fromisoformat(r["new"]["occurred_at"]) - date.fromisoformat(r["old"]["occurred_at"])).days
                out.append(r)
            return out[:limit]

    # ---------- reads ----------
    def version(self, vid: str, c=None) -> dict:
        def go(c):
            r = c.execute("SELECT v.*, d.project, d.doc_key, d.active_version, d.archived FROM versions v JOIN documents d"
                          " ON d.id=v.doc_id WHERE v.id=? AND d.workspace=?", (vid, WORKSPACE)).fetchone()
            if not r:
                raise KeyError(vid)
            out = {k: r[k] for k in ("id", "doc_id", "n", "title", "kind", "occurred_at", "author", "source_name",
                                     "source_type", "sha256", "chars", "pages", "supersedes", "note", "created_at",
                                     "embed_status", "discovery_status", "discovery_note", "project", "doc_key")}
            out["status"] = "current" if r["active_version"] == vid else "superseded"
            nxt = c.execute("SELECT id, occurred_at FROM versions WHERE doc_id=? AND n>? ORDER BY n LIMIT 1", (r["doc_id"], r["n"])).fetchone()
            out["valid_from"] = r["occurred_at"]  # validity window: from this version's event date until the next version's
            out["valid_until"] = nxt["occurred_at"] if nxt else None
            out["superseded_by"] = nxt["id"] if nxt else None
            out["archived"] = bool(r["archived"])
            out["chunks"] = c.execute("SELECT COUNT(*) FROM chunks WHERE version_id=?", (vid,)).fetchone()[0]
            return out
        if c is not None:
            return go(c)
        with self.conn() as c:
            return go(c)

    def documents(self, project: str | None = None, kind: str | None = None, archived: bool = False) -> list[dict]:
        with self.conn() as c:
            rows = c.execute("SELECT d.id, d.active_version FROM documents d WHERE d.workspace=? AND d.archived=?"
                             + (" AND d.project=?" if project else ""), (WORKSPACE, int(archived), *([project] if project else [])))
            out = []
            for r in rows.fetchall():
                v = self.version(r["active_version"], c)
                v["versions"] = c.execute("SELECT COUNT(*) FROM versions WHERE doc_id=?", (r["id"],)).fetchone()[0]
                if not kind or v["kind"] == kind:
                    out.append(v)
        return sorted(out, key=lambda v: (v["occurred_at"] or "", v["created_at"]), reverse=True)

    def document(self, doc_id: str) -> dict:
        with self.conn() as c:
            d = c.execute("SELECT * FROM documents WHERE id=? AND workspace=?", (doc_id, WORKSPACE)).fetchone()
            if not d:
                raise KeyError(doc_id)
            versions = [self.version(r[0], c) for r in c.execute("SELECT id FROM versions WHERE doc_id=? ORDER BY n DESC", (doc_id,))]
            return {"id": doc_id, "doc_key": d["doc_key"], "project": d["project"], "archived": bool(d["archived"]),
                    "versions": versions}

    def chunks_of(self, vid: str) -> list[dict]:
        with self.conn() as c:
            return [dict(r) for r in c.execute("SELECT id, version_id, ordinal, page, loc, heading, text, flagged, emb_model"
                                               " FROM chunks WHERE version_id=? ORDER BY ordinal", (vid,))]

    def chunk(self, cid: str) -> dict:
        rows = self.chunks_by_ids([cid])
        return rows[cid]

    def chunks_by_ids(self, ids: list[str], *, include_archived: bool = True) -> dict[str, dict]:
        if not ids:
            return {}
        with self.conn() as c:
            rows = c.execute("SELECT c.id, c.version_id, c.ordinal, c.page, c.loc, c.heading, c.text, c.flagged FROM chunks c"
                             " JOIN versions v ON v.id=c.version_id JOIN documents d ON d.id=v.doc_id"
                             " WHERE c.id IN (SELECT value FROM json_each(?)) AND d.workspace=?"
                             + ("" if include_archived else " AND d.archived=0"), (json.dumps(ids), WORKSPACE)).fetchall()
            versions = {vid: self.version(vid, c) for vid in dict.fromkeys(r["version_id"] for r in rows)}
            return {r["id"]: {**dict(r), "version": versions[r["version_id"]]} for r in rows}

    def eligible(self, history: bool = False, as_of: str | None = None, projects: list[str] | None = None,
                 exclude_project: str | None = None, before: str | None = None, exclude_doc: str | None = None) -> dict[str, dict]:
        """version id -> {project, title, occurred_at, status, ...} for every version a read may use.
        Default: current versions of non-archived documents. as_of: per document, the latest version whose event date
        is on or before that date (undated versions excluded). history: every version. before: event date strictly
        earlier (undated excluded, so no historical claim rests on an unknown date)."""
        query = ("SELECT v.id, v.doc_id, v.n, v.title, v.kind, v.occurred_at, d.project, d.active_version"
                 " FROM versions v JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND d.archived=0")
        args = [WORKSPACE]
        if projects:
            query += " AND d.project IN (SELECT value FROM json_each(?))"
            args.append(json.dumps(projects))
        if exclude_project:
            query += " AND d.project!=?"
            args.append(exclude_project)
        if exclude_doc:
            query += " AND d.id!=?"
            args.append(exclude_doc)
        if before:
            query += " AND v.occurred_at<?"
            args.append(before)
        if as_of:
            query += " AND v.occurred_at<=?"
            args.append(as_of)
        elif not history:
            query += " AND v.id=d.active_version"
        with self.conn() as c:
            rows = c.execute(query, args).fetchall()
        out: dict[str, dict] = {}
        best: dict[str, sqlite3.Row] = {}
        for r in rows:
            if as_of:
                if r["doc_id"] not in best or r["n"] > best[r["doc_id"]]["n"]:
                    best[r["doc_id"]] = r
            else:
                best[r["id"]] = r
        for r in best.values():
            out[r["id"]] = {"version_id": r["id"], "doc_id": r["doc_id"], "n": r["n"], "title": r["title"], "kind": r["kind"],
                            "occurred_at": r["occurred_at"], "project": r["project"],
                            "status": "current" if r["id"] == r["active_version"] else "superseded"}
        return out

    def timeline(self, project: str | None = None) -> list[dict]:
        """Every version (current and superseded) with its pattern-extracted decision/lesson sentences, by event date."""
        with self.conn() as c:
            rows = c.execute("SELECT v.id FROM versions v JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND d.archived=0"
                             + (" AND d.project=?" if project else ""), (WORKSPACE, *([project] if project else []))).fetchall()
            out = []
            for r in rows:
                v = self.version(r["id"], c)
                v["items"] = [dict(m) for m in c.execute(
                    "SELECT m.kind, m.quote, m.method, m.chunk_id, c.loc FROM memory_items m JOIN chunks c ON c.id=m.chunk_id"
                    " WHERE c.version_id=? ORDER BY c.ordinal LIMIT 6", (r["id"],))]
                out.append(v)
        return sorted(out, key=lambda v: (v["occurred_at"] or "9999", v["n"]))

    def stats(self, embedding_model: str | None = None) -> dict:
        with self.conn() as c:
            one = lambda q: c.execute(q, (WORKSPACE,)).fetchone()[0]  # noqa: E731
            base = " FROM chunks c JOIN versions v ON v.id=c.version_id JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND d.archived=0"
            embedded = "SELECT COUNT(*)" + base + " AND c.emb IS NOT NULL"
            if embedding_model is not None:
                embedded += " AND c.emb_model=?"
            embedding_args = (WORKSPACE,) if embedding_model is None else (WORKSPACE, embedding_model)
            return {"documents": one("SELECT COUNT(*) FROM documents WHERE workspace=? AND archived=0"),
                    "projects": one("SELECT COUNT(DISTINCT project) FROM documents WHERE workspace=? AND archived=0"),
                    "versions": one("SELECT COUNT(*) FROM versions v JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND d.archived=0"),
                    "chunks": one("SELECT COUNT(*)" + base),
                    "embedded": c.execute(embedded, embedding_args).fetchone()[0],
                    "discoveries": one("SELECT COUNT(*) FROM discoveries x JOIN versions v ON v.id=x.new_version JOIN documents d"
                                       " ON d.id=v.doc_id WHERE d.workspace=? AND x.status='shown'"),
                    "project_names": [r[0] for r in c.execute("SELECT DISTINCT project FROM documents WHERE workspace=?"
                                                              " AND archived=0 ORDER BY project", (WORKSPACE,))]}

    def pending_versions(self, field: str, values=("pending", "running")) -> list[str]:
        assert field in ("embed_status", "discovery_status")
        with self.conn() as c:
            return [r[0] for r in c.execute(f"SELECT id FROM versions WHERE {field} IN ({','.join('?' * len(values))})"
                                            " ORDER BY created_at", values)]

    def versions_needing_embeddings(self, model: str | None) -> list[str]:
        with self.conn() as c:
            return [r[0] for r in c.execute(
                "SELECT v.id FROM versions v JOIN documents d ON d.id=v.doc_id WHERE d.workspace=? AND d.archived=0"
                " AND (v.embed_status IN ('pending', 'failed') OR (? IS NOT NULL AND EXISTS"
                " (SELECT 1 FROM chunks ch WHERE ch.version_id=v.id AND (ch.emb IS NULL OR ch.emb_model IS NOT ?))))"
                " ORDER BY v.created_at", (WORKSPACE, model, model))]
