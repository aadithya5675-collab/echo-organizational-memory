"""Held-out scoring: a hard negative's label is its decoy, so showing it is a false card, not a hit."""
import importlib.util
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("eval_adapt", Path(__file__).resolve().parent.parent / "scripts" / "eval_adapt.py")
ev = importlib.util.module_from_spec(spec)
sys.modules["eval_adapt"] = ev
spec.loader.exec_module(ev)


def test_decoy_shown_is_a_false_card_and_quiet_is_correct():
    s = ev.score("hard_negative", "decoy-doc", ["decoy-doc"], ["decoy-doc"], ["decoy-doc"], [{}])
    assert s["expect"] is None and s["false_cards"] == 1 and s["decoy_shown"] and s["abstained"] is False
    q = ev.score("hard_negative", "decoy-doc", [], [], ["decoy-doc"], [])
    assert q["false_cards"] == 0 and q["abstained"] is True


def test_positive_scoring_unchanged():
    s = ev.score("positive", "right", ["right", "other"], ["right"], ["right"], [{}, {}])
    assert s["hit"] and s["ai_hit"] and s["false_cards"] == 1 and s["candidate_recall"]
    agg = ev.aggregate([{**s, "kind": "positive", "seconds": 1, "prompt_tokens": 1, "completion_tokens": 1, "model_failures": 0},
                        {**ev.score("hard_negative", "d", [], [], [], []), "kind": "hard_negative", "seconds": 1,
                         "prompt_tokens": 1, "completion_tokens": 1, "model_failures": 0}])
    assert agg["positives"] == 1 and agg["negatives"] == 1 and agg["hits"] == 1 and agg["abstained_on_negatives"] == "1/1"
