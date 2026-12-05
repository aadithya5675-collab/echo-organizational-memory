"""Judge policies: immutable worked examples whose labels live in an EX- namespace and are never accepted as evidence."""
import json

from echo import discovery, policy


def test_example_labels_are_rewritten_and_rejected_as_citations(store):
    pol = json.loads((policy.DIR / "baseline_v0.json").read_text(encoding="utf-8"))
    text = json.dumps(pol["examples"])
    assert "EX-C1" in text and '"C1"' not in text and len(pol["examples"]) == policy.K
    assert "NOT evidence" in policy.examples_block(pol)
    pack = {"C1": {}, "H1": {}}
    card, probs = discovery.validate_card({"relation": "same_kind_of_problem", "headline": "h",
                                           "current_problem": {"text": "t", "ids": ["EX-C1"]},
                                           "past_problem": {"text": "t", "ids": ["H1"]}, "tried": [],
                                           "why_relevant": {"text": "t", "ids": ["C1", "H1"]},
                                           "differences": "d", "suggestion": "s"}, pack)
    assert card is None and probs


def test_policy_ids_are_never_paths():
    assert policy.load("../../secrets") is None and policy.load("baseline_v0")["id"] == "baseline_v0"


def test_decisions_reject_measured_losers_and_default_to_experimental(tmp_path, monkeypatch):
    for pid in ("adapted_v1", "baseline_v0"):
        d = policy.decision(pid)
        assert d["status"] == "rejected" and "false cards" in d["reason"] and d["evidence"].endswith("04-heldout-rerun.json")
    monkeypatch.setattr(policy, "DIR", tmp_path)
    assert policy.decision("anything")["status"] == "experimental"
    assert all(p["id"] != "decisions" for p in policy.available())
