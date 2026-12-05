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
| Hosted inference for answers, discovery cards, version comparison and memory compilation | `echo/ai.py` (`ECHO_LLM_PROVIDER=adaption`) — one structured-chat boundary, JSON schema, no tools, usage counted, bounded retries, auth/quota errors never retried | live (local and cloud) |
| Model choice | Dev split, same prompts and evidence: `qwen3.8-27b` (reasoning off) 8/8 key facts and 3/3 discoveries; `gemma-4-31b-it` 6/8, 2/3; `deepseek-v4-flash` 3/8, 0/3 (`adapt/results/01-model-selection.json`) | done |
| Memory compiler | `echo/memory.py`: atomic facts + narratives per immutable version, excerpt-validated, transactional, removed with the document | live |
| Adaptive Data run | dataset `a066b618-3773-43b9-a5ad-e92dccd49335`, run `dataset-d33f6ced-280a-49de-b8f3-a135f1ddb327-1796469323589`, quoted 2 credits (adapt 44 rows + Expand 100 similar rows); whole project including all inference used 3 credits (1,250 → 1,247), blueprint = evidence-only rules (`scripts/adaption_jobs.py`, `adapt/manifest.json`) | succeeded |
| Platform dataset quality | score 10.0 → 6.6 (−34 %) as returned by Adaption's evaluation of the adapted dataset | recorded |
| Custom-rubric evaluation | rubric in `scripts/adaption_jobs.py` (same causal problem, valid labels, exact units, correct abstention): 98 rows scored, 0.0 → 3.23 as returned. A "before" of exactly 0 looks like a judge/format artefact, so it is not claimed as an improvement | recorded |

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
- Dev check of compiled-memory recall (5 notes): keyword-only (cloud) mode found 2/3 → **3/3** with 0 false cards;
  semantic mode unchanged at 3/3 (`adapt/results/02-dev-memory-recall.json`).
- Held-out comparison (`adapt/heldout`, 25 notes — 16 that should match, 9 that should not — frozen in `080c459`
  before any policy existed; same model, evidence, candidates and budget in every condition). **Run 1 was invalid**:
  some judge replies were cut off (schema-constrained decoding looped on whitespace) and those cards fell back to
  retrieval-only, which hit condition A hardest. The bug was fixed in `8507e73` and the same frozen set re-run once
  with nothing else changed (`adapt/results/04-heldout-rerun.json`; run 1 kept as `03-heldout.json`, marked superseded):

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
  active policy and memory recall off (`ECHO_DISCOVERY_MEMORY=0`). The memory compiler still runs and is shown on every
  document; both policies stay available in the Learning Lab (admin, reversible) for inspection.
- Keyword-only numbers used the candidate scorer from before `bdaf3d5` (the newer model-off lexical fallback is
  measured separately in `docs/RESULTS.md`). The model-selection dev run also had one truncated card.
- *Next cycle (not run)*: more hard negatives in the seed, a judge rubric that weights cause over vocabulary, and the
  reviewer-correction queue feeding a second adaptation — measured on a fresh held-out set.

## Not done (and why)
- **AutoScientist**: entitled (15+ trainable bases, smallest Gemma 3 4B with LoRA), but there is no cost quote for
  training runs, our task data is ~44 vetted rows against documented examples of ~20,000, and serving a checkpoint
  needs a local PyTorch/PEFT stack that was not verified on this laptop. Not launched.
- **Native stack memory**: not used — ECHO's memory must stay scoped, auditable and deletable; provider-side memory
  was not needed for the product and was not evaluated.
