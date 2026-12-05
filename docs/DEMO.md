# Echo demo script (4–5 minutes)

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
| 4:00 | Cloud and limits | Cloud URL (sign in as the viewer account) | Same UI, search-only and retrieval-only cards labelled, re-seeded library; explain ephemeral storage, cost (free tier), what production would change. Show `/health` with the deployed commit. |

## Questions judges may ask
- *Is the discovery hardcoded?* No: the new note is ordinary text, matched by sentence embeddings against every
  earlier record of other projects; paste your own paraphrase. The evaluation's held-out notes were written
  separately from the tuning notes, and one of them is a miss we report.
- *Can it hallucinate?* It can paraphrase wrongly while citing correctly. Every claim must cite evidence IDs from
  the retrieved pack, quotes are verified against the source text, invalid output is never shown, and the
  evaluation measures key facts and citation support separately.
- *Why local models?* Document text never leaves the machine; no per-query cost. The cloud copy runs without them
  and says so.

## Fallback
If Ollama fails during the demo, Echo keeps working in search-only mode (labelled). There is no pre-recorded video;
if one is used it will be labelled as a recording.
