"""Paired evaluation of ECHO Adapt on the frozen, independent held-out set (adapt/heldout).

    python scripts/eval_adapt.py --out results/adapt-heldout [--conditions A B C D] [--modes semantic lexical]

Conditions (same hosted model, same library, same notes, same candidate caps, same token budget):
  A  previous ECHO: no compiled memory recall, no worked examples
  B  original seed policy (baseline_v0), no memory recall
  C  compiled memory recall + baseline_v0
  D  compiled memory recall + adapted policy (adapted_v1, built from vetted Adaption output)
  V0 A + precision verifier gate, no examples            (v2 experiment; card generated only after "related")
  VR A + precision verifier gate + raw seed examples     (adapt/verifier/sets/verifier_raw_v2)
  VA A + precision verifier gate + Adaption-adapted examples (adapt/verifier/sets/verifier_adapted_v2)
Sets: heldout = adapt/heldout (frozen v1; disclosed after its two runs, now used as development data),
heldout2 = adapt/heldout2 (frozen v2, unseen until the candidate is chosen), dev = the samples dev notes.
Candidates are captured right after the gate (discovery.candidates), before card caps, generation or saving.
Only validated AI-explained shown cards count as AI hits; retrieval-only shown cards and failures are reported apart.
Modes: semantic = local all-minilm sentence embeddings; lexical = embeddings off (the cloud configuration).
The library is seeded once per mode; its memory is compiled once (same policy for C and D). Each note is added,
compiled, scanned and deleted again, so every condition sees the same library. Token usage is the provider's count.
"""
import argparse
import hashlib
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
HELD = ROOT / "adapt" / "heldout"
SETS = {"heldout": HELD, "heldout2": ROOT / "adapt" / "heldout2", "dev": ROOT / "samples"}
VSETS = {"V0": "", "VR": "verifier_raw_v2", "VA": "verifier_adapted_v2"}  # dev = the original sample corpus and its dev discovery notes


def labels_for(which: str) -> list[dict]:
    if which.startswith("heldout"):
        return json.loads((SETS[which] / "labels.json").read_text(encoding="utf-8"))["discovery"]
    rows = json.loads((ROOT / "samples" / "eval" / "questions.json").read_text(encoding="utf-8"))["discovery"]
    return [{**r, "file": "eval/" + r["file"], "kind": "positive" if r["expect"] else "unrelated"}
            for r in rows if r["split"] == "dev"]


def score(kind: str, label: str | None, shown: list, ai_shown: list, gated: list, shown_cards: list) -> dict:
    """Per-note scoring. A hard negative's label names its DECOY (the record that shares jargon but not the cause):
    showing it is a false card, and the correct behaviour is to show nothing. Uncertain/unrelated notes have no label."""
    exp = None if kind == "hard_negative" else label
    return {"expect": exp, "decoy": label if kind == "hard_negative" else None,
            "candidate_recall": (exp in gated) if exp else None,
            "hit": (exp in shown) if exp else None, "ai_hit": (exp in ai_shown) if exp else None,
            "false_cards": len([k for k in shown if k != exp]), "false_ai_cards": len([k for k in ai_shown if k != exp]),
            "decoy_shown": (label in shown) if kind == "hard_negative" else None,
            "retrieval_only_shown": len(shown) - len(ai_shown), "abstained": (not shown) if not exp else None,
            "current_version_ok": all(not c.get("stale") for c in shown_cards) if exp else None}


def aggregate(recs: list[dict]) -> dict:
    pos = [r for r in recs if r["expect"]]
    neg = [r for r in recs if not r["expect"]]
    tp = sum(r["hit"] for r in pos)
    fp = sum(r["false_cards"] for r in recs)
    return {
        "positives": len(pos), "negatives": len(neg), "hits": tp,
        "candidate_recall": sum(bool(r["candidate_recall"]) for r in pos),
        "false_cards_total": fp, "false_cards_on_negatives": sum(r["false_cards"] for r in neg),
        "decoys_shown": sum(bool(r.get("decoy_shown")) for r in recs),
        "precision": round(tp / (tp + fp), 3) if tp + fp else None, "recall": round(tp / len(pos), 3) if pos else None,
        "by_kind": {k: f"{sum(bool(r['hit']) for r in recs if r['kind'] == k and r['expect'])}/{sum(1 for r in recs if r['kind'] == k and r['expect'])} hits, "
                       f"{sum(r['false_cards'] for r in recs if r['kind'] == k)} false" for k in sorted({r['kind'] for r in recs})},
        "median_seconds": statistics.median(r["seconds"] for r in recs),
        "prompt_tokens": sum(r["prompt_tokens"] for r in recs), "completion_tokens": sum(r["completion_tokens"] for r in recs),
        "ai_hits": sum(bool(r["ai_hit"]) for r in pos), "false_ai_cards": sum(r["false_ai_cards"] for r in recs),
        "retrieval_only_shown": sum(r["retrieval_only_shown"] for r in recs), "model_failures": sum(r["model_failures"] for r in recs),
        "abstained_on_negatives": f"{sum(bool(r['abstained']) for r in neg)}/{len(neg)}"}


