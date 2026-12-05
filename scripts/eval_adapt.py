"""Paired evaluation of ECHO Adapt on the frozen, independent held-out set (adapt/heldout).

    python scripts/eval_adapt.py --out results/adapt-heldout [--conditions A B C D] [--modes semantic lexical]

Conditions (same hosted model, same library, same notes, same candidate caps, same token budget):
  A  previous ECHO: no compiled memory recall, no worked examples
  B  original seed policy (baseline_v0), no memory recall
  C  compiled memory recall + baseline_v0
  D  compiled memory recall + adapted policy (adapted_v1, built from vetted Adaption output)
Modes: semantic = local all-minilm sentence embeddings; lexical = embeddings off (the cloud configuration).
The library is seeded once per mode; its memory is compiled once (same policy for C and D). Each note is added,
compiled, scanned and deleted again, so every condition sees the same library. Token usage is the provider's count.
"""
import argparse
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
SETS = {"heldout": HELD, "dev": ROOT / "samples"}  # dev = the original sample corpus and its dev discovery notes


def labels_for(which: str) -> list[dict]:
    if which == "heldout":
        return json.loads((HELD / "labels.json").read_text(encoding="utf-8"))["discovery"]
    rows = json.loads((ROOT / "samples" / "eval" / "questions.json").read_text(encoding="utf-8"))["discovery"]
    return [{**r, "file": "eval/" + r["file"], "kind": "positive" if r["expect"] else "unrelated"}
            for r in rows if r["split"] == "dev"]


def run(mode: str, conditions: list[str], which: str = "heldout") -> dict:
    from echo import ai, api, discovery, memory, policy, retrieval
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
    compiled = [memory.compile_version(st, v) for v in st.eligible(history=True)]
    ingest = {"versions": len(compiled), "status": {s: compiled.count(s) for s in set(compiled)},
              "seconds": round(time.perf_counter() - t, 1),
              "prompt_tokens": ai.USAGE["prompt_tokens"] - u0["prompt_tokens"],
              "completion_tokens": ai.USAGE["completion_tokens"] - u0["completion_tokens"]}
    labels = labels_for(which)
    pols = {"A": None, "B": policy.load("baseline_v0"), "C": policy.load("baseline_v0"), "D": policy.load("adapted_v1")}
    out = {"mode": mode, "ingest": ingest, "conditions": {}}
    for cond in conditions:
        if cond == "D" and pols["D"] is None:
            out["conditions"]["D"] = {"skipped": "adapted_v1 policy not built"}
            continue
        discovery.MEMORY_RECALL = cond in ("C", "D")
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
            res = discovery.scan(st, v["id"], policy=pols[cond])
            cards = st.discoveries(new_version=v["id"], include_hidden=True)
            shown = [c["old"]["doc_key"] for c in cards if c["status"] == "shown"]
            exp = it["expect"]
            recs.append({"file": it["file"], "kind": it["kind"], "expect": exp, "shown": shown,
                         "rejected": [c["old"]["doc_key"] for c in cards if c["status"] == "rejected"],
                         "candidates": res.get("candidates"),
                         "candidate_recall": (exp in [st.version(c["old_version"])["doc_key"] for c in cards]) if exp else None,
                         "hit": (exp in shown) if exp else None,
                         "false_cards": len([k for k in shown if k != exp]),
                         "seconds": round(time.perf_counter() - t, 2),
                         "prompt_tokens": ai.USAGE["prompt_tokens"] - u["prompt_tokens"],
                         "completion_tokens": ai.USAGE["completion_tokens"] - u["completion_tokens"],
                         "cards": [{"old": c["old"]["doc_key"], "status": c["status"], "mode": c["mode"],
                                    "insight": c["insight"], "signals": c["signals"]} for c in cards]})
            st.delete(v["doc_id"])
            print(f"  {mode:8s} {cond} {it['file'][:34]:34s} expect={exp} shown={shown}", flush=True)
        pos = [r for r in recs if r["expect"]]
        neg = [r for r in recs if not r["expect"]]
        tp = sum(r["hit"] for r in pos)
        fp = sum(r["false_cards"] for r in recs)
        out["conditions"][cond] = {
            "positives": len(pos), "negatives": len(neg), "hits": tp,
            "candidate_recall": sum(bool(r["candidate_recall"]) for r in pos),
            "false_cards_total": fp, "false_cards_on_negatives": sum(r["false_cards"] for r in neg),
            "precision": round(tp / (tp + fp), 3) if tp + fp else None, "recall": round(tp / len(pos), 3) if pos else None,
            "by_kind": {k: f"{sum(bool(r['hit']) for r in recs if r['kind'] == k and r['expect'])}/{sum(1 for r in recs if r['kind'] == k and r['expect'])} hits, "
                           f"{sum(r['false_cards'] for r in recs if r['kind'] == k)} false" for k in sorted({r['kind'] for r in recs})},
            "median_seconds": statistics.median(r["seconds"] for r in recs),
            "prompt_tokens": sum(r["prompt_tokens"] for r in recs), "completion_tokens": sum(r["completion_tokens"] for r in recs),
            "policy": pols[cond] and {"id": pols[cond]["id"], "examples_sha256": pols[cond]["examples_sha256"]},
            "records": recs}
    shutil.rmtree(tmp, ignore_errors=True)
    api.STATE.clear()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--conditions", nargs="+", default=["A", "B", "C", "D"])
    ap.add_argument("--modes", nargs="+", default=["semantic", "lexical"])
    ap.add_argument("--set", default="heldout", choices=["heldout", "dev"])
    a = ap.parse_args()
    from echo import ai, memory
    if not ai.enabled():
        sys.exit("AI provider not enabled (set ECHO_LLM_PROVIDER and its key).")
    git = subprocess.run(["git", "rev-parse", "--short=12", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    meta = {"git": git, "provider": ai.PROVIDER, "model": ai.MODEL, "reasoning": ai.ADAPTION_REASONING,
            "memory_policy": memory.POLICY, "set": a.set, "heldout": "adapt/heldout (frozen in 080c459)", "started": time.strftime("%Y-%m-%dT%H:%M:%S")}
    res = {"meta": meta, "runs": [run(m, a.conditions, a.set) for m in a.modes]}
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    lines = [f"# ECHO Adapt held-out evaluation", "", f"git `{git}`, {ai.PROVIDER} `{ai.MODEL}` (reasoning {ai.ADAPTION_REASONING}), memory policy `{memory.POLICY}`", ""]
    for r in res["runs"]:
        lines += [f"## Mode: {r['mode']}", "", f"Ingest memory compile: {r['ingest']}", "",
                  "| Condition | Hits | Candidate recall | False cards (on negatives) | Precision | Recall | Median s | Prompt / completion tokens |",
                  "|---|---|---|---|---|---|---|---|"]
        for c, d in r["conditions"].items():
            if "skipped" in d:
                lines.append(f"| {c} | skipped: {d['skipped']} | | | | | | |")
                continue
            lines.append(f"| {c} | {d['hits']}/{d['positives']} | {d['candidate_recall']}/{d['positives']} | {d['false_cards_total']} ({d['false_cards_on_negatives']} on {d['negatives']}) | "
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
