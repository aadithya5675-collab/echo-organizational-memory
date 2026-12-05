"""Precision verifier: validation is fail-closed (anything unsupported becomes 'uncertain', never 'related')."""
from echo import verifier

PACK = {"C1": {"text": "The conveyor stopped because the sensor cable was unplugged during cleaning."},
        "H1": {"text": "The coolant pump clogged with swarf; flushing the line restored flow."}}


def reply(**kw):
    base = {"verdict": "related", "category": "same_mechanism", "c_label": "C1",
            "c_quote": "the sensor cable was unplugged", "h_label": "H1", "h_quote": "flushing the line restored flow",
            "reason": "x"}
    return {**base, **kw}


def test_related_with_found_quotes_is_kept():
    assert verifier.check(reply(), PACK)["verdict"] == "related"


def test_fabricated_quote_or_wrong_side_becomes_uncertain():
    assert verifier.check(reply(c_quote="the motor burned out completely"), PACK)["verdict"] == "uncertain"
    assert verifier.check(reply(c_label="H1"), PACK)["verdict"] == "uncertain"
    assert verifier.check(reply(h_label="H9"), PACK)["verdict"] == "uncertain"
    assert verifier.check(reply(c_quote="cable"), PACK)["verdict"] == "uncertain"  # too short to mean anything


def test_malformed_replies_never_pass():
    for bad in (None, [], "related", {"verdict": "yes"}, reply(category="shared_symptom_only"), reply(c_quote=["x"])):
        assert verifier.check(bad, PACK)["verdict"] == "uncertain"


def test_unrelated_needs_no_quotes_and_examples_use_ex_labels(tmp_path, monkeypatch):
    assert verifier.check(reply(verdict="unrelated", c_quote="", h_quote=""), PACK)["verdict"] == "unrelated"
    block = verifier.examples_block({"examples": [{"context": "[C1] a\n[H2] b", "output": {"c_label": "C1"}}]})
    assert "EX-C1" in block and "EX-H2" in block and "[C1]" not in block
    assert verifier.load_set("../etc") is None and verifier.load_set("") is None


def test_verify_passes_schema_and_budget():
    seen = {}

    def call(system, user, schema, n):
        seen.update(system=system, n=n, schema=schema)
        return reply(), {"model": "fake"}
    v, meta = verifier.verify(PACK, "prompt", call)
    assert v["verdict"] == "related" and seen["n"] == verifier.TOKENS and seen["schema"] is verifier.SCHEMA


def test_scan_generates_a_card_only_after_a_related_verdict(monkeypatch):
    """Gate wiring: an 'unrelated' verdict stops before the card call and the candidate is saved as rejected."""
    from echo import ai, discovery

    class FakeStore:
        saved = []
        def set_status(self, *a, **k): pass
        def version(self, vid): return {"project": "P" + vid, "doc_id": "d" + vid}
        def chunks_of(self, vid): return [{"id": "h1"}]
        def chunk(self, cid): return {"id": cid, "version_id": cid, "text": PACK["C1" if cid == "n1" else "H1"]["text"],
                                      "loc": "1", "version": {"doc_id": "d", "title": "t", "project": "p", "kind": "k", "occurred_at": "2026-01-01"}}
        def save_discovery(self, card): self.saved.append(card); return True
        def discoveries(self, **k): return []
        def supersede_lexical_matches(self, *a): pass
    cand = {"old_version": "old", "score": .9, "cosine": .9, "lexical": .1, "shared_terms": [],
            "pairs": [{"new_chunk": "n1", "old_chunk": "h1"}]}
    monkeypatch.setattr(discovery, "candidates", lambda s, v, kg=None: ([cand], {"reference_date": "x", "dated_from": "y", "mode": "m"}))
    monkeypatch.setattr(ai, "enabled", lambda: True)
    monkeypatch.setattr(ai, "source_block", lambda k, h: f"[{k}] {h['text']}")
    monkeypatch.setattr(verifier, "ENABLED", True)
    calls = []

    def call(system, user, schema, n):
        calls.append(schema)
        return reply(verdict="unrelated", category="different_cause"), {"model": "fake", "ms": 1}
    st = FakeStore()
    discovery.scan(st, "new", call)
    assert calls == [verifier.SCHEMA] and st.saved[0]["status"] == "rejected" and st.saved[0]["mode"].startswith("verifier: unrelated")
