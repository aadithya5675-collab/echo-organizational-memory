import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest

from echo import store as store_mod
from echo.ingest import IngestError, extract
from tests.conftest import add

OLD = "We decided to use unbounded retries for the connection pool going forward."
NEW = "We decided to use bounded retries with jitter for the connection pool going forward."


def count(st, sql, *a):
    with st.conn() as c:
        return c.execute(sql, a).fetchone()[0]


def test_new_version_supersedes_old_and_history_keeps_it(store):
    v1 = add(store, "retry", OLD, occurred="2026-01-01")
    v2 = add(store, "retry", NEW, occurred="2026-06-01", version_of=v1["doc_id"])
    assert (v1["n"], v2["n"]) == (1, 2) and v2["supersedes"] == v1["id"] and not v2["duplicate"]
    assert set(store.eligible()) == {v2["id"]}
    hist = store.eligible(history=True)
    assert set(hist) == {v1["id"], v2["id"]}
    assert hist[v1["id"]]["status"] == "superseded" and hist[v2["id"]]["status"] == "current"
    assert store.version(v1["id"])["status"] == "superseded"


def test_as_of_picks_the_version_valid_on_that_date(store):
    v1 = add(store, "retry", OLD, occurred="2026-01-01")
    v2 = add(store, "retry", NEW, occurred="2026-06-01", version_of=v1["doc_id"])
    assert set(store.eligible(as_of="2026-03-01")) == {v1["id"]}
    assert set(store.eligible(as_of="2026-06-01")) == {v2["id"]}
    assert store.eligible(as_of="2025-12-31") == {}


def test_validity_window_fields(store):
    v1 = add(store, "retry", OLD, occurred="2026-01-01")
    v2 = add(store, "retry", NEW, occurred="2026-06-01", version_of=v1["doc_id"])
    a, b = store.version(v1["id"]), store.version(v2["id"])
    assert (a["valid_from"], a["valid_until"], a["superseded_by"]) == ("2026-01-01", "2026-06-01", v2["id"])
    assert (b["valid_from"], b["valid_until"], b["superseded_by"]) == ("2026-06-01", None, None)


def test_identical_reupload_same_key_is_duplicate_not_new_version(store):
    v1 = add(store, "retry", OLD)
    again = add(store, "retry", OLD)
    assert again["duplicate"] is True and again["id"] == v1["id"]
    assert count(store, "SELECT COUNT(*) FROM versions") == 1 and count(store, "SELECT COUNT(*) FROM documents") == 1


def test_concurrent_uploads_respect_chunk_capacity(store, monkeypatch):
    monkeypatch.setattr(store_mod, "MAX_CHUNKS", 1)

    def upload(key):
        try:
            return add(store, key, OLD)
        except IngestError:
            return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(upload, map(str, range(8))))
    stored = [v for v in results if v is not None]
    assert len(stored) == 1 and store.stats()["chunks"] == 1
    assert upload(stored[0]["doc_key"])["duplicate"]


def test_identical_content_as_explicit_version_is_duplicate(store):
    v1 = add(store, "retry", OLD)
    again = add(store, "retry", OLD, version_of=v1["doc_id"])
    assert again["duplicate"] and again["id"] == v1["id"]


def test_same_key_with_new_content_needs_explicit_version(store):
    add(store, "retry", OLD)
    with pytest.raises(IngestError, match="already exists"):
        add(store, "retry", NEW)
    assert count(store, "SELECT COUNT(*) FROM versions") == 1


def test_version_across_projects_is_refused(store):
    v1 = add(store, "retry", OLD, project="Horizon")
    with pytest.raises(IngestError, match="project Horizon"):
        add(store, "retry", NEW, project="Nova", version_of=v1["doc_id"])


def test_version_of_unknown_document_is_refused(store):
    with pytest.raises(IngestError, match="not found"):
        add(store, "retry", NEW, version_of="nope")


@pytest.mark.parametrize("meta,msg", [
    ({"title": "t", "project": ""}, "project is required"),
    ({"title": "", "project": "P"}, "title is required"),
    ({"title": "t", "project": "P", "kind": "bogus"}, "kind must be"),
    ({"title": "t", "project": "P", "occurred_at": "03/02/2026"}, "YYYY-MM-DD"),
    ({"title": "t", "project": "P<script>"}, "Project"),
    ({"title": "t", "project": "P", "doc_key": "Bad Key"}, "Document key"),
])
def test_metadata_validation(store, meta, msg):
    with pytest.raises(IngestError, match=f"(?i){msg}"):
        store.add(meta, extract("a.txt", b"hello there world"))


