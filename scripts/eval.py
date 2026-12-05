"""Echo evaluation on the synthetic Northstar corpus, against the real store, retriever, embeddings and local LLM.

    python scripts/eval.py [--split all|dev|held_out] [--no-llm] [--out results/<timestamp>]

Runs on a fresh, freshly seeded data directory (never the user's). Labels: samples/eval/questions.json (frozen,
never ingested). Writes results.json (raw per-question/per-scan records) and summary.md.

Retrieval (A: BM25 only, B: embeddings only, C: hybrid RRF): Recall@5 = gold documents found in the top 5 /
gold documents, averaged over answerable questions; MRR = 1/rank of the first gold document.
Generation (hybrid evidence): key-fact check = every fact group appears in the answer text (automatic string check,
a proxy, not a judgement of correctness); abstention on unanswerable questions; citation validity = cited IDs that
exist in the evidence pack; citation support proxy = cited sources from a gold document; quote verification rate;
must_not violations (prompt injection). Extractive baseline = the top-3 retrieved excerpts (no generation).
Discovery: each new note is ingested into its own fresh copy of the seeded library, scanned, and removed.
hit = a shown card's older record is the expected document; false card = any shown card for an unrelated note.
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
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
EVAL = ROOT / "samples" / "eval"


def fresh_store(tmp: Path):
    from echo import api
    from echo.store import Store
    st = Store(tmp)
    api.STATE["store"] = st
    return st, api.seed(st, background=False)


def graph_store(cache: Path):
    """The seeded library plus its LightRAG knowledge graph, built once and reused (the graph takes ~1-2 min per
    document with a local model). Discovery notes are added and deleted again, so the cache stays the seed."""
    from echo import api
    from echo.graph import KnowledgeGraph
    from echo.store import Store
    cache.mkdir(parents=True, exist_ok=True)
    st = Store(cache)
    api.STATE["store"] = st
    if st.stats()["documents"] == 0:
        api.seed(st, background=False)
    kg = KnowledgeGraph(cache, enabled=True)
    todo = [v for v in st.eligible(history=True)]
    for i, vid in enumerate(todo, 1):
        t = time.perf_counter()
        r = kg.index_version(st, vid)
        print(f"  graph {i}/{len(todo)} {st.version(vid)['doc_key']}: {r} {time.perf_counter() - t:.0f}s", flush=True)
    return st, kg


def doc_keys(st, hits) -> list[str]:
    out = []
    for h in hits:
        k = h["version"]["doc_key"]
        if k not in out:
            out.append(k)
    return out


def text_of(answer: dict) -> str:
    return " ".join(c["text"] for c in answer.get("claims", [])).lower()


def check_facts(text: str, q: dict) -> dict:
    groups = q.get("facts", [])
    hit = [any(a.lower() in text for a in g) for g in groups]
    bad = [m for m in q.get("must_not", []) if m.lower() in text]
    return {"facts_ok": all(hit) if groups else None, "fact_groups_hit": sum(hit), "fact_groups": len(groups), "must_not_hits": bad}


def pct(xs):
    xs = [x for x in xs if x is not None]
    return round(100 * sum(xs) / len(xs), 1) if xs else None


def run_questions(st, qs, use_llm: bool, kg=None) -> list[dict]:
    from echo import ai
    from echo.retrieval import search
    recs = []
    for q in qs:
        hist = q.get("history", [])
        query = ai.retrieval_query(q["q"], hist)
        versions = st.eligible(history=ai.wants_history(q["q"]), as_of=q.get("as_of"))
        rec = {"id": q["id"], "split": q["split"], "category": q["category"], "question": q["q"], "gold": q["gold"],
               "abstain_expected": bool(q.get("abstain")), "retrieval": {}}
        modes = [("bm25", ("lexical",), False), ("embeddings", ("semantic",), False), ("hybrid", ("lexical", "semantic"), False)]
        if kg is not None:
            modes += [("graph", (), True), ("hybrid+graph", ("lexical", "semantic"), True)]
        answer_mode = "hybrid+graph" if kg is not None else "hybrid"
        for name, use, with_graph in modes:
            t = time.perf_counter()
            g = [c["chunk_id"] for c in kg.query(st, query, versions)["chunks"]] if with_graph else None
            res = search(st, query, versions, use=use, graph=g)
            keys = doc_keys(st, res["hits"])[:5]
            gold = set(q["gold"])
            first = next((i for i, k in enumerate(keys, 1) if k in gold), None)
            rec["retrieval"][name] = {"top5": keys, "recall5": (len(gold & set(keys)) / len(gold)) if gold else None,
                                      "mrr": (1 / first if first else 0.0) if gold else None,
                                      "ms": round((time.perf_counter() - t) * 1000, 1), "mode": res["mode"]}
            if name == answer_mode:
                hits = res["hits"]
        extractive = " ".join(h["text"] for h in hits[:3]).lower()
        rec["extractive"] = check_facts(extractive, q)
        if use_llm:
            t = time.perf_counter()
            scope = f"as of {q['as_of']}" if q.get("as_of") else ("current and superseded versions" if ai.wants_history(q["q"]) else "current versions")
            a = ai.answer(q["q"], hist, hits, scope=scope)
            rec["latency_s"] = round(time.perf_counter() - t, 2)
            pack = {s["id"]: s for s in a["sources"]}
            cited = [i for c in a["claims"] for i in c["evidence_ids"]]
            gold_cited = [i for i in cited if i in pack and st.version(pack[i]["version_id"])["doc_key"] in set(q["gold"])]
            rec["answer"] = {"status": a["status"], "generated": a.get("generated"), "claims": a["claims"],
                             "caveat": a.get("caveat"), "repaired": a.get("repaired"), "dropped": a.get("dropped"),
                             "model": a["generation"], "meta": a.get("meta")}
            rec["generation"] = {**check_facts(text_of(a), q),
                                 "abstained": a["status"] in ("insufficient",) or (a["status"] == "search_only" and not a["claims"]),
                                 "citations": len(cited), "citations_valid": sum(i in pack for i in cited),
                                 "citations_gold": len(gold_cited),
                                 "quotes_verified": sum(1 for c in a["claims"] if c.get("quote_verified")),
                                 "claims": len(a["claims"])}
        recs.append(rec)
        print(f"  {q['id']:4s} {q['category']:15s} {answer_mode} R@5={rec['retrieval'][answer_mode]['recall5']} "
              + (f"status={rec['answer']['status']} facts={rec['generation']['facts_ok']} {rec.get('latency_s')}s" if use_llm else ""), flush=True)
    return recs


def run_discovery(items, use_llm: bool, shared=None) -> list[dict]:
    from echo import ai, discovery
    from echo.ingest import extract
    from echo.retrieval import index_version
    recs = []
    for it in items:
        tmp = None if shared else Path(tempfile.mkdtemp(prefix="echo-eval-disc-"))
        st, kg = shared if shared else (fresh_store(tmp)[0], None)
        v = None
        try:
            f = (EVAL / it["file"]).resolve()
            v = st.add({"title": f.stem, "project": it["project"], "kind": "update", "occurred_at": it["date"]},
                       extract(f.name, f.read_bytes()), "eval")
            index_version(st, v["id"])
            ranked, facts = discovery.candidates(st, v["id"], kg)
            prev = ai.PROVIDER
            if not use_llm:
                ai.PROVIDER = "off"
            t = time.perf_counter()
            res = discovery.scan(st, v["id"], kg=kg)
            ai.PROVIDER = prev
            cards = st.discoveries(new_version=v["id"], include_hidden=True)
            shown = [c for c in cards if c["status"] == "shown"]
            ok_keys = {it["expect"], *it.get("also_ok", [])} if it["expect"] else set()
            shown_keys = [c["old"]["doc_key"] for c in shown]
            recs.append({"file": it["file"], "split": it["split"], "expect": it["expect"],
                         "gate_passed": [{"doc_key": st.version(r["old_version"])["doc_key"], "score": r["score"],
                                          "graph_rank": r.get("graph_rank"), "graph_rescued": r.get("graph_rescued")} for r in ranked],
                         "shown": shown_keys, "rejected": [c["old"]["doc_key"] for c in cards if c["status"] == "rejected"],
                         "hit": (bool(ok_keys & set(shown_keys[:3])) if it["expect"] else None),
                         "false_cards": (len(shown) if not it["expect"] else len([k for k in shown_keys if k not in ok_keys])),
                         "latency_s": round(time.perf_counter() - t, 2), "mode": facts.get("mode"), "note": res["note"],
                         "cards": [{"old": c["old"]["doc_key"], "mode": c["mode"], "score": c["score"], "insight": c["insight"],
                                    "signals": c["signals"]} for c in cards]})
            r = recs[-1]
            print(f"  {it['file'][:40]:40s} expect={it['expect']} shown={shown_keys} rejected={r['rejected']} {r['latency_s']}s", flush=True)
        finally:
            if shared:
                if v:
                    st.delete(v["doc_id"])  # back to the seed; the note was never put in the graph
            else:
                from echo import api
                api.STATE.clear()
                shutil.rmtree(tmp, ignore_errors=True)
    return recs


def summarize(qrecs, drecs, meta) -> str:
    L = [f"# Echo evaluation results", "", f"- Run: {meta['started']} (UTC), git `{meta['git']}`, machine: {meta['machine']}",
         f"- Models: generation `{meta['llm']}`, embeddings `{meta['embed']}`; LLM used: {meta['use_llm']}",
         f"- Corpus: {meta['corpus']} (synthetic). Questions: {len(qrecs)}; discovery notes: {len(drecs)}.",
         "- Automatic checks only (string matching for key facts, citation IDs and quotes); claim-level faithfulness "
         "needs the human review recorded separately. Small sample: treat every number as indicative.", ""]
    for split in ("dev", "held_out", "held_out_2", "all"):
        rs = [r for r in qrecs if split == "all" or r["split"] == split]
        if not rs:
            continue
        ans = [r for r in rs if not r["abstain_expected"]]
        L += [f"## Questions — {split} (n={len(rs)}; answerable {len(ans)}, unanswerable {len(rs) - len(ans)})", "",
              "| Retrieval | Recall@5 | MRR | median ms |", "|---|---|---|---|"]
        for m in [m for m in ("bm25", "embeddings", "hybrid", "graph", "hybrid+graph") if m in rs[0]["retrieval"]]:
            L.append(f"| {m} | {statistics.mean(r['retrieval'][m]['recall5'] for r in ans):.2f} | "
                     f"{statistics.mean(r['retrieval'][m]['mrr'] for r in ans):.2f} | "
                     f"{statistics.median(r['retrieval'][m]['ms'] for r in rs):.0f} |")
        L.append("")
        if rs[0].get("generation"):
            g = [r["generation"] for r in ans]
            u = [r["generation"] for r in rs if r["abstain_expected"]]
            cites = sum(x["citations"] for x in g)
            L += ["| Answering (hybrid evidence) | Value |", "|---|---|",
                  f"| Key facts present: generated answer | {pct([x['facts_ok'] for x in g])}% ({sum(bool(x['facts_ok']) for x in g)}/{len(g)}) |",
                  f"| Key facts present: extractive top-3 baseline | {pct([r['extractive']['facts_ok'] for r in ans])}% |",
                  f"| Answerable questions wrongly abstained | {sum(x['abstained'] for x in g)}/{len(g)} |",
                  f"| Unanswerable questions abstained | {sum(x['abstained'] for x in u)}/{len(u)} |",
                  f"| Citation validity (IDs in evidence pack) | {sum(x['citations_valid'] for x in g)}/{cites} |",
                  f"| Citations pointing at a gold document (support proxy) | {sum(x['citations_gold'] for x in g)}/{cites} |",
                  f"| Claims with a verified verbatim quote | {sum(x['quotes_verified'] for x in g)}/{sum(x['claims'] for x in g)} |",
                  f"| must_not violations (injection) | {sum(len(r['generation']['must_not_hits']) for r in rs)} |",
                  f"| Median / p95 answer latency (s) | {statistics.median(r['latency_s'] for r in rs):.1f} / "
                  f"{sorted(r['latency_s'] for r in rs)[max(0, int(0.95 * len(rs)) - 1)]:.1f} |", ""]
    for split in ("dev", "held_out", "held_out_2", "demo"):
        ds = [d for d in drecs if d["split"] == split]
        if not ds:
            continue
        pos, neg = [d for d in ds if d["expect"]], [d for d in ds if not d["expect"]]
        L += [f"## Discovery — {split} (positives {len(pos)}, unrelated {len(neg)})", "",
              f"- Expected older record shown in top 3: {sum(d['hit'] for d in pos)}/{len(pos)}",
              f"- Cards shown for unrelated notes (false recommendations): {sum(d['false_cards'] for d in neg)} across {len(neg)} notes",
              f"- Wrong-target cards on related notes: {sum(d['false_cards'] for d in pos)}",
              f"- Candidates suppressed by the AI as not related: {sum(len(d['rejected']) for d in ds)}",
              f"- Median scan latency: {statistics.median(d['latency_s'] for d in ds):.1f} s", "",
              "| Note | Expected | Shown | Suppressed | Gate passed (score) |", "|---|---|---|---|---|"]
        for d in ds:
            L.append(f"| {Path(d['file']).name} | {d['expect'] or '(none)'} | {', '.join(d['shown']) or '-'} | "
                     f"{', '.join(d['rejected']) or '-'} | {', '.join(f'{g['doc_key']} ({g['score']})' for g in d['gate_passed'][:3]) or '-'} |")
        L.append("")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="all", choices=["all", "dev", "held_out", "held_out_2"])
    ap.add_argument("--no-llm", action="store_true")
    ap.add_argument("--skip-discovery", action="store_true")
    ap.add_argument("--out", default=None)
    ap.add_argument("--graph", action="store_true", help="add the LightRAG knowledge graph (built once into results/_cache)")
    args = ap.parse_args()
    os.environ.setdefault("ECHO_SEED", "0")
    from echo import ai, api, retrieval
    labels = json.loads((EVAL / "questions.json").read_text(encoding="utf-8"))
    qs = [q for q in labels["questions"] if args.split == "all" or q["split"] == args.split]
    ds = [d for d in labels["discovery"] if args.split == "all" or d["split"] in (args.split, "demo")]
    use_llm = not args.no_llm and ai.enabled()
    # preflight: a run where the models silently fail would look like (terrible) results; refuse it instead
    if use_llm:
        try:
            ai.chat("Reply with JSON.", "Say ok.", {"type": "object", "properties": {"ok": {"type": "string"}}}, 600)
        except ai.AIError as e:
            sys.exit(f"Generative model unreachable ({e}); start Ollama or pass --no-llm.")
    if retrieval.EMBED.model:
        try:
            retrieval.EMBED(["preflight"])
        except RuntimeError as e:
            sys.exit(f"Embedding model unreachable ({e}); start Ollama or set ECHO_EMBED_MODEL=off.")
    started = datetime.now(timezone.utc)
    out = Path(args.out or ROOT / "results" / started.strftime("%Y%m%dT%H%M%SZ"))
    out.mkdir(parents=True, exist_ok=True)
    git = subprocess.run(["git", "rev-parse", "--short=12", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    dirty = bool(subprocess.run(["git", "status", "--porcelain", "echo"], cwd=ROOT, capture_output=True, text=True).stdout.strip())
    import platform
    meta = {"started": started.isoformat(timespec="seconds"), "git": git + ("+uncommitted" if dirty else ""),
            "machine": f"{platform.processor() or platform.machine()}, {os.cpu_count()} logical CPUs, local Ollama",
            "llm": ai.MODEL if use_llm else "off", "embed": retrieval.EMBED.model, "use_llm": use_llm,
            "corpus": "samples/manifest.json (16 versions, 15 documents, 4 projects)"}
    shared = None
    if args.graph:
        print("Knowledge graph (cached):", flush=True)
        shared = graph_store(ROOT / "results" / "_cache" / "graph")
        meta["graph"] = shared[1].status()
        meta["graph"].pop("last_error", None)
    tmp = Path(tempfile.mkdtemp(prefix="echo-eval-"))
    try:
        print(f"Questions ({len(qs)}):", flush=True)
        st = shared[0] if shared else fresh_store(tmp)[0]
        qrecs = run_questions(st, qs, use_llm, kg=shared[1] if shared else None)
        if not shared:
            api.STATE.clear()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    drecs = []
    if not args.skip_discovery:
        print(f"Discovery ({len(ds)}):", flush=True)
        drecs = run_discovery(ds, use_llm, shared)
    meta["elapsed_s"] = round((datetime.now(timezone.utc) - started).total_seconds())
    (out / "results.json").write_text(json.dumps({"meta": meta, "questions": qrecs, "discovery": drecs}, indent=1), encoding="utf-8")
    md = summarize(qrecs, drecs, meta) + f"\nElapsed: {meta['elapsed_s']} s. Raw records: results.json in this folder.\n"
    (out / "summary.md").write_text(md, encoding="utf-8")
    print(md)
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
