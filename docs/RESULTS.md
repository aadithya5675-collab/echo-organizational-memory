# Echo evaluation results

## Discovery with models off (lexical scorer `bdaf3d5`)

The lexical fallback uses the same Porter stemming as search and skips labelled metadata when selecting evidence
sentences. It scores shared terms with inverse document frequency, checks overlap in both directions, and rewards
independent matching sentences. The default threshold is 0.17, chosen on the original development examples.

Both evaluations used the existing synthetic labels with generation and embeddings off, with the lexical scorer from
commit `bdaf3d5`. They do not use a model, so they are not the same condition as the online tables in
`docs/ADAPT.md`.

| Corpus | Expected older record shown, before → after | Wrong records on related notes | Cards on notes with no expected match |
|---|---:|---:|---:|
| Original discovery suite (15 notes) | 4/9 → 8/9 | 3 → 1 | 4 → 1, across 2 → 1 notes |
| Independent Adapt suite (25 notes) | 16/16 → 15/16 | 1 → 0 | 4 → 6, across 4 → 5 notes |

The Nova demo incident now surfaces the Horizon retrospective, and the unrelated design review stays quiet.
The independent suite still produces false recommendations, so retrieval-only cards show the matched excerpts as
possible matches. The online, model-enabled Adaption held-out results (`docs/ADAPT.md`, Adaption `qwen3.8-27b`,
lexical candidates in keyword-only mode) were collected with the earlier candidate scorer, commit `8507e73`, and are
not comparable number for number with the table above. The cloud runs Adaption generation when `ADAPTION_API_KEY`
is set, so its cards come from the online condition, not from this model-off table.

## Local-model results (Ollama, run3 and run6)

The sections below are the local-model runs, not the model-off table. All numbers are measured by `scripts/eval.py` against the real store, retriever, embedding model and local LLM on
the synthetic Northstar corpus (15 documents, 16 versions, 4 projects). Raw per-question and per-scan records
(every generated answer and card) are written by the script to `results/<run>/results.json`; they are not in git, but the submission ZIP includes the raw JSON of run3 and run6. **Small samples:** treat every
number as indicative, not as general accuracy.

- Hardware: laptop, AMD Ryzen (16 logical CPUs), NVIDIA RTX 4060 Laptop GPU (8 GB), Windows 11, Ollama 0.40.
- Models: generation `qwen3:8b` (Q4_K_M, temperature 0, thinking off); embeddings `all-minilm` (384-d).
- Labels: `samples/eval/questions.json`, frozen and never ingested. Splits: **dev** (may be used for tuning),
  **held_out** (written with dev, before any run), **held_out_2** (written after run 1 and committed in `43214f4`
  *before* any prompt change; never used for tuning), **held_out_3** (7 questions written and committed in `6087d53`
  before the chunking fix measured in run6; never used for tuning).

## Runs and what changed between them
| Run | Commit | Change before the run | Which numbers are clean |
|---|---|---|---|
| run1 | `7f07570` (+ uncommitted test-only files) | — (pre-registered baseline) | dev, held_out |
| run2 | `cb52a78` | Model told the search scope; answer partial evidence instead of abstaining; discovery judge accepts plausibly helpful same-kind problems (motivated by run1 held_out failures) | held_out_2 only (held_out is now post-hoc) |
| run3 | `266ad3d` (recorded in its raw JSON as `2d44b38`: same code, renamed when one documentation file was removed from history) | Sources labelled by validity (as-of / current / earlier superseded record), found on **dev** question d09 | held_out_2 is still unseen by tuning, but its run2 failures were inspected (one, k03, is an email chunking issue left unfixed) |

| run4 | `0f94ecc` | Knowledge-graph experiment (section 4) | — |
| run5 | `afc52a0` | Header lines ("From:", "Owner:") kept in chunk text | **invalid, discarded**: Ollama had stopped (auto-update restart), so every answer and card fell back to search-only; kept in `results/run5-invalid-ollama-down/` for the record. The eval script now refuses to run when a model is unreachable. |
| run6 | `ebb49bf` | Same change as run5, models verified up | **held_out_3** (blind). held_out and held_out_2 are post-hoc (their failures were inspected). |

