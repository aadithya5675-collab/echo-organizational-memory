# Echo demo script (4–5 minutes; Adapt sequence ~3 minutes below)

Before judging: start Ollama and `python -m echo.api` locally on a **fresh data directory** (set `ECHO_DATA_DIR`
to a new folder, so the seeded library has no earlier demo uploads); warm the model by asking one question; open the
cloud URL once so the free instance is awake (first request after idle takes about a minute). Have
`samples/live/*.md` open for copying. Nothing below is pre-recorded or hardcoded: every answer and card is produced
live from the documents.

| Time | Beat | Do | What judges should see |
|---|---|---|---|
| 0:00 | The problem | Header and Library | 15 synthetic documents, 4 projects (Horizon, Atlas, Orion, Nova), meeting notes, decision records, lessons, an email, a PDF report with page numbers. "Teams forget what other teams already learned." |
| 0:30 | Ask across documents | Ask: *"What did the Horizon team try during the April incident, and what did they decide about retries afterwards?"* | Cited claims from the PDF retrospective **and** the May decision record; open a badge: page 2, exact excerpt highlighted. Model, latency and retrieval mode shown. |
| 1:00 | Follow-up | *"Why was that chosen?"* | Uses the conversation to resolve "that"; fresh sources retrieved again; rationale (queue saturation) cited. |
| 1:20 | Honest no | *"How many paying customers does Horizon have?"* | "Not in the library — Echo will not guess." |
| 1:30 | **Forgotten Knowledge Discovery** | Discover → New activity: paste `nova-incident-note-2026-12-04.md` (project Nova, update, 2026-12-04). Nobody asks anything. | Progress line, then a card: Horizon, April, 232 days earlier. Failed attempts first (more workers, unlimited retries), what worked (recycle connections + health-check guard), why relevant (matched sentence pair with its similarity, score vs threshold), what may differ, a check to run. Open H/C labels: original excerpts side by side. |
| 2:20 | Restraint | Paste `nova-design-review-2026-12-05.md` | "No sufficiently supported connection." Toggle *Show suppressed candidates* to show what Echo rejected and why. |
| 2:40 | Memory that changes | Library → *Atlas status reporting cadence* (2 versions) → *What changed* | v1 weekly (July) → v2 fortnightly (October), each side cited. Ask with *as of* 2026-08-01: "How often did Atlas send status reports?" → weekly, from v1. Timeline shows v1 superseded on 2026-10-02. |
| 3:20 | Evidence | `docs/RESULTS.md` | Retrieval and grounding numbers with sample sizes; discovery hits, misses and zero false cards on unrelated notes; the pre-registered baseline and the fresh held-out set; what is not measured. |
| 4:00 | Cloud and limits | Cloud URL (sign in as the viewer account) | Same UI, Adaption-generated answers and cards (status pill shows the provider and the last model call), lexical candidate matching, retrieval-only cards labelled, re-seeded library; explain ephemeral storage, cost (free tier), what production would change. Show `/health` with the deployed commit. |

## Questions judges may ask
- *Is the discovery hardcoded?* No: the new note is ordinary text, matched by sentence embeddings against every
  earlier record of other projects; paste your own paraphrase. The evaluation's held-out notes were written
  separately from the tuning notes, and one of them is a miss we report.
- *Can it hallucinate?* It can paraphrase wrongly while citing correctly. Every claim must cite evidence IDs from
  the retrieved pack, quotes are verified against the source text, invalid output is never shown, and the
  evaluation measures key facts and citation support separately.
- *Why local models?* Document text never leaves the machine; no per-query cost. The cloud copy uses Adaption hosted
  `qwen3.8-27b` when its key is set (embeddings off, lexical candidate matching) and sends the scoped text with
  `store: false`; without the key it is search-only and says so.
- *Did you train a model?* No. There is no trained checkpoint; Adaption's Adaptive Data adapted example rows, and the
  measured result is that they did not help.

## Fallback
If Ollama (or the hosted model) fails during the demo, Echo keeps working in search-only mode (labelled; the header shows "AI configured, last call failed"). There is no pre-recorded video;
if one is used it will be labelled as a recording.

## ECHO Adapt sequence (Adaption Labs special prize, ~3 minutes)
Cloud: https://echo-memory-a0md.onrender.com (the header pill must read "AI enabled"; the status panel lists Generation
`adaption · qwen3.8-27b` and Last model call "ok"; open it a few minutes early — every restart re-seeds and compiles memory).
Use the `demo` login to operate, give judges `viewer`. Storage is ephemeral.

| Beat | Do | Show |
|---|---|---|
| 1. Memory compiled at ingest | Library → *Horizon release 4.2 technical retrospective* → Compiled memory | Exact facts (40 s, 500 requests, 10 minutes) and decision narratives, each with its verbatim excerpt and page link; "AI-compiled index — the excerpt is the evidence". Numbers, units and dates only appear if they are in the excerpt. |
| 2. Proactive discovery | Discover → paste `samples/live/nova-incident-note-2026-12-04.md` (Nova, 2026-12-04) | Card generated by Adaption `qwen3.8-27b`: the Horizon retrospective 232 days earlier. Each claim shows its verbatim quote ("Quote from new record", "Quote from older record"); tried items carry their own quote; an outcome the source does not state reads "Outcome not stated"; hypotheses are labelled. Ask an unsupported question → "Not in the library". |
| 3. Learning Lab | Learning Lab | The real Adaption run (dataset and run ids, 2-credit quote, 144 rows returned, 44 accepted / 100 rejected and why, platform quality 10.0 → 6.6 and custom rubric 0 → 3.23 with the caveat that the custom baseline 0 looks invalid and the platform score is not end-to-end evidence), the two policies with status badges (both "rejected"), the effective policy and its source (`ECHO_POLICY` override or admin choice), the precision verifier state (off by default), the model-selection table. |
| 4. The honest result | Learning Lab → Measured results (held-out, re-run after the truncation fix; online runs, scorer `8507e73`) | Adaption-adapted examples about equal to the original ones (false cards 11→10 / 9→9); examples of either kind worse than none (4 / 2), so the safer baseline stays active and activating a policy needs explicit experiment mode. "We measured before we promoted." |
| 5. Human in the loop | On a card → Review → Incorrect + reason; Learning Lab → Approve → download JSONL | Corrections queue for the next adaptation only after approval; only verified rows are exported; nothing retrains or edits sources automatically; Activate/Roll back a policy (admin, experiment mode for non-promoted ones). |
| 6. Cost | `docs/ADAPT.md` | v1 used 3 Adaption credits in total (owner-reported): one 2-credit adaptation plus all inference. The v2 pilot quote was 1 credit (`adapt/verifier_pilot/manifest.json`). No total balance is stated. |
| 7. Honest result of v2 | `docs/ADAPT.md` → v2: precision verifier | On the new frozen held-out set the verifier cut false cards in semantic mode (3 → 1) but tied in the cloud's lexical mode (1 → 1); Adaption's examples tied the original ones. By the pre-registered rule it is not promoted: Learning Lab shows "Precision verifier: off". "The first experiment did not improve the cloud path; we kept the safer default and show why." |

One-line pitch: "ECHO Adapt is an evidence-grounded organizational memory that turns scattered project history into
reusable lessons, and uses Adaption to improve how it extracts and discovers knowledge from reviewed failures."
