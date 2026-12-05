# ECHO Adapt — how ECHO uses Adaption Labs

ECHO Adapt is an evidence-grounded organizational memory that uses Adaption to (1) run its reasoning on hosted
models, (2) compile each document into structured memory once, and (3) improve how its discovery judge behaves from
a curated dataset adapted on the Adaption platform — with the result measured, not assumed.

```
document version ──► Adaption model compiles memory once (exact facts + decision narratives, each with a verbatim
                     excerpt checked against its source chunk; unsupported items dropped)
                         │
new activity ──────► candidates: sentence similarity (local) / lexical passage overlap (cloud) + compiled-memory recall
                         │
                     Adaption model judges each candidate with the ACTIVE POLICY's worked examples
                         │
                     cited experience card ──► reviewer marks correct / incorrect ──► approved corrections
                                                                                        │
seed task rows (synthetic) ──► Adaption Adaptive Data (+ Expand) ──► vetted by ECHO's validator ──► policy file
                                                                                        │
                                            held-out comparison ──► activate or keep the baseline (admin, reversible)
```

## What runs on Adaption
| Piece | Where | Status |
|---|---|---|
| Hosted inference for answers, discovery cards, version comparison and memory compilation | `echo/ai.py` (`ECHO_LLM_PROVIDER=adaption`) — one structured-chat boundary, JSON schema, no tools, `store: false`, usage counted (failed and truncated calls too), bounded retries inside a total deadline (`ECHO_AI_DEADLINE_S`, default 90 s), non-stop finish reasons and schema mismatches rejected, sanitized errors, 60 s cooldown for identical non-transient failures, last-call health shown in `/status` and the header; auth/quota errors never retried | live (local and cloud) |
| Model choice | Dev split, same prompts and evidence: `qwen3.8-27b` (reasoning off) 8/8 key facts and 3/3 discoveries; `gemma-4-31b-it` 6/8, 2/3; `deepseek-v4-flash` 3/8, 0/3 (`adapt/results/01-model-selection.json`) | done |
| Memory compiler | `echo/memory.py`: atomic facts + narratives per immutable version, validated against the exact text sent to the model (numbers as whole tokens, units next to the number, dates verbatim, each narrative field supported by its excerpt, negated cause forces cause "", outcome only if stated; malformed output fails closed), entries marked generated, transactional, removed with the document | live |
| Adaptive Data run | dataset `a066b618-3773-43b9-a5ad-e92dccd49335`, run `dataset-d33f6ced-280a-49de-b8f3-a135f1ddb327-1796469323589`, quoted 2 credits (adapt 44 rows + Expand 100 similar rows); whole v1 project including all inference used 3 credits in total (owner-reported), blueprint = evidence-only rules (`scripts/adaption_jobs.py`, `adapt/manifest.json`) | succeeded |
| Platform dataset quality | score 10.0 → 6.6 (−34 %) as returned by Adaption's evaluation of the adapted dataset. This is a platform metric, not end-to-end evidence | recorded |
| Custom-rubric evaluation | rubric in `scripts/adaption_jobs.py` (same causal problem, valid labels, exact units, correct abstention): 98 rows scored, 0.0 → 3.23 as returned. The custom baseline of exactly 0 looks invalid (a judge or format artefact), so no relative gain is claimed | recorded |

## The data loop
- **Seed** (`adapt/seed/`): 44 synthetic rows (CC0) for one narrow task — cross-project relevance judgment with
  evidence — in 22 families: same problem in different words, older records with no stated outcome, repeated
  decisions, hard negatives with shared jargon but a different cause, and planted prompt injections. Written
  without access to the evaluation sets.
- **Adaptation**: Adaption returned 144 rows. ECHO's own card validator accepted **44/44** adapted versions of the
  original rows (31 changed by the adaptation, relation labels unchanged) and **rejected all 100 Expand rows**: they
  folded the evidence into the instruction and answered in other output schemas, so they cannot serve as ECHO
  examples. Nothing was forced through.
- **Policies** (`adapt/policies/`): `baseline_v0` = 6 worked examples from the original seed; `adapted_v1` = the same
  6 contexts with Adaption's adapted outputs (5 of 6 changed). Same selection rule, same count, so a comparison
  isolates the adaptation. Example labels are rewritten to `EX-…` and can never be cited as evidence.