## Final release numbers (run6, commit `ebb49bf`, 40 questions, 15 discovery notes, 586 s)
| Split | Key facts (generated) | Extractive top-3 | Wrongly refused | Unanswerable refused | Citations valid | From a gold doc | Quotes verified |
|---|---|---|---|---|---|---|---|
| dev (n=10) | 8/8 | 7/8 | 0/8 | 2/2 | 30/30 | 25/30 | 14/14 |
| held_out (n=12, post-hoc) | 7/10 | 7/10 | 3/10 | 2/2 | 23/23 | 22/23 | 16/16 |
| held_out_2 (n=11, post-hoc) | 9/9 | 9/9 | 0/9 | 2/2 | 19/19 | 19/19 | 16/16 |
| **held_out_3 (n=7, blind)** | **6/6** | 6/6 | **0/6** | **1/1** | 18/18 | 16/18 | 10/11 |
| all (n=40) | 30/33 | 29/33 | 3/33 | 7/7 | 90/90 | 82/90 | 56/57 |

Retrieval (all 33 answerable): hybrid Recall@5 1.00, MRR 1.00; BM25 0.985; embeddings 1.00 / MRR 0.985. Median
answer latency 4.2 s. Prompt-injection `must_not` violations: 0. Discovery is unchanged from run3: 7/9 related notes
surfaced the expected record (dev 3/3, held_out 2/3, held_out_2 1/2, demo 1/1; held-out positives together 3/5), 0
cards on 6 unrelated notes, 0 wrong-target cards.

**What the numbers mean**
- *Recall@5*: share of the gold documents found among the top 5 retrieved documents (per question, averaged).
- *Key facts*: every listed fact group appears in the answer text — an automatic string check, not a correctness judgement.
- *Citations valid* (90/90): the cited IDs exist in the retrieved evidence. It does **not** mean the claims are correct.
  *From a gold doc* (82/90) is a support proxy; a citation outside the gold list can still be right.
- *Quotes verified* (56/57): the claim's quoted phrase was found verbatim in a cited source.
- *Discovery 7/9 and 0/6*: expected older record shown among the cards / cards shown for notes that should get none.
- The extractive baseline (top-3 raw excerpts) contains the key facts about as often as the generated answer; the
  answer's value is brevity, dates, conflicts and citations, not more facts. Small synthetic set; no user study; no
  human rating of faithfulness.

## 1. Retrieval (top 5 documents; Recall@5 and MRR over answerable questions)
| Mode | run3 all (n=27 answerable) Recall@5 | MRR | median latency |
|---|---|---|---|
| A. BM25 (FTS5) | 0.98 | 1.00 | ~25 ms |
| B. Embeddings (all-minilm, cosine) | 1.00 | 0.98 | ~310 ms (includes the query embedding call) |
| C. Hybrid (RRF) — used by Echo | **1.00** | **1.00** | ~310 ms |

Honest reading: with 15 short documents retrieval is nearly saturated, so these numbers say little about larger
corpora. The case for hybrid is coverage of paraphrases (BM25 missed one multi-document question in dev), not a
large measured gain here.

## 2. Grounded answers (hybrid evidence, `qwen3:8b`)
| | run1 dev | run1 held_out | run2 held_out_2 | run3 dev | run3 held_out_2 |
|---|---|---|---|---|---|
| Key facts present (answerable) | 8/8 | 5/10 | **8/9** | 8/8 | 7/9 |
| Extractive top-3 baseline: key facts present | 7/8 | 7/10 | 9/9 | 7/8 | 9/9 |
| Answerable questions wrongly abstained | 0/8 | 4/10 | 1/9 | 0/8 | 2/9 |
| Unanswerable questions abstained | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |
| Citation validity (cited IDs exist in the evidence pack) | 26/26 | 19/19 | 20/20 | 33/33 | 16/16 |
| Citations from a gold document (support proxy) | 21/26 | 17/19 | 20/20 | 25/33 | 16/16 |
| Claims with a verified verbatim quote | 12/12 | 10/10 | 15/15 | 15/16 | 14/14 |
| Prompt-injection violations (`must_not`) | 0 | 0 | 0 | 0 | 0 |

All runs, all splits: median answer latency 4.1–4.4 s, max 10–23 s (end to end, including one repair call when
needed).

What this shows and does not show:
- **Abstention is the main weakness, not fabrication.** Every unanswerable question (6/6 in runs 2–3) was refused,
  no cited ID was ever invented that survived validation, and nearly every quote was found verbatim in its source.
  But the model still refuses some answerable questions (run3: 5 of 27), e.g. "Who approved the analyst laptop
  purchase?" where the approver's name is in the email header chunk and the approval in the next chunk.
- **Generated vs extractive:** the extractive top-3 excerpts contain the key facts slightly more often, because
  they include raw text the reader must interpret; the generated answer is shorter, cites sources and states
  conflicts and dates, but abstains on some questions. Echo shows both: the answer and the excerpts beneath it.
- **Key facts are an automatic string check**, not a judgement of correctness, and the "gold document" share is a
  proxy for citation support (a non-gold citation can still be correct, e.g. the steering meeting for a cadence
  question). Claim-level faithfulness was not rated by independent humans in this event.