def rescore(path: Path) -> dict:
    """Recompute scores from saved records only (no model calls), e.g. after a scoring fix."""
    res = json.loads((path / "results.json").read_text(encoding="utf-8"))
    for run_ in res["runs"]:
        for d in run_["conditions"].values():
            if "records" not in d:
                continue
            for r in d["records"]:
                shown_cards = [c for c in r["cards"] if c["status"] == "shown"]
                label = r.get("label_expect") or r.get("decoy") or r["expect"]  # saved records keep the raw label
                r.update(score(r["kind"], label, r["shown"], [c["old"] for c in shown_cards if c.get("insight")],
                               r["gated_candidates"], shown_cards))
            d.update(aggregate(d["records"]))
    res["meta"]["rescored"] = "hard negatives scored against their decoy label (scripts/eval_adapt.py score())"
    return res


def run(mode: str, conditions: list[str], which: str = "heldout") -> dict:
    from echo import ai, api, discovery, memory, policy, retrieval, verifier
    from echo.ingest import extract
    from echo.store import Store
    if mode == "lexical":
        retrieval.EMBED.model = None
    tmp = Path(tempfile.mkdtemp(prefix=f"echo-adapt-{mode}-"))
    api.SAMPLES = SETS[which]
    st = Store(tmp)
    api.STATE["store"] = st
    api.seed(st, background=False)
    t = time.perf_counter()
    u0 = dict(ai.USAGE)
    needs_memory = any(c in ("C", "D") for c in conditions)  # memory is compiled only if a condition recalls it
    compiled = [memory.compile_version(st, v) for v in st.eligible(history=True)] if needs_memory else []
    ingest = {"versions": len(compiled), "status": {s: compiled.count(s) for s in set(compiled)},
              "seconds": round(time.perf_counter() - t, 1),
              "prompt_tokens": ai.USAGE["prompt_tokens"] - u0["prompt_tokens"],
              "completion_tokens": ai.USAGE["completion_tokens"] - u0["completion_tokens"]}
    labels = labels_for(which)
    pols = {"A": None, "B": policy.load("baseline_v0"), "C": policy.load("baseline_v0"), "D": policy.load("adapted_v1"),
            "V0": None, "VR": None, "VA": None}
    out = {"mode": mode, "ingest": ingest, "conditions": {}}
    for cond in conditions:
        if cond == "D" and pols["D"] is None:
            out["conditions"]["D"] = {"skipped": "adapted_v1 policy not built"}
            continue
        discovery.MEMORY_RECALL = cond in ("C", "D")
        verifier.ENABLED = cond in VSETS
        vset = verifier.load_set(VSETS[cond]) if cond in VSETS else None
        if cond in ("VR", "VA") and vset is None:
            out["conditions"][cond] = {"skipped": f"{VSETS[cond]} not built"}
            continue
        verifier.SET_ID = VSETS.get(cond, "")
        recs = []
        for it in labels:
            f = SETS[which] / it["file"]
            v = st.add({"title": f.stem, "project": it["project"], "kind": "update", "occurred_at": it["date"]},
                       extract(f.name, f.read_bytes()), "eval")
            retrieval.index_version(st, v["id"])
            u = dict(ai.USAGE)
            t = time.perf_counter()
            if discovery.MEMORY_RECALL:
                memory.compile_version(st, v["id"])
            gated, _facts = discovery.candidates(st, v["id"])
            gated_keys = [st.version(g["old_version"])["doc_key"] for g in gated]
            res = discovery.scan(st, v["id"], policy=pols.get(cond))
            cards = st.discoveries(new_version=v["id"], include_hidden=True)
            shown = [c["old"]["doc_key"] for c in cards if c["status"] == "shown"]
            ai_shown = [c["old"]["doc_key"] for c in cards if c["status"] == "shown" and c.get("insight")]
            failed = [c["old"]["doc_key"] for c in cards if c["mode"].startswith("retrieval-only") and "AI off" not in c["mode"]]
            recs.append({"file": it["file"], "kind": it["kind"], "label_expect": it["expect"], "shown": shown,
                         "rejected": [c["old"]["doc_key"] for c in cards if c["status"] == "rejected"],
                         "candidates": res.get("candidates"),
                         "gated_candidates": gated_keys,
                         "model_failures": len(failed),
                         **score(it["kind"], it["expect"], shown, ai_shown, gated_keys,
                                 [c for c in cards if c["status"] == "shown"]),
                         "seconds": round(time.perf_counter() - t, 2),
                         "prompt_tokens": ai.USAGE["prompt_tokens"] - u["prompt_tokens"],
                         "completion_tokens": ai.USAGE["completion_tokens"] - u["completion_tokens"],
                         "cards": [{"old": c["old"]["doc_key"], "status": c["status"], "mode": c["mode"],
                                    "insight": c["insight"], "signals": c["signals"]} for c in cards]})
            st.delete(v["doc_id"])
            print(f"  {mode:8s} {cond} {it['file'][:34]:34s} expect={it['expect']} shown={shown}", flush=True)
        out["conditions"][cond] = {
            **aggregate(recs),
            "prompt_sha256": {"card": hashlib.sha256(discovery.CARD_SYSTEM.encode()).hexdigest()[:12],
                              "verifier": hashlib.sha256((verifier.SYSTEM + verifier.examples_block(vset)).encode()).hexdigest()[:12] if cond in VSETS else None},
            "caps": {"max_cards": discovery.MAX_CARDS, "per_project": discovery.PER_PROJECT, "card_tokens": discovery.CARD_TOKENS,
                     "verifier_tokens": verifier.TOKENS if cond in VSETS else None},
            "policy": pols.get(cond) and {"id": pols[cond]["id"], "examples_sha256": pols[cond]["examples_sha256"]},
            "verifier_set": vset and {"id": vset["id"], "examples_sha256": vset["examples_sha256"]},
            "records": recs}
    shutil.rmtree(tmp, ignore_errors=True)
    api.STATE.clear()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--conditions", nargs="+", default=["A", "B", "C", "D"])
    ap.add_argument("--modes", nargs="+", default=["semantic", "lexical"])
    ap.add_argument("--set", default="heldout", choices=["heldout", "heldout2", "dev"])
    ap.add_argument("--rescore", action="store_true", help="recompute scores of --out/results.json; no model calls")
    a = ap.parse_args()
    from echo import ai, memory
    if a.rescore:
        res = rescore(Path(a.out))
        git = res["meta"]["git"]
    elif not ai.enabled():
        sys.exit("AI provider not enabled (set ECHO_LLM_PROVIDER and its key).")
    git = res["meta"]["git"] if a.rescore else subprocess.run(["git", "rev-parse", "--short=12", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    meta = {"git": git, "provider": ai.PROVIDER, "model": ai.MODEL, "reasoning": ai.ADAPTION_REASONING,
            "memory_policy": memory.POLICY, "set": a.set, "heldout": "adapt/heldout (frozen in 080c459)", "heldout2": "adapt/heldout2 (frozen v2)", "started": time.strftime("%Y-%m-%dT%H:%M:%S")}
    if not a.rescore:
        res = {"meta": meta, "runs": [run(m, a.conditions, a.set) for m in a.modes]}
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    lines = [f"# ECHO Adapt held-out evaluation", "", f"git `{git}`, {ai.PROVIDER} `{ai.MODEL}` (reasoning {ai.ADAPTION_REASONING}), memory policy `{memory.POLICY}`", ""]
    for r in res["runs"]:
        lines += [f"## Mode: {r['mode']}", "", f"Ingest memory compile: {r['ingest']}", "",
                  "| Condition | Hits (AI-explained) | Gated candidate recall | False cards (AI) (on negatives) | Abstained on negatives | Retrieval-only shown / model failures | Precision | Recall | Median s | Prompt / completion tokens |",
                  "|---|---|---|---|---|---|---|---|---|---|"]
        for c, d in r["conditions"].items():
            if "skipped" in d:
                lines.append(f"| {c} | skipped: {d['skipped']} | | | | | | |")
                continue
            lines.append(f"| {c} | {d['hits']}/{d['positives']} ({d['ai_hits']}) | {d['candidate_recall']}/{d['positives']} | {d['false_cards_total']} ({d['false_ai_cards']}) ({d['false_cards_on_negatives']} on {d['negatives']}) | "
                         f"{d['abstained_on_negatives']} | {d['retrieval_only_shown']} / {d['model_failures']} | "
                         f"{d['precision']} | {d['recall']} | {d['median_seconds']} | {d['prompt_tokens']} / {d['completion_tokens']} |")
        lines.append("")
        for c, d in r["conditions"].items():
            if "by_kind" in d:
                lines.append(f"- {c}: " + "; ".join(f"{k}: {v}" for k, v in d["by_kind"].items()))
        lines.append("")
    (out / "summary.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
