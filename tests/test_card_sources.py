"""A discovery card cites several sources (C* = new record, H* = older records, possibly from other documents of
the same project). Removing, archiving or revising ANY of them must be reflected wherever cards are read."""
import json

from tests.conftest import add

NEW = "Checkout requests hang after a rolling release until connection sessions are restarted."
OLD = "After release 4.2 requests hung for 40 seconds; recycling connections fixed it."
SECOND = "The June update says acknowledgement latency is back to 1.2 seconds after the fix."


def card(st, new, old, extra):
    def src(label, v):
        ch = st.chunks_of(v["id"])[0]
        return {"label": label, "chunk_id": ch["id"], "version_id": v["id"], "doc_id": v["doc_id"], "title": v["title"],
                "text": ch["text"]}
    return {"new_version": new["id"], "old_version": old["id"], "score": 0.6, "signals": {}, "mode": "test",
            "status": "shown", "insight": {"headline": "h"},
            "sources": [src("C1", new), src("H1", old), src("H2", extra)]}


def setup(st):
    new = add(st, "nova", NEW, project="Nova", occurred="2026-12-04")
    old = add(st, "retro", OLD, occurred="2026-04-16")
    extra = add(st, "june", SECOND, occurred="2026-06-18")
    assert st.save_discovery(card(st, new, old, extra))
    return new, old, extra


def texts(cards):
    return json.dumps(cards)


def test_deleting_a_secondary_source_removes_the_card_and_its_text(store):
    new, old, extra = setup(store)
    assert len(store.discoveries(include_hidden=True)) == 1
    store.delete(extra["doc_id"])
    for hidden in (False, True):
        assert SECOND not in texts(store.discoveries(include_hidden=hidden))
        assert store.discoveries(include_hidden=hidden) == []
    with store.conn() as c:  # removed in the same transaction, not just filtered
        assert c.execute("SELECT COUNT(*) FROM discoveries").fetchone()[0] == 0


def test_deleting_the_new_record_or_primary_still_removes_the_card(store):
    new, old, extra = setup(store)
    store.delete(old["doc_id"])
    assert store.discoveries(include_hidden=True) == []


def test_archiving_a_secondary_source_hides_the_card_until_restored(store):
    new, old, extra = setup(store)
    store.archive(extra["doc_id"])
    assert store.discoveries(include_hidden=True) == []
    store.archive(extra["doc_id"], False)
    assert len(store.discoveries()) == 1


def test_revising_a_secondary_source_marks_the_card_stale(store):
    new, old, extra = setup(store)
    assert store.discoveries()[0]["stale"] is False
    add(store, "june", SECOND + " Revised.", occurred="2026-07-01", version_of=extra["doc_id"])
    assert store.discoveries()[0]["stale"] is True


def test_a_card_citing_a_removed_or_foreign_chunk_is_never_saved(store):
    new, old, extra = setup(store)
    c = card(store, new, old, extra)
    store.delete(extra["doc_id"])  # the scan raced a delete
    assert store.save_discovery(c) is False
    c2 = card(store, new, old, old)
    c2["sources"][2]["chunk_id"] = "no-such-chunk"
    assert store.save_discovery(c2) is False
    assert store.discoveries(include_hidden=True) == []


def test_old_rows_with_a_dangling_reference_are_filtered_on_read(store):
    new, old, extra = setup(store)
    with store.conn() as c:  # simulate a pre-fix database where the secondary chunk vanished without cleanup
        c.execute("PRAGMA foreign_keys=OFF")
        c.execute("DELETE FROM chunks WHERE version_id=?", (extra["id"],))
    assert store.discoveries(include_hidden=True) == []


def test_valid_cards_and_feedback_still_work(store):
    new, old, extra = setup(store)
    (d,) = store.discoveries()
    assert store.feedback(d["id"], "useful", "admin")
    assert store.discoveries()[0]["feedback"] == "useful" and SECOND in texts(store.discoveries())


def test_api_never_returns_a_deleted_secondary_source(client, api_env, admin):
    st = api_env.store()
    new, old, extra = setup(st)
    assert SECOND in json.dumps(client.get("/api/discoveries", headers=admin).json())
    r = client.delete(f"/api/documents/{extra['doc_id']}?confirm={extra['doc_id']}", headers=admin)
    assert r.status_code == 200
    for url in ("/api/discoveries", "/api/discoveries?include_hidden=true", f"/api/versions/{new['id']}",
                f"/api/discoveries?version={new['id']}&include_hidden=true"):
        assert SECOND not in client.get(url, headers=admin).text, url
    assert client.get(f"/api/versions/{extra['id']}", headers=admin).status_code == 404


def test_review_queue_policy_switch_and_export_only_approved(client, api_env, admin, viewer):
    st = api_env.store()
    new, old, extra = setup(st)
    (d,) = st.discoveries()
    body = {"verdict": "incorrect", "corrected_relation": "not_related", "reason": "different cause"}
    assert client.post(f"/api/discoveries/{d['id']}/review", json=body, headers=viewer).status_code == 403
    rid = client.post(f"/api/discoveries/{d['id']}/review", json=body, headers=admin).json()["id"]
    assert client.get("/api/reviews/export", headers=admin).json()["rows"] == []  # nothing before approval
    assert client.post(f"/api/reviews/{rid}/approve", headers=admin).status_code == 200
    rows = client.get("/api/reviews/export", headers=admin).json()["rows"]
    assert len(rows) == 1 and json.loads(rows[0]["output"])["relation"] == "not_related" and SECOND in rows[0]["context"]
    assert client.post("/api/learning/policy", json={"id": "baseline_v0"}, headers=viewer).status_code == 403
    assert client.post("/api/learning/policy", json={"id": "../x"}, headers=admin).status_code == 422
    assert client.post("/api/learning/policy", json={"id": "baseline_v0", "experiment": True}, headers=admin).json()["active_policy"] == "baseline_v0"
    assert client.get("/api/learning", headers=viewer).json()["active_policy"] == "baseline_v0"
    assert client.post("/api/learning/policy", json={"id": None}, headers=admin).json()["active_policy"] is None
    st.delete(extra["doc_id"])  # a deleted source removes the card, its review and its export row
    assert client.get("/api/reviews", headers=admin).json() == []
    assert client.get("/api/reviews/export", headers=admin).json()["rows"] == []


def test_review_export_never_relabels_and_dedupes(client, api_env, admin, viewer):
    st = api_env.store()
    new, old, extra = setup(st)
    (d,) = st.discoveries()
    assert client.get("/api/reviews/export", headers=viewer).status_code == 403
    # a "different relation" correction with no stored evidence is skipped, not exported with the old explanation
    rid = client.post(f"/api/discoveries/{d['id']}/review", json={"verdict": "incorrect", "corrected_relation": "same_risk"},
                      headers=admin).json()["id"]
    client.post(f"/api/reviews/{rid}/approve", headers=admin)
    j = client.get("/api/reviews/export", headers=admin).json()
    assert j["rows"] == [] and j["skipped"] == 1
    # a qualifying not_related review exports; one row, flagged for de-identification review
    rid = client.post(f"/api/discoveries/{d['id']}/review", json={"verdict": "incorrect", "corrected_relation": "not_related"},
                      headers=admin).json()["id"]
    client.post(f"/api/reviews/{rid}/approve", headers=admin)
    rows = client.get("/api/reviews/export", headers=admin).json()["rows"]
    assert len(rows) == 1 and rows[0]["requires_deidentification_review"] is True and "synthetic_or_deidentified" not in rows[0]