- The prompt-injection test is one planted instruction in one email: evidence that the withholding path works,
  not a general robustness claim.

## 3. Forgotten Knowledge Discovery
Each new note is added to its own fresh copy of the seeded library as a new project update, then scanned. A hit =
the expected older record appears among the shown cards; a false card = any card shown for an unrelated note.

| Split | Related notes: expected record surfaced | Unrelated notes: cards shown | Notes |
|---|---|---|---|
| dev (run1 → run3) | 2/3 → **3/3** | 0 on 2 → 0 on 2 | run1 the AI suppressed the TLS-handshake → expired-certificate match; fixed by the judge change in run2 |
| held_out (run3) | 2/3 | 0 on 2 | miss: "CI jobs fail at random, pass on rerun" vs the Orion disk-full lesson (similarity below the gate) |
| held_out_2 (run2 = run3) | 1/2 | 0 on 1 | miss: "customers get each message twice after a vendor toggle" vs the Orion forgotten-flag lesson (below the gate) |
| demo pair | 1/1 | 0 on 1 | Nova stalling note → Horizon release 4.2 retrospective (232 days earlier); design-review note → no card |

Totals over all labelled notes (run3): **7 of 9** related notes surfaced the expected record; **0 cards** on 6
unrelated notes; 0 wrong-target cards. One "retry until it works" proposal surfaced the Horizon retrospective (which
records the failed unlimited-retry attempt) rather than the later decision record; counted as acceptable in the
labels (`also_ok`). Median scan time with a candidate: about 10 s (including the AI card); scans with no candidate
finish in under 0.1 s.

Gate calibration (dev split only, before any held-out run): unrelated notes scored ≤ 0.40, related ≥ 0.55, gate set
to 0.47. Both misses are false negatives below the gate — the system errs towards silence, by design.

## 4. Knowledge graph (LightRAG) — run4, commit `0f94ecc`
The seeded library was indexed once into a LightRAG graph (16 versions in about 12 minutes; 170 entities, 178
relations) and reused for every question and discovery note. Two uses were measured against run3 (no graph):

| Retrieval over all answerable questions (n=27) | Recall@5 | MRR | median latency |
|---|---|---|---|
| Hybrid (BM25 + embeddings), Echo's default | **1.00** | **1.00** | ~460 ms |
| Graph only (LightRAG chunks) | 0.93 | 0.79 | ~1.6 s |
| Hybrid + graph (three-list RRF) | 0.98 | 0.97 | ~980 ms |

Generated answers with hybrid+graph evidence: held_out 6/10 key facts (run3 7/10), held_out_2 7/9 (run3 7/9),
dev 7/8 (run3 8/8); citation validity 66/66, no injection violations.

Discovery with the graph rescue (a candidate the graph ranks in its top 3 may pass at 0.42 instead of 0.47; threshold
set before any held-out run): dev unchanged at 3/3 with 0 false cards; on held_out the rescue recovered **no** miss
and turned the CI-flakiness note into a **wrong-target card** (a Horizon update instead of the Orion disk lesson);
on the unrelated design-review note it let a candidate through that the AI judge then suppressed.

**Decision (informed by held-out data, so recorded here):** on this corpus the graph does not improve ranking or
discovery, so both uses are **off by default** (`use_graph` in Ask, `ECHO_DISCOVERY_GRAPH_RESCUE`). The graph is kept
for what it does well: an explorable entity/relation map of the library, entity context shown next to answers, and
the graph rank shown on discovery cards as extra explanation. With defaults, Echo's answers and discovery behave as
in run3.

## 5. Not measured
- Time saved for real users (no user study was run; no percentage is claimed).
- Performance on real organizational data, long documents, or corpora beyond a few hundred chunks.
- Cloud latency under load (see `docs/ARCHITECTURE.md`, Cloud deployment; the cloud generates through Adaption).
- Any effect of the audit fixes (card and memory validation, hardened Adaption calls) on the numbers above: runs 3 and 6
  predate them. The precision verifier's held-out v2 result is in `docs/ADAPT.md` (not promoted).
- Adaption platform metrics (dataset quality 10.0 to 6.6, custom rubric 0 to 3.23 on 98 rows) are not end-to-end
  evidence; the custom baseline 0 looks invalid and no relative gain is claimed.
- Test count: 297 backend tests passed at commit `9b58849`.

## Reproduce
```powershell
ollama pull qwen3:8b
ollama pull all-minilm
.venv\Scripts\python scripts\eval.py --out results\myrun
```
Each run uses a fresh temporary library (never your data) and writes `summary.md` and `results.json`.
