"""Versioned behaviour policies for the discovery judge: a small, immutable set of worked examples.

A policy file (adapt/policies/<id>.json) holds examples + provenance (source dataset/run, SHA-256). Examples are
demonstrations of the task procedure only — never evidence: their labels are rewritten into an EX- namespace so they
cannot be mistaken for, or cited as, real sources, and the validator only accepts labels of the live evidence pack.
Selecting the active policy: env ECHO_POLICY=<id> or the admin endpoint (stored in <data>/active_policy.json).
"""
import hashlib
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

DIR = Path(os.environ.get("ECHO_POLICY_DIR", Path(__file__).resolve().parent.parent / "adapt" / "policies"))
K = 6  # examples per policy: same count for every policy so comparisons differ only in the data
MAX_EXAMPLE_CHARS = 2400


def _ex(text: str) -> str:
    return re.sub(r"\b([CH]\d+)\b", r"EX-\1", text)


def select(rows: list[dict]) -> list[dict]:
    """Deterministic, balanced choice of K rows from parsed {context, output} rows: 2 same problem with a stated
    outcome, 1 with only unclear outcomes, 1 repeated decision, 2 not related. Ties broken by content hash."""
    def h(r):
        return hashlib.sha256(r["context"].encode()).hexdigest()
    buckets = {"outcome": [], "unclear": [], "decision": [], "neg": []}
    for r in sorted(rows, key=h):
        o = r["output"]
        rel = o.get("relation")
        if rel == "not_related":
            buckets["neg"].append(r)
        elif rel == "same_decision_or_proposal":
            buckets["decision"].append(r)
        elif o.get("tried") and all(t.get("outcome") == "unclear" for t in o["tried"]):
            buckets["unclear"].append(r)
        elif o.get("tried"):
            buckets["outcome"].append(r)
    plan = [("outcome", 2), ("unclear", 1), ("decision", 1), ("neg", 2)]
    out = [r for b, n in plan for r in buckets[b][:n]]
    return [r for r in out if len(r["context"]) <= MAX_EXAMPLE_CHARS][:K]


def build(policy_id: str, rows: list[dict], source: dict) -> dict:
    ex = [{"context": _ex(r["context"]), "output": json.loads(_ex(json.dumps(r["output"])))} for r in select(rows)]
    body = json.dumps(ex, sort_keys=True)
    return {"id": policy_id, "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source": source, "examples": ex, "examples_sha256": hashlib.sha256(body.encode()).hexdigest()}


def load(policy_id: str) -> dict | None:
    if not re.fullmatch(r"[a-z0-9_-]{1,40}", policy_id or ""):
        return None  # ids only: never a path from configuration or a request
    p = DIR / f"{policy_id}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


def decision(policy_id: str) -> dict:
    """Promotion status from decisions.json; a policy without an entry is experimental."""
    f = DIR / "decisions.json"
    d = (json.loads(f.read_text(encoding="utf-8")) if f.is_file() else {}).get(policy_id) or {}
    return {"status": d.get("status", "experimental"), "evidence": d.get("evidence"), "reason": d.get("reason")}


def available() -> list[dict]:
    out = []
    for p in sorted(DIR.glob("*.json")):
        if p.name == "decisions.json":
            continue
        d = json.loads(p.read_text(encoding="utf-8"))
        out.append({"id": d["id"], **decision(d["id"]), "created_at": d["created_at"], "source": d["source"], "examples": len(d["examples"]),
                    "examples_sha256": d["examples_sha256"]})
    return out


def active_record(data_dir: Path | None = None) -> dict | None:
    f = (data_dir / "active_policy.json") if data_dir else None
    return json.loads(f.read_text(encoding="utf-8")) if f and f.is_file() else None


def active_id(data_dir: Path | None = None) -> str | None:
    """The EFFECTIVE policy id: ECHO_POLICY overrides the admin-chosen file."""
    if os.environ.get("ECHO_POLICY"):
        return os.environ["ECHO_POLICY"]
    rec = active_record(data_dir)
    return rec["id"] if rec else None


def override_source(data_dir: Path | None = None) -> str:
    return "env" if os.environ.get("ECHO_POLICY") else "file" if active_record(data_dir) else "none"


def examples_block(policy: dict | None) -> str:
    if not policy or not policy.get("examples"):
        return ""
    parts = [f"Example {i} (synthetic, NOT evidence; its EX- labels never apply to the real task):\n"
             f"{e['context']}\nCorrect output: {json.dumps(e['output'], ensure_ascii=False)}"
             for i, e in enumerate(policy["examples"], 1)]
    return "\n\nWorked examples of the procedure:\n\n" + "\n\n".join(parts)
