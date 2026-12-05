# Echo — final release status (TRIVORA 2026, 5 December 2026)

| Item | Status | Evidence |
|---|---|---|
| Baseline audited | `1893e71` | Independent audit of the uploaded archive |
| Release fixes | P0 discovery-card secondary-source leak fixed; model-off cards labelled "possible match — not AI-verified"; email/label lines kept in chunk text; eval refuses to run with a model down | `git log 1893e71..HEAD` |
| Backend tests | 297 passed at commit `9b58849` (fake models, no network; one third-party deprecation warning); CI workflow in `.github/workflows/ci.yml` | `python -m pytest -q`, `.github/workflows/ci.yml` |
| Regression for the P0 bug | 8 tests in `tests/test_card_sources.py` (5 of the first 7 failed on the old code; all 8 pass now) (primary/secondary delete, secondary archive, secondary revision → stale, scan/delete race, foreign chunk id, dangling old rows, API listings incl. hidden cards and version detail) | same |
| Frontend | `npm run lint` 0 errors, `npm run build` passes; browser check as admin and viewer, light and dark, no console errors | — |
| Local real-model demo | Fresh data folder, `qwen3:8b` + `all-minilm`: cited cross-document answer (PDF page 2), follow-up "Why was that chosen?", unsupported question refused, as-of August → weekly, viewer write blocked (403), new Nova note → AI card from the Horizon release 4.2 retrospective (232 days earlier, two failed attempts and the fix) in 15 s, unrelated note → no card; library and card persist across restart | `docs/DEMO.md` |
| Evaluation | run6 at `ebb49bf`: blind held_out_3 6/6 key facts, 1/1 refusal; all 40 questions 30/33 key facts, 7/7 refusals, 90/90 valid citations, 56/57 verified quotes; discovery 7/9 and 0 cards on 6 unrelated notes | `docs/RESULTS.md` |
| Cloud | https://echo-memory-a0md.onrender.com (Render free web service; Adaption `qwen3.8-27b` generates when `ADAPTION_API_KEY` is set, embeddings off so candidate matching is lexical; ephemeral storage, re-seeded at start; local LightRAG/Graphiti layers not in the cloud image); `/health` reports the deployed commit | `docs/ARCHITECTURE.md` → Cloud deployment |
| Signed-in cloud smoke | **Not verified by the assistant** (it may not type the deployment passwords); the owner should sign in and run the checklist in `docs/ARCHITECTURE.md` before judging | — |
| Source archive | `ECHO_TRIVORA_2026_FINAL_SOURCE.zip` built by `scripts/export_source.py` from git-tracked files plus run3/run6 raw JSON; size and SHA-256 are printed by the script and reported with the release | — |

Known limitations: small synthetic evaluation, no user study; the model still refuses some answerable questions;
two related notes are missed by discovery; lexical (cloud) candidate matching can choose the wrong record;
knowledge-graph and fact layers are local-only and their extraction is noisy. The rows above describe the release
before the audit fixes below; the evaluation row is the local-model run6 and is not re-measured after them.

