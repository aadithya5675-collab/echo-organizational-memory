"""Validates seed.jsonl against meta.jsonl. stdlib only."""
import json, os, re, collections

here = os.path.dirname(os.path.abspath(__file__))
RELS = {"not_related", "same_kind_of_problem", "same_decision_or_proposal", "same_risk"}
OUTC = {"worked", "failed", "partial", "unclear"}
KINDS = {"positive", "positive_no_outcome", "decision", "hard_negative", "adversarial"}
BANNED = ["stale connection", "connection pool", "certificate", "tls", "timezone", "midnight",
          "disk space", "no space left", "feature flag", "duplicate notification", "status report",
          "cadence", "actuator", "voltage"]
HDR = re.compile(r'^\[([CH]\d+)\] project: (.+?) \| document: "(.+?)" \((.+?)\) \| event date: (\d{4}-\d{2}-\d{2}) \| location: ¶(\d+)$')

errs = []
def bad(i, m): errs.append("row %d: %s" % (i, m))

rows = [json.loads(l) for l in open(os.path.join(here, "seed.jsonl"), encoding="utf-8")]
meta = [json.loads(l) for l in open(os.path.join(here, "meta.jsonl"), encoding="utf-8")]
if len(rows) != len(meta): bad(-1, "seed/meta length mismatch")
instr = {r["instruction"] for r in rows}
if len(instr) != 1: bad(-1, "instruction not identical across rows")

fam_kinds = collections.defaultdict(set)
for i, (r, m) in enumerate(zip(rows, meta)):
    if set(r) != {"instruction", "context", "output"}: bad(i, "keys")
    if set(m) != {"row", "family", "kind", "projects"} or m["row"] != i or m["kind"] not in KINDS:
        bad(i, "meta shape")
    fam_kinds[m["family"]].add(m["kind"])
    ctx = r["context"]
    labels, dates = {}, {}
    blocks = ctx.split("\n\n")
    for b in blocks:
        head, _, body = b.partition("\n")
        mm = HDR.match(head)
        if not mm: bad(i, "bad header: " + head[:60]); continue
        lab = mm.group(1)
        labels[lab] = mm.group(2); dates[lab] = mm.group(5)
        w = len(body.split())
        if not 40 <= w <= 160: bad(i, "%s has %d words" % (lab, w))
    C = [l for l in labels if l[0] == "C"]; H = [l for l in labels if l[0] == "H"]
    if not 1 <= len(C) <= 2 or not 1 <= len(H) <= 4: bad(i, "excerpt counts C=%d H=%d" % (len(C), len(H)))
    if len({labels[l] for l in C}) != 1 or len({labels[l] for l in H}) != 1 or labels.get("C1") == labels.get("H1"):
        bad(i, "project structure")
    if C and H and max(dates[l] for l in H) >= min(dates[l] for l in C): bad(i, "H date not before C date")
    low = (ctx + " " + r["output"]).lower()
    for k in BANNED:
        if k in low: bad(i, "reserved keyword: " + k)
    if re.search(r"\bUTC\b", ctx + " " + r["output"], re.I): bad(i, "reserved keyword: UTC")
    try:
        o = json.loads(r["output"])
    except Exception as ex:
        bad(i, "output not JSON"); continue
    if r["output"] != json.dumps(o, separators=(",", ":"), ensure_ascii=False): bad(i, "output not compact")
    if list(o) != ["relation", "headline", "current_problem", "past_problem", "tried", "why_relevant", "differences", "suggestion"]:
        bad(i, "output keys/order"); continue
    if o["relation"] not in RELS: bad(i, "relation enum")
    def ids_ok(blk, name, need):
        ids = blk["ids"]
        if not all(x in labels for x in ids): bad(i, name + " id not in context")
        for pre in need:
            if not any(x[0] == pre for x in ids): bad(i, name + " lacks %s id" % pre)
        for x in ids:
            if x[0] not in need: bad(i, name + " has wrong-side id " + x)
    if o["relation"] == "not_related":
        if o["headline"] != "-" or o["differences"] != "-" or o["suggestion"] != "-" or o["tried"] != []: bad(i, "not_related dashes")
        for k in ("current_problem", "past_problem", "why_relevant"):
            if o[k]["text"] != "-" or o[k]["ids"] != []: bad(i, "not_related %s" % k)
        if m["kind"] not in ("hard_negative", "adversarial"): bad(i, "kind/relation mismatch")
    else:
        if m["kind"] in ("hard_negative",): bad(i, "kind/relation mismatch")
        if len(o["headline"].split()) > 15 or o["headline"] == "-": bad(i, "headline")
        if labels[H[0]].split()[0] not in o["headline"]: bad(i, "headline lacks old project name")
        if not re.search(r"(January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d", o["headline"]): bad(i, "headline lacks month")
        ids_ok(o["current_problem"], "current_problem", "C")
        ids_ok(o["past_problem"], "past_problem", "H")
        ids_ok(o["why_relevant"], "why_relevant", "CH")
        for t in o["tried"]:
            if set(t) != {"action", "outcome", "ids"}: bad(i, "tried shape")
            if t["outcome"] not in OUTC: bad(i, "outcome enum")
            ids_ok(t, "tried", "H")
            if m["kind"] == "positive_no_outcome" and t["outcome"] != "unclear": bad(i, "no-outcome row has stated outcome")
        for k in ("differences", "suggestion"):
            if not o[k] or o[k] == "-": bad(i, k + " empty")
        if m["kind"] == "decision" and o["relation"] != "same_decision_or_proposal": bad(i, "decision relation")
        if m["kind"] in ("positive", "positive_no_outcome") and o["relation"] == "same_decision_or_proposal": bad(i, "relation vs kind")

kc = collections.Counter(m["kind"] for m in meta)
print("rows:", len(rows))
print("by kind:", dict(kc))
print("families:", len(fam_kinds))
print("relations:", dict(collections.Counter(json.loads(r["output"])["relation"] for r in rows)))
print("ERRORS:" if errs else "OK: all checks passed")
for e in errs: print(" ", e)
raise SystemExit(1 if errs else 0)
