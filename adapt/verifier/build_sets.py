"""Build the two matched verifier example sets from the vetted pilot: same rows, same trimmed contexts.

    python adapt/verifier/build_sets.py

verifier_raw_v2     = the reviewed seed outputs for those rows
verifier_adapted_v2 = Adaption's vetted outputs for the same rows
Rows: deterministic choice of 2 related + 2 unrelated among rows accepted by vet.py. Each context keeps only the
C/H blocks either output cites (union), so both sets show identical evidence and differ only in the outputs.
"""
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
PILOT = HERE.parent / "verifier_pilot"


def trim(context: str, keep: set[str]) -> str:
    parts = re.split(r"^(?=\[[CH]\d+\] )", context, flags=re.M)
    return "\n\n".join(p.strip() for p in parts if (m := re.match(r"\[([CH]\d+)\]", p)) and m.group(1) in keep)


def main():
    seed = {hashlib.sha256((r := json.loads(x))["context"].encode()).hexdigest(): json.loads(r["output"])
            for x in (PILOT / "seed.jsonl").read_text(encoding="utf-8").splitlines()}
    acc = [json.loads(x) for x in (PILOT / "out" / "accepted.jsonl").read_text(encoding="utf-8").splitlines()]
    rows = sorted(acc, key=lambda a: hashlib.sha256(a["context"].encode()).hexdigest())
    pick = [a for a in rows if a["output"]["verdict"] == "related"][:2] + [a for a in rows if a["output"]["verdict"] == "unrelated"][:2]
    sets = {"verifier_raw_v2": [], "verifier_adapted_v2": []}
    for a in pick:
        raw = seed[hashlib.sha256(a["context"].encode()).hexdigest()]
        keep = {raw["c_label"], raw["h_label"], a["output"]["c_label"], a["output"]["h_label"]}
        ctx = trim(a["context"], keep)
        sets["verifier_raw_v2"].append({"context": ctx, "output": raw})
        sets["verifier_adapted_v2"].append({"context": ctx, "output": a["output"]})
    vet = json.loads((PILOT / "out" / "vet_report.json").read_text(encoding="utf-8"))
    man = json.loads((PILOT / "manifest.json").read_text(encoding="utf-8"))
    (HERE / "sets").mkdir(exist_ok=True)
    for sid, ex in sets.items():
        body = json.dumps(ex, sort_keys=True)
        out = {"id": sid, "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "source": {"pilot_dataset_id": man.get("dataset_id"), "run_id": man.get("run_id"),
                          "seed_sha256": man.get("seed_sha256"), "adapted_sha256": vet["adapted_sha256"],
                          "accepted_sha256": vet["accepted_sha256"],
                          "outputs": "reviewed seed labels" if sid.startswith("verifier_raw") else "Adaption adapted, vetted"},
               "examples": ex, "examples_sha256": hashlib.sha256(body.encode()).hexdigest(),
               "prompt_chars": sum(len(e["context"]) + len(json.dumps(e["output"])) for e in ex)}
        (HERE / "sets" / f"{sid}.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
        print(sid, len(ex), "examples,", out["prompt_chars"], "chars, sha", out["examples_sha256"][:12])


if __name__ == "__main__":
    main()