def test_failed_insert_leaves_no_partial_rows(store, monkeypatch):
    def bad_chunk(segments):  # second chunk reuses ordinal 0 -> primary key clash after the first rows were written
        mk = lambda t: {"page": None, "ordinal": 0, "loc": "¶1", "heading": None, "text": t, "flagged": False}  # noqa: E731
        return [mk("first chunk of text"), mk("second chunk of text")]
    monkeypatch.setattr(store_mod, "chunk", bad_chunk)
    with pytest.raises(sqlite3.IntegrityError):
        add(store, "retry", OLD)
    for table in ("documents", "versions", "chunks", "chunks_fts", "memory_items"):
        assert count(store, f"SELECT COUNT(*) FROM {table}") == 0, table


def test_archive_hides_document_everywhere_and_unarchive_restores(store):
    v = add(store, "retry", OLD)
    assert store.archive(v["doc_id"])
    assert store.eligible() == {} and store.eligible(history=True) == {}
    assert store.documents() == [] and len(store.documents(archived=True)) == 1
    assert store.stats()["documents"] == 0
    store.archive(v["doc_id"], False)
    assert set(store.eligible()) == {v["id"]}


def test_rescan_upgrades_only_model_less_cards(store):
    a, b = add(store, "a", OLD, project="Horizon"), add(store, "b", "Nova pool starvation again.", project="Nova")
    srcs = [{"label": "H1", "chunk_id": store.chunks_of(a["id"])[0]["id"]}]
    card = {"new_version": b["id"], "old_version": a["id"], "score": .9, "signals": {}, "sources": srcs, "status": "shown"}
    mode = lambda: store.discoveries()[0]["mode"] if store.discoveries() else None
    assert store.save_discovery({**card, "mode": "retrieval-only (model unavailable (truncated))"})
    assert not store.save_discovery({**card, "mode": "retrieval-only (AI off)"}) and mode().startswith("retrieval-only (model")
    assert store.save_discovery({**card, "mode": "AI explained (m)", "insight": {"headline": "x"}}) and mode() == "AI explained (m)"
    assert not store.save_discovery({**card, "mode": "retrieval-only (AI off)"}) and mode() == "AI explained (m)"


def test_delete_cascades_everything(store, fake_embed):
    from echo.retrieval import index_version
    a = add(store, "a", OLD + " Root cause was pool starvation after failover.", project="Horizon")
    b = add(store, "b", "Nova pool starvation after failover again today.", project="Nova", occurred="2026-11-01")
    for v in (a, b):
        index_version(store, v["id"], fake_embed)
    srcs = [{"label": lab, "chunk_id": store.chunks_of(v["id"])[0]["id"]} for lab, v in (("C1", b), ("H1", a))]
    card = {"new_version": b["id"], "old_version": a["id"], "score": .9, "signals": {}, "sources": srcs, "mode": "m", "status": "shown"}
    assert store.save_discovery(card)
    cids = [c["id"] for c in store.chunks_of(a["id"])]
    assert cids and count(store, "SELECT COUNT(*) FROM memory_items") > 0
    assert count(store, "SELECT COUNT(*) FROM sentences") > 0

    assert store.delete(a["doc_id"]) is True
    q = ",".join("?" * len(cids))
    assert count(store, f"SELECT COUNT(*) FROM chunks WHERE id IN ({q})", *cids) == 0
    assert count(store, f"SELECT COUNT(*) FROM chunks_fts WHERE chunk_id IN ({q})", *cids) == 0
    assert count(store, f"SELECT COUNT(*) FROM sentences WHERE chunk_id IN ({q})", *cids) == 0
    assert count(store, f"SELECT COUNT(*) FROM memory_items WHERE chunk_id IN ({q})", *cids) == 0
    assert count(store, "SELECT COUNT(*) FROM versions WHERE doc_id=?", a["doc_id"]) == 0
    assert count(store, "SELECT COUNT(*) FROM discoveries") == 0
    assert store.chunks_of(b["id"])  # the other project is untouched
    assert store.delete(a["doc_id"]) is False


def test_delete_removes_every_version_of_a_document(store):
    v1 = add(store, "retry", OLD)
    add(store, "retry", NEW, version_of=v1["doc_id"], occurred="2026-06-01")
    store.delete(v1["doc_id"])
    assert count(store, "SELECT COUNT(*) FROM chunks") == 0 and count(store, "SELECT COUNT(*) FROM chunks_fts") == 0


def test_memory_items_are_extracted_by_pattern(store):
    v = add(store, "retry", OLD)
    items = store.timeline()[0]["items"]
    assert items and items[0]["kind"] == "decision" and items[0]["quote"].startswith("We decided")
    assert v["id"] == store.timeline()[0]["id"]


def test_chunk_capacity_limit(store, monkeypatch):
    monkeypatch.setattr(store_mod, "MAX_CHUNKS", 1)
    add(store, "a", OLD)
    with pytest.raises(IngestError, match="full"):
        add(store, "b", NEW)


def test_reuploading_identical_file_without_key_is_a_duplicate(store):
    meta = {"title": "Retry note", "project": "Horizon", "kind": "lesson"}
    segs = extract("a.txt", OLD.encode())
    store.add(dict(meta), segs)
    again = store.add(dict(meta), segs)
    assert again["duplicate"] is True
