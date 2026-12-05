# Echo evaluation results

- Run: 2026-12-05T07:54:46+00:00 (UTC), git `2d44b38e9831`, machine: AMD64 Family 25 Model 116 Stepping 1, AuthenticAMD, 16 logical CPUs, local Ollama
- Models: generation `qwen3:8b`, embeddings `all-minilm`; LLM used: True
- Corpus: samples/manifest.json (16 versions, 15 documents, 4 projects) (synthetic). Questions: 33; discovery notes: 15.
- Automatic checks only (string matching for key facts, citation IDs and quotes); claim-level faithfulness needs the human review recorded separately. Small sample: treat every number as indicative.

## Questions — dev (n=10; answerable 8, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 0.94 | 1.00 | 28 |
| embeddings | 1.00 | 1.00 | 332 |
| hybrid | 1.00 | 1.00 | 326 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 100.0% (8/8) |
| Key facts present: extractive top-3 baseline | 87.5% |
| Answerable questions wrongly abstained | 0/8 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 33/33 |
| Citations pointing at a gold document (support proxy) | 25/33 |
| Claims with a verified verbatim quote | 15/16 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 4.1 / 9.8 |

## Questions — held_out (n=12; answerable 10, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 1.00 | 1.00 | 24 |
| embeddings | 1.00 | 0.95 | 290 |
| hybrid | 1.00 | 1.00 | 306 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 70.0% (7/10) |
| Key facts present: extractive top-3 baseline | 70.0% |
| Answerable questions wrongly abstained | 3/10 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 26/26 |
| Citations pointing at a gold document (support proxy) | 25/26 |
| Claims with a verified verbatim quote | 15/15 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 5.0 / 7.6 |

## Questions — held_out_2 (n=11; answerable 9, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 1.00 | 1.00 | 22 |
| embeddings | 1.00 | 1.00 | 305 |
| hybrid | 1.00 | 1.00 | 302 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 77.8% (7/9) |
| Key facts present: extractive top-3 baseline | 100.0% |
| Answerable questions wrongly abstained | 2/9 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 16/16 |
| Citations pointing at a gold document (support proxy) | 16/16 |
| Claims with a verified verbatim quote | 14/14 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 4.1 / 6.4 |

## Questions — all (n=33; answerable 27, unanswerable 6)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 0.98 | 1.00 | 25 |
| embeddings | 1.00 | 0.98 | 312 |
| hybrid | 1.00 | 1.00 | 308 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 81.5% (22/27) |
| Key facts present: extractive top-3 baseline | 85.2% |
| Answerable questions wrongly abstained | 5/27 |
| Unanswerable questions abstained | 6/6 |
| Citation validity (IDs in evidence pack) | 75/75 |
| Citations pointing at a gold document (support proxy) | 66/75 |
| Claims with a verified verbatim quote | 44/45 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 4.3 / 9.8 |

## Discovery — dev (positives 3, unrelated 2)

- Expected older record shown in top 3: 3/3
- Cards shown for unrelated notes (false recommendations): 0 across 2 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 0
- Median scan latency: 7.9 s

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
- Median scan latency: 6.1 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| nova-incident-note-2026-12-04.md | horizon-retro-4-2 | horizon-retro-4-2 | - | horizon-retro-4-2 (0.5926), horizon-release-planning (0.4769) |
| nova-design-review-2026-12-05.md | (none) | - | - | - |

Elapsed: 459 s. Raw records: results.json in this folder.