- **Reviewer corrections**: a reviewer marks a card correct or incorrect (with the right relation and a reason);
  only corrections an admin approves are exported as task rows for the next adaptation. Nothing retrains or edits
  sources automatically; deleting a source removes its cards, reviews and exports.

## Measured results
- Dev check of compiled-memory recall (5 notes; earlier candidate scorer, before `bdaf3d5`): keyword-only (cloud) mode found 2/3 → **3/3** with 0 false cards;
  semantic mode unchanged at 3/3 (`adapt/results/02-dev-memory-recall.json`).
- Held-out comparison (`adapt/heldout`, 25 notes — 16 that should match, 9 that should not — frozen in `080c459`
  before any policy existed; same model, evidence, candidates and budget in every condition). **Run 1 was invalid**:
  some judge replies were cut off (schema-constrained decoding looped on whitespace) and those cards fell back to
  retrieval-only, which hit condition A hardest. The bug was fixed in `8507e73` and the same frozen set re-run once
  with nothing else changed (`adapt/results/04-heldout-rerun.json`; run 1 kept as `03-heldout.json`, marked superseded).
  These are online, model-enabled runs that used the earlier lexical candidate scorer (`8507e73`), not the newer
  model-off scorer (`bdaf3d5`):

| Condition | Semantic: found / false cards / precision | Keyword-only (cloud): found / false cards / precision | Prompt tokens (semantic) |
|---|---|---|---|
| A previous ECHO (no examples, no memory recall) | 14/16 / **4** / **0.78** | 16/16 / **2** / **0.89** | 30.9k |
| B seed examples `baseline_v0` | 14/16 / 10 / 0.58 | 16/16 / 5 / 0.76 | 119.9k |
| C memory recall + `baseline_v0` | 15/16 / 11 / 0.58 | 16/16 / 9 / 0.64 | 152.1k |
| D memory recall + **Adaption-adapted** `adapted_v1` | 15/16 / 10 / 0.60 | 16/16 / 9 / 0.64 | 169.3k |

**Reading it honestly.**
- *The adaptation shows no clear effect*: D vs C changes only the examples and moved false cards 11→10 (semantic)
  and 9→9 (keyword-only). Run 1's apparent 3-card improvement (12→9, 11→8) did not survive the bug fix.
- *Worked examples as such hurt*: either policy makes the judge accept more hard negatives (same jargon, different
  cause) than no examples at all, and multiplies prompt tokens 4–8×. Memory recall found one more record in semantic
  mode (and both supersession cases there) but also more false candidates.
- *Decision*: the promotion gate (no increase in false recommendations) is not met, so the default stays **A**: no
  active policy and memory recall off (`ECHO_DISCOVERY_MEMORY=0`, everywhere including the cloud). The memory compiler
  still runs and is shown on every document. `adapt/policies/decisions.json` marks `adapted_v1` and `baseline_v0`
  "rejected" with `adapt/results/04-heldout-rerun.json` as evidence. Activating a policy that is not promoted needs
  explicit experiment mode (admin); the Learning Lab shows each policy's status, the effective policy and the
  `ECHO_POLICY` environment override. Reviewer export only exports verified rows.
- *Known gap*: discovery reads compiled memory without checking its policy version. With memory recall off this has no
  effect on defaults.
- Keyword-only numbers used the candidate scorer from before `bdaf3d5` (the newer model-off lexical fallback is
  measured separately in `docs/RESULTS.md`; the two are not directly comparable). The model-selection dev run also had one truncated card.
- *Next cycle (not run)*: more hard negatives in the seed, a judge rubric that weights cause over vocabulary, and the
  reviewer-correction queue feeding a second adaptation — measured on a fresh held-out set.

## v2: precision verifier
**Result on the new frozen held-out set** (`adapt/heldout2`: 22 notes; 11 should match, 7 hard negatives that each
share jargon with a decoy record, 2 uncertain, 2 unrelated; same model, caps and candidates in every condition;
`adapt/results/05-verifier-v2-heldout2.json`, raw records in `results/v2-heldout2-*`):

