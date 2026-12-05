import numpy as np
import pytest

from echo import retrieval
from echo.retrieval import fts_query, index_version, search, semantic
from tests.conftest import add

POOL = "The connection pool was exhausted after the failover and requests hung without any error."


@pytest.mark.parametrize("q", [
    'pool "exhausted" AND -retry* (failover) NEAR',
    'NEAR(pool failover, 3)', '"unterminated quote pool', "pool OR OR failover", "pool* -", "(((", 'a:b "c" ^d {e}',
    "pool'; DROP TABLE chunks; --",
])
def test_hostile_query_text_never_raises_and_still_finds_results(store, q):
    add(store, "a", POOL)
    v = store.eligible()
    res = search(store, q, v)
    assert isinstance(res["hits"], list)
    if "pool" in q:
        assert res["hits"], q


def test_symbol_only_query_returns_no_hits(store):
    add(store, "a", POOL)
    assert search(store, '*** "" ()', store.eligible())["hits"] == []
    assert fts_query("*** ()") is None


def test_fts_query_quotes_every_term():
    assert fts_query('NEAR(pool) AND "x*"') == '"near" OR "pool"'
    assert "*" not in fts_query("pool*")


def test_fresh_upload_is_searchable_before_any_embedding(store):
    v = add(store, "a", POOL)
    assert store.version(v["id"])["embed_status"] == "pending"
    res = search(store, "connection pool failover", store.eligible())
    assert res["hits"] and res["hits"][0]["version_id"] == v["id"]
    assert "lexical_rank" in res["hits"][0] and "semantic_rank" not in res["hits"][0]
    assert res["semantic"] == 0 and res["mode"].startswith("lexical")


def test_mode_is_plain_lexical_when_embeddings_are_off(store, fake_embed):
    add(store, "a", POOL)
    fake_embed.model = None
    assert search(store, "connection pool", store.eligible())["mode"] == "lexical (BM25)"


def test_hybrid_mode_after_indexing(store, fake_embed):
    v = add(store, "a", POOL)
    assert index_version(store, v["id"], fake_embed) == "done"
    res = search(store, "connection pool failover", store.eligible())
    assert res["mode"].startswith("hybrid")
    h = res["hits"][0]
    assert h["lexical_rank"] == 1 and h["semantic_rank"] == 1 and h["rrf"] > 0


def test_semantic_only_match_without_shared_stemmed_terms(store, fake_embed):
    v = add(store, "a", POOL)
    index_version(store, v["id"], fake_embed)
    qv = fake_embed(["connection pool"])[0]
    assert semantic(store, qv, store.eligible())[0]["cosine"] > 0


def test_hybrid_search_is_deterministic(store, fake_embed):
    for i in range(4):
        v = add(store, f"d{i}", f"{POOL} Variant {i} mentions retries and timeouts in service {i}.", occurred=f"2026-0{i + 1}-01")
        index_version(store, v["id"], fake_embed)
    runs = [search(store, "pool failover retries", store.eligible()) for _ in range(3)]
    strip = lambda r: [(h["chunk_id"], h["rrf"]) for h in r["hits"]]  # noqa: E731
    assert strip(runs[0]) == strip(runs[1]) == strip(runs[2]) and len(strip(runs[0])) == 4


def test_per_version_diversity_cap(store):
    para = lambda i: " ".join(f"pool{i if w == 0 else ''} connection failover" for w in range(40))  # noqa: E731
    text = "\n\n".join(f"{para(i)}." for i in range(14))
    v = add(store, "big", text)
    assert store.version(v["id"])["chunks"] >= 4
    res = search(store, "connection failover", store.eligible(), k=10)
    assert len(res["hits"]) == 3
    assert len(search(store, "connection failover", store.eligible(), k=10, per_version=5)["hits"]) == 5


def test_vectors_of_another_dimension_are_ignored(store, fake_embed):
    v = add(store, "a", POOL)
    cid = store.chunks_of(v["id"])[0]["id"]
    store.save_embeddings([(cid, np.ones(8, dtype=np.float32).tobytes(), fake_embed.model)])
    assert semantic(store, fake_embed(["pool"])[0], store.eligible()) == []
    assert search(store, "pool failover", store.eligible())["semantic"] == 0
    good = add(store, "good", "Pool timeouts ended after we restarted the server.")
    index_version(store, good["id"], fake_embed)
    assert [h["chunk_id"] for h in semantic(store, fake_embed(["pool"])[0], store.eligible())] == [
        store.chunks_of(good["id"])[0]["id"]
    ]


def test_vectors_from_another_model_are_ignored(store, fake_embed):
    v = add(store, "a", POOL)
    index_version(store, v["id"], fake_embed)
    fake_embed.model = "other-model"
    assert semantic(store, fake_embed(["pool"])[0], store.eligible()) == []


def test_search_only_sees_eligible_versions(store):
    v1 = add(store, "a", POOL, occurred="2026-01-01")
    add(store, "a", "Completely rewritten text about budgets and laptops.", occurred="2026-06-01", version_of=v1["doc_id"])
    assert search(store, "connection pool failover", store.eligible())["hits"] == []
    hits = search(store, "connection pool failover", store.eligible(history=True))["hits"]
    assert hits and hits[0]["version"]["status"] == "superseded"


def test_empty_scope_skips_embedding_and_graph_hits(store, fake_embed):
    v = add(store, "old", POOL)
    cid = store.chunks_of(v["id"])[0]["id"]
    store.archive(v["doc_id"])
    res = search(store, "pool", store.eligible(), graph=[cid, "missing"])
    assert res["hits"] == [] and res["graph"] == 0 and fake_embed.calls == 0


def test_index_version_failure_marks_failed(store, fake_embed):
    v = add(store, "a", POOL)

    def boom(texts):
        raise RuntimeError("down")
    boom.model = "fake-embed"
    assert index_version(store, v["id"], boom) == "failed"
    assert store.version(v["id"])["embed_status"] == "failed"


def test_malformed_provider_vectors_fall_back_to_lexical(store, monkeypatch):
    import httpx

    v = add(store, "a", POOL)
    embed = retrieval.Embedder()
    monkeypatch.setattr(retrieval, "EMBED", embed)
    monkeypatch.setattr(retrieval.httpx, "post", lambda url, **_kw: httpx.Response(
        200, request=httpx.Request("POST", url), json={"embeddings": [[1, 2], [3]]},
    ))
    assert index_version(store, v["id"]) == "failed"
    res = search(store, "connection pool", store.eligible())
    assert res["hits"] and res["semantic"] == 0


def test_accented_query_words_match_accented_document_text(store):
    add(store, "a", "The café budget was approved by Müller after the review meeting.")
    assert search(store, "café", store.eligible())["hits"]