## After the independent audit
| Item | Status | Evidence |
|---|---|---|
| Memory compiler validation | Numbers must be whole tokens inside the support excerpt (8 is not 80); units next to the number; dates verbatim; each narrative field (problem, cause, attempt, decision, rationale) kept only if its excerpt supports it; a negated cause ("cause was not identified") forces cause ""; outcome kept only if the excerpt states it; validation runs against the exact text sent to the model; malformed output fails closed (status partial or failed); retrieval terms must use words from the source; entries marked generated | `echo/memory.py`, `tests/test_memory.py` |
| Discovery card validation | Each claim needs a verbatim quote from a cited excerpt on the right side (C new, H older); claim text must be supported by its quote plus the cited excerpts (lexical overlap, not entailment); tried items without a supporting quote are dropped; an outcome the quote does not state is shown as "outcome not stated"; memory-recalled candidates show only with a validated AI card. A real-model check found quote-only overlap rejected every summary, so support is measured against quote plus cited excerpts | `echo/discovery.py`, commits `3086b37`, `b07410e` |
| Adaption calls | `store: false`; non-stop finish reasons and schema mismatches rejected; total deadline `ECHO_AI_DEADLINE_S` (default 90 s) across retry and json_object fallback; failed or truncated calls counted in usage; sanitized errors; `health()` (last call ok or failed, no secrets) in `/status` and the header; 60 s cooldown for identical non-transient failures | `echo/ai.py` |
| Policies | `adapted_v1` and `baseline_v0` marked "rejected"; activating a non-promoted policy needs explicit experiment mode (admin); Learning Lab shows status, effective policy and the `ECHO_POLICY` override; review export only exports verified rows | `adapt/policies/decisions.json`, `adapt/results/04-heldout-rerun.json`, `echo/api.py` |
| Source export | Default results `run3-llm run6-final adapt-heldout-run2`; secret scanner (`pt_live_`/`pt_test_`, `sk-`, AWS, private keys, secret assignments); forbidden paths blocked (`.venv`, `node_modules`, `.git`, `data`, sqlite, `results/_cache`, `*.key`, `.env`). Git history was checked: no Adaption key was ever committed | `scripts/export_source.py` |
| Precision verifier | `echo/verifier.py`, off by default (`ECHO_VERIFIER=1` turns it on). v2 experiment files in `adapt/verifier/`, `adapt/verifier_pilot/`, `adapt/heldout2/`; the decision rule is in `adapt/verifier/PREREGISTRATION.md`. Held-out v2: semantic false cards 3 → 1, lexical (cloud) 1 → 1, Adaption examples tied raw ones, so it is not promoted and stays off (`adapt/results/05-verifier-v2-heldout2.json`) | `docs/ADAPT.md` |
| Known gap | Discovery reads compiled memory without checking its policy version. Memory recall is off by default (`ECHO_DISCOVERY_MEMORY=0`), so defaults are unaffected | `echo/discovery.py` |
| Model training | None. No trained checkpoint exists; Echo uses hosted and local inference plus adapted example data | `docs/ADAPT.md` |

## ECHO Adapt (Adaption Labs) — added 5 December 2026, evening
| Item | Status |
|---|---|
| Hosted inference | Adaption `qwen3.8-27b` (reasoning off), chosen on dev against gemma-4-31b-it and deepseek-v4-flash; all model calls through one boundary with usage accounting (`echo/ai.py`) |
| Memory compiler | facts + narratives per version, excerpt-validated, deletion-safe (`echo/memory.py`, `tests/test_memory.py`) |
| Adaptive Data run | dataset `a066b618-3773-43b9-a5ad-e92dccd49335`, run `dataset-d33f6ced-280a-49de-b8f3-a135f1ddb327-1796469323589`, quoted 2 credits; 44/44 adapted originals accepted, 100 Expand rows rejected; platform dataset quality 10.0 → 6.6 (−34 %); custom rubric 0 → 3.23 on 98 rows: the custom baseline 0 looks invalid, so no relative gain is claimed. Platform quality is not end-to-end evidence |
| Held-out comparison (25 notes; online model-enabled runs with the earlier lexical candidate scorer `8507e73`; run 1 invalid due to truncated replies, re-run once after the fix) | adapted vs seed examples: no clear effect (false cards 11→10, 9→9); examples of either kind worse than none → default stays no policy, memory recall off (`docs/ADAPT.md`) |
| Learning Lab | policies with provenance, activate/rollback (admin), run manifest, measured results, reviewer queue with approved-only export |
| Cloud | deploys with `ECHO_LLM_PROVIDER=adaption`, embeddings off; needs `ADAPTION_API_KEY` set in the Render dashboard, otherwise labelled search-only |
| Actual spend | v1: 3 credits in total (owner-reported): the 2-credit adaptation job plus all hosted inference for model selection, dev and held-out runs. v2 pilot: quote 1 credit, approved 1 credit (`adapt/verifier_pilot/manifest.json`). No total balance is stated |
| Not done | AutoScientist (no training quote, ~44 vetted rows vs ~20k-row examples, local serving unverified); native stack memory (not needed) |