| Held-out v2 condition | Lexical (cloud): hits / false cards | Semantic (local): hits / false cards | Prompt tokens lexical / semantic |
|---|---|---|---|
| A current (no verifier) | 9/11 / 1 | 8/11 / 3 | 21.8k / 19.9k |
| V0 verifier, no examples | 9/11 / 1 | 8/11 / 2 | 28.1k / 28.7k |
| VR verifier + raw seed examples | 9/11 / 1 | 8/11 / 1 | 54.2k / 50.4k |
| VA verifier + Adaption-adapted examples | 9/11 / 1 | 8/11 / 1 | 53.7k / 52.0k |

**Decision (by the pre-registered rule): not promoted. The verifier stays off by default.**
- V0 had to cut false cards in both modes. In the cloud's lexical mode every condition shows the same single false
  card, so the rule is not met. In semantic mode the verifier helps (3 → 2 with no examples, 3 → 1 with examples).
- Adaption-adapted examples (VA) tie the raw seed examples (VR) in both modes. They beat V0 only in semantic mode,
  so no Adaption win is claimed.
- No remaining false card is AI-explained; each is a retrieval-only "possible match" fallback shown after card
  generation failed validation.
- Scoring fix, disclosed: the first summary counted a shown hard-negative decoy as a hit (the labels name each hard
  negative's decoy). The scores were recomputed from the saved records with no new model calls
  (`scripts/eval_adapt.py --rescore`); the original output is kept as `results.raw-scoring.json`.
- The verifier remains available for experiments (`ECHO_VERIFIER=1`, optional `ECHO_VERIFIER_SET`).


Method:
- `echo/verifier.py` checks each candidate before a card is written. It is off by default (`ECHO_VERIFIER=1` enables
  it); `ECHO_VERIFIER_SET` picks an example set, empty means no examples. The Learning Lab shows its state.
- Pilot: 15 seed rows (`adapt/verifier_pilot/seed.jsonl`) went through one Adaption Adaptive Data run with no Expand
  rows. Quote 1 credit, approved 1 credit (`adapt/verifier_pilot/manifest.json`). 15 rows came back.
- Vetting (`adapt/verifier/vet.py`): 14 of 15 accepted. The one rejection: "verdict uncertain != label related". The
  other 14 are "ok" (`adapt/verifier_pilot/out/vet_report.json`).
- Matched example sets (`adapt/verifier/sets/`): `verifier_raw_v2` (the reviewed seed outputs) and
  `verifier_adapted_v2` (Adaption's vetted outputs), built by `adapt/verifier/build_sets.py` from the same 4 rows
  (2 related, 2 unrelated) with identical trimmed contexts, so they differ only in the outputs.
- New frozen held-out set: `adapt/heldout2` (fictional Larkmoor Cooperative, 15 history documents, 22 new notes),
  committed in `f557f00` before any v2 seed or Adaption job, never used for tuning.
- The decision rule was written before the held-out v2 run: `adapt/verifier/PREREGISTRATION.md`.

Development results on `adapt/heldout` (copied from `adapt/verifier/PREREGISTRATION.md`; hits are out of 16 related notes;
false cards as counted by the evaluation):

| Dev condition | Lexical hits / false cards | Semantic hits / false cards |
|---|---|---|
| A current (no verifier) | 15/16 / 2 | 14/16 / 2 |
| V0 verifier, no examples | 14/16 / 0 | 14/16 / 0 |
| VR verifier + raw seed examples | 14/16 / 0 | 13/16 / 0 |
| VA verifier + Adaption-adapted examples | 14/16 / 0 | 13/16 / 0 |

Network ConnectErrors invalidated lexical VR/VA and semantic V0/VR in the first pass; those were rerun
(`results/v2-dev-*-rerun`). On dev, examples did not help and roughly doubled prompt tokens, so the candidate is V0.
`adapt/heldout` had been used before, so these are development numbers, not a clean test.

## Not done (and why)
- **Training**: no model was trained or fine-tuned. No trained checkpoint exists.
- **AutoScientist**: entitled (15+ trainable bases, smallest Gemma 3 4B with LoRA), but there is no cost quote for
  training runs, our task data is ~44 vetted rows against documented examples of ~20,000, and serving a checkpoint
  needs a local PyTorch/PEFT stack that was not verified on this laptop. Not launched.
- **Native stack memory**: not used — ECHO's memory must stay scoped, auditable and deletable; provider-side memory
  was not needed for the product and was not evaluated.
