# Echo — final release status (TRIVORA 2026, 5 December 2026)

| Item | Status | Evidence |
|---|---|---|
| Baseline audited | `1893e71` | Independent audit of the uploaded archive |
| Release fixes | P0 discovery-card secondary-source leak fixed; model-off cards labelled "possible match — not AI-verified"; email/label lines kept in chunk text; eval refuses to run with a model down | `git log 1893e71..HEAD` |
| Backend tests | 197 passed (fake models, no network), repeated runs clean; CI green on GitHub | `python -m pytest -q`, `.github/workflows/ci.yml` |
| Regression for the P0 bug | 8 tests in `tests/test_card_sources.py` (5 of the first 7 failed on the old code; all 8 pass now) (primary/secondary delete, secondary archive, secondary revision → stale, scan/delete race, foreign chunk id, dangling old rows, API listings incl. hidden cards and version detail) | same |
| Frontend | `npm run lint` 0 errors, `npm run build` passes; browser check as admin and viewer, light and dark, no console errors | — |
| Local real-model demo | Fresh data folder, `qwen3:8b` + `all-minilm`: cited cross-document answer (PDF page 2), follow-up "Why was that chosen?", unsupported question refused, as-of August → weekly, viewer write blocked (403), new Nova note → AI card from the Horizon release 4.2 retrospective (232 days earlier, two failed attempts and the fix) in 15 s, unrelated note → no card; library and card persist across restart | `docs/DEMO.md` |
| Evaluation | run6 at `ebb49bf`: blind held_out_3 6/6 key facts, 1/1 refusal; all 40 questions 30/33 key facts, 7/7 refusals, 90/90 valid citations, 56/57 verified quotes; discovery 7/9 and 0 cards on 6 unrelated notes | `docs/RESULTS.md` |
| Cloud | https://echo-memory-a0md.onrender.com (Render free web service, models off, ephemeral storage, re-seeded at start); `/health` reports the deployed commit | `docs/ARCHITECTURE.md` → Cloud deployment |
| Signed-in cloud smoke | **Not verified by the assistant** (it may not type the deployment passwords); the owner should sign in and run the checklist in `docs/ARCHITECTURE.md` before judging | — |
| Source archive | `ECHO_TRIVORA_2026_FINAL_SOURCE.zip` built by `scripts/export_source.py` from git-tracked files plus run3/run6 raw JSON; size and SHA-256 are printed by the script and reported with the release | — |

Known limitations: small synthetic evaluation, no user study; the model still refuses some answerable questions;
two related notes are missed by discovery; model-off (cloud) discovery is lexical and can choose the wrong record;
knowledge-graph and fact layers are local-only and their extraction is noisy.

## ECHO Adapt (Adaption Labs) — added 5 December 2026, evening
| Item | Status |
|---|---|
| Hosted inference | Adaption `qwen3.8-27b` (reasoning off), chosen on dev against gemma-4-31b-it and deepseek-v4-flash; all model calls through one boundary with usage accounting (`echo/ai.py`) |
| Memory compiler | facts + narratives per version, excerpt-validated, deletion-safe (`echo/memory.py`, `tests/test_memory.py`) |
| Adaptive Data run | dataset `a066b618-3773-43b9-a5ad-e92dccd49335`, run `dataset-d33f6ced-280a-49de-b8f3-a135f1ddb327-1796469323589`, quoted 2 credits; 44/44 adapted originals accepted, 100 Expand rows rejected; platform quality 10.0 → 6.6; custom rubric 0.0 → 3.23 (98 rows, "before" likely an artefact) |
| Held-out comparison (25 notes; run 1 invalid due to truncated replies, re-run once after the fix) | adapted vs seed examples: no clear effect (false cards 11→10, 9→9); examples of either kind worse than none → default stays no policy, memory recall off (`docs/ADAPT.md`) |
| Learning Lab | policies with provenance, activate/rollback (admin), run manifest, measured results, reviewer queue with approved-only export |
| Cloud | deploys with `ECHO_LLM_PROVIDER=adaption`; needs `ADAPTION_API_KEY` set in the Render dashboard, otherwise labelled search-only |
| Actual spend | 3 credits in total (account 1,250 → 1,247 as reported by the owner): the 2-credit adaptation job plus all hosted inference for model selection, dev and held-out runs |
| Not done | AutoScientist (no training quote, ~44 vetted rows vs ~20k-row examples, local serving unverified); native stack memory (not needed) |
