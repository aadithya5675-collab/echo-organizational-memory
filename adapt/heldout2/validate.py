"""Stdlib validator for the frozen held-out set. Run: python validate.py"""
import json, os, re, sys, datetime
from collections import Counter
R = os.path.dirname(os.path.abspath(__file__))
err = []
def d(s): return datetime.date.fromisoformat(s)
def words(p):
    t = open(os.path.join(R, p), encoding="utf-8").read().split("\n\n", 1)[1]
    return len(t.split())
m = json.load(open(os.path.join(R, "manifest.json"), encoding="utf-8"))
docs = m["documents"]; info = {}; keys = set()
for x in docs:
    if not os.path.isfile(os.path.join(R, x["file"])): err.append("missing " + x["file"])
    else:
        n = words(x["file"])
        if not 120 <= n <= 300: err.append("doc words %d: %s" % (n, x["file"]))
    try: dt = d(x["occurred_at"])
    except Exception: err.append("bad date " + x["file"]); continue
    k = x.get("doc_key") or x.get("version_of")
    if x.get("version_of") and x["version_of"] not in keys: err.append("version_of unknown " + x["file"])
    keys.add(k)
    info.setdefault(k, []).append((x["project"], dt))
print("documents:", len(docs), "keys:", len(keys))
if not 14 <= len(docs) <= 16: err.append("doc count")
L = json.load(open(os.path.join(R, "labels.json"), encoding="utf-8"))["discovery"]
if len(L) < 20 or len(L) > 24: err.append("note count")
for x in L:
    f = x["file"]
    if not os.path.isfile(os.path.join(R, f)): err.append("missing " + f); continue
    n = words(f)
    if not 60 <= n <= 140: err.append("note words %d: %s" % (n, f))
    try: nd = d(x["date"])
    except Exception: err.append("bad date " + f); continue
    e = x["expect"]
    if e is None:
        if x["kind"] not in ("hard_negative", "unrelated", "uncertain"): err.append("null expect for " + f)
        continue
    if e not in info: err.append("unknown expect %s in %s" % (e, f)); continue
    # latest version must be the one live; project/date checked on all versions
    for pj, dt in info[e]:
        if pj == x["project"]: err.append("same project " + f)
        if dt >= nd: err.append("expected doc not earlier than note " + f)
c = Counter(x["kind"] for x in L)
print("notes:", len(L), dict(c))
need = {"positive": 7, "positive_no_outcome": 3, "hard_negative": 7, "uncertain": 2, "unrelated": 2, "supersession": 1}
for k, v in need.items():
    if c[k] != v: err.append("kind %s != %d" % (k, v))
print("FAIL" if err else "OK")
for e in err: print(" -", e)
sys.exit(1 if err else 0)
