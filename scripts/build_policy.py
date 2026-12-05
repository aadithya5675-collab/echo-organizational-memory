"""Build an immutable judge policy from task rows.

    python scripts/build_policy.py baseline_v0 adapt/seed/seed.jsonl          # original seed
    python scripts/build_policy.py adapted_v1 adapt/out/accepted.jsonl        # vetted Adaption output

Rows need `context` and `output` (a JSON string or object). The same deterministic selection is used for every policy.
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from echo import policy  # noqa: E402

pid, src = sys.argv[1], ROOT / sys.argv[2]
rows = []
for line in src.read_text(encoding="utf-8").splitlines():
    r = json.loads(line)
    out = r["output"] if isinstance(r["output"], dict) else json.loads(r["output"])
    rows.append({"context": r["context"], "output": out})
manifest = json.loads((ROOT / "adapt" / "manifest.json").read_text(encoding="utf-8")) if (ROOT / "adapt" / "manifest.json").exists() else {}
source = {"file": sys.argv[2], "rows": len(rows), "sha256": hashlib.sha256(src.read_bytes()).hexdigest(),
          "dataset_id": manifest.get("dataset_id"), "run_id": manifest.get("run_id") if "adapted" in pid else None}
pol = policy.build(pid, rows, source)
policy.DIR.mkdir(parents=True, exist_ok=True)
out = policy.DIR / f"{pid}.json"
if out.exists():
    sys.exit(f"{out.name} exists; policies are immutable — use a new id.")
out.write_text(json.dumps(pol, indent=1, ensure_ascii=False), encoding="utf-8")
print(pid, len(pol["examples"]), "examples", pol["examples_sha256"][:12], [e["output"]["relation"] for e in pol["examples"]])
