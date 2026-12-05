"""Vet Adaption output for the precision verifier: keep a row only if it is still a correct, grounded verdict.

    python adapt/verifier/vet.py <experiment folder, e.g. adapt/verifier_pilot>

Checks per row (deterministic, no model): enhanced_completion parses as one JSON object with exactly the verifier
keys; verdict equals the reviewed label of the matching seed row (matched by original context); category agrees
with the verdict; both quotes are word for word inside the cited C / H excerpt of the ORIGINAL context; reason is
1-40 words. Writes <folder>/out/accepted.jsonl + vet_report.json (counts and reasons, no row text).
"""
import hashlib
import json
import re
import sys
from pathlib import Path

KEYS = {"verdict", "category", "c_label", "c_quote", "h_label", "h_quote", "reason"}
REL = {"same_mechanism", "same_decision", "same_risk"}


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w%.$/-]+", " ", s.lower())).strip(" .")


def blocks(context: str) -> dict[str, str]:
    parts = re.split(r"^\[([CH]\d+)\] [^\n]*\n", context, flags=re.M)
    return {parts[i]: parts[i + 1] for i in range(1, len(parts) - 1, 2)}


def vet(row: dict, labels: dict) -> tuple[dict | None, str]:
    ctx = row.get("original_context") or row.get("context") or ""
    want = labels.get(hashlib.sha256(ctx.encode()).hexdigest())
    if want is None:
        return None, "no matching seed row"
    try:
        raw = (row.get("enhanced_completion") or "").strip()
        raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw)  # format only: a fenced JSON block is the same object
        o = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None, "completion is not JSON"
    if not isinstance(o, dict) or set(o) != KEYS or not all(isinstance(o[k], str) for k in KEYS):
        return None, "wrong keys or types"
    if o["verdict"] != want:
        return None, f"verdict {o['verdict']} != label {want}"
    if (o["verdict"] == "related") != (o["category"] in REL):
        return None, "category disagrees with verdict"
    b = blocks(ctx)
    for lab, q, side in ((o["c_label"], o["c_quote"], "C"), (o["h_label"], o["h_quote"], "H")):
        if not lab.startswith(side) or lab not in b or len(q.split()) < 3 or norm(q) not in norm(b[lab]):
            return None, f"{side} quote not word for word in its excerpt"
    if not 1 <= len(o["reason"].split()) <= 40:
        return None, "reason length"
    return {"context": ctx, "output": o}, "ok"


def main():
    exp = Path(sys.argv[1])
    seed = [json.loads(x) for x in (exp / "seed.jsonl").read_text(encoding="utf-8").splitlines()]
    labels = {hashlib.sha256(r["context"].encode()).hexdigest(): json.loads(r["output"])["verdict"] for r in seed}
    rows = [json.loads(x) for x in (exp / "out" / "adapted.jsonl").read_text(encoding="utf-8").splitlines()]
    acc, reasons = [], {}
    for r in rows:
        k, why = vet(r, labels)
        reasons[why] = reasons.get(why, 0) + 1
        if k:
            acc.append(k)
    (exp / "out" / "accepted.jsonl").write_text("".join(json.dumps(a, ensure_ascii=False) + "\n" for a in acc), encoding="utf-8")
    rep = {"seed_rows": len(seed), "adapted_rows": len(rows), "accepted_rows": len(acc), "rejected_rows": len(rows) - len(acc),
           "reasons": reasons, "adapted_sha256": hashlib.sha256((exp / "out" / "adapted.jsonl").read_bytes()).hexdigest(),
           "accepted_sha256": hashlib.sha256((exp / "out" / "accepted.jsonl").read_bytes()).hexdigest()}
    (exp / "out" / "vet_report.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
