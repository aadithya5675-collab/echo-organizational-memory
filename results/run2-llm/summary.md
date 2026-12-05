# Echo evaluation results

- Run: 2026-12-05T07:44:05+00:00 (UTC), git `cb52a78ae670`, machine: AMD64 Family 25 Model 116 Stepping 1, AuthenticAMD, 16 logical CPUs, local Ollama
- Models: generation `qwen3:8b`, embeddings `all-minilm`; LLM used: True
- Corpus: samples/manifest.json (16 versions, 15 documents, 4 projects) (synthetic). Questions: 33; discovery notes: 15.
- Automatic checks only (string matching for key facts, citation IDs and quotes); claim-level faithfulness needs the human review recorded separately. Small sample: treat every number as indicative.

## Questions — dev (n=10; answerable 8, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 0.94 | 1.00 | 22 |
| embeddings | 1.00 | 1.00 | 287 |
| hybrid | 1.00 | 1.00 | 277 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 87.5% (7/8) |
| Key facts present: extractive top-3 baseline | 87.5% |
| Answerable questions wrongly abstained | 1/8 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 32/32 |
| Citations pointing at a gold document (support proxy) | 21/32 |
| Claims with a verified verbatim quote | 14/15 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 4.1 / 9.7 |

## Questions — held_out (n=12; answerable 10, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 1.00 | 1.00 | 21 |
| embeddings | 1.00 | 0.95 | 269 |
| hybrid | 1.00 | 1.00 | 264 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 70.0% (7/10) |
| Key facts present: extractive top-3 baseline | 70.0% |
| Answerable questions wrongly abstained | 3/10 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 25/25 |
| Citations pointing at a gold document (support proxy) | 24/25 |
| Claims with a verified verbatim quote | 15/15 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 5.5 / 6.8 |

## Questions — held_out_2 (n=11; answerable 9, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 1.00 | 1.00 | 20 |
| embeddings | 1.00 | 1.00 | 260 |
| hybrid | 1.00 | 1.00 | 256 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 88.9% (8/9) |
| Key facts present: extractive top-3 baseline | 100.0% |
| Answerable questions wrongly abstained | 1/9 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 20/20 |
| Citations pointing at a gold document (support proxy) | 20/20 |
| Claims with a verified verbatim quote | 15/15 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 3.9 / 7.2 |

## Questions — all (n=33; answerable 27, unanswerable 6)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 0.98 | 1.00 | 20 |
| embeddings | 1.00 | 0.98 | 270 |
| hybrid | 1.00 | 1.00 | 267 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 81.5% (22/27) |
| Key facts present: extractive top-3 baseline | 85.2% |
| Answerable questions wrongly abstained | 5/27 |
| Unanswerable questions abstained | 6/6 |
| Citation validity (IDs in evidence pack) | 77/77 |
| Citations pointing at a gold document (support proxy) | 65/77 |
| Claims with a verified verbatim quote | 44/45 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 4.1 / 9.7 |

## Discovery — dev (positives 3, unrelated 2)

- Expected older record shown in top 3: 3/3
- Cards shown for unrelated notes (false recommendations): 0 across 2 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 0
- Median scan latency: 7.8 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| dev-pos-handshake.md | horizon-cert-incident | horizon-cert-incident | - | horizon-cert-incident (0.6374) |
| dev-pos-duplicates.md | orion-flag-lesson | orion-flag-lesson | - | orion-flag-lesson (0.5959) |
| dev-pos-midnight.md | atlas-timezone-lesson | atlas-timezone-lesson | - | atlas-timezone-lesson (0.5465) |
| dev-neg-offsite.md | (none) | - | - | - |
| dev-neg-hiring.md | (none) | - | - | - |

## Discovery — held_out (positives 3, unrelated 2)

- Expected older record shown in top 3: 2/3
- Cards shown for unrelated notes (false recommendations): 0 across 2 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 0
- Median scan latency: 0.0 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| held-pos-stall.md | horizon-retro-4-2 | horizon-retro-4-2 | - | horizon-retro-4-2 (0.7802), horizon-cert-incident (0.5489), horizon-retry-decision (0.5014) |
| held-pos-retry.md | horizon-retry-decision | horizon-retro-4-2 | - | horizon-retro-4-2 (0.5136), horizon-retry-decision (0.5112) |
| held-pos-ci-disk.md | orion-disk-lesson | - | - | - |
| held-neg-copy.md | (none) | - | - | - |
| held-neg-office.md | (none) | - | - | - |

## Discovery — held_out_2 (positives 2, unrelated 1)

- Expected older record shown in top 3: 1/2
- Cards shown for unrelated notes (false recommendations): 0 across 1 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 0
- Median scan latency: 0.0 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| held2-pos-orion-midnight.md | atlas-timezone-lesson | atlas-timezone-lesson | - | atlas-timezone-lesson (0.5424) |
| held2-pos-horizon-push.md | orion-flag-lesson | - | - | - |
| held2-neg-atlas-dinner.md | (none) | - | - | - |

## Discovery — demo (positives 1, unrelated 1)

- Expected older record shown in top 3: 1/1
- Cards shown for unrelated notes (false recommendations): 0 across 1 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 0
- Median scan latency: 5.5 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| nova-incident-note-2026-12-04.md | horizon-retro-4-2 | horizon-retro-4-2 | - | horizon-retro-4-2 (0.5926), horizon-release-planning (0.4769) |
| nova-design-review-2026-12-05.md | (none) | - | - | - |

Elapsed: 421 s. Raw records: results.json in this folder.
