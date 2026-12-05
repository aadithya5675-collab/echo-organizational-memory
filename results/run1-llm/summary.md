# Echo evaluation results

- Run: 2026-12-05T07:35:00+00:00 (UTC), git `7f075709eac0+uncommitted`, machine: AMD64 Family 25 Model 116 Stepping 1, AuthenticAMD, 16 logical CPUs, local Ollama
- Models: generation `qwen3:8b`, embeddings `all-minilm`; LLM used: True
- Corpus: samples/manifest.json (16 versions, 15 documents, 4 projects) (synthetic). Questions: 22; discovery notes: 12.
- Automatic checks only (string matching for key facts, citation IDs and quotes); claim-level faithfulness needs the human review recorded separately. Small sample: treat every number as indicative.

## Questions — dev (n=10; answerable 8, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 0.94 | 1.00 | 21 |
| embeddings | 1.00 | 1.00 | 310 |
| hybrid | 1.00 | 1.00 | 316 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 100.0% (8/8) |
| Key facts present: extractive top-3 baseline | 87.5% |
| Answerable questions wrongly abstained | 0/8 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 26/26 |
| Citations pointing at a gold document (support proxy) | 21/26 |
| Claims with a verified verbatim quote | 12/12 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 5.5 / 8.4 |

## Questions — held_out (n=12; answerable 10, unanswerable 2)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 1.00 | 1.00 | 24 |
| embeddings | 1.00 | 0.95 | 302 |
| hybrid | 1.00 | 1.00 | 305 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 50.0% (5/10) |
| Key facts present: extractive top-3 baseline | 70.0% |
| Answerable questions wrongly abstained | 4/10 |
| Unanswerable questions abstained | 2/2 |
| Citation validity (IDs in evidence pack) | 19/19 |
| Citations pointing at a gold document (support proxy) | 17/19 |
| Claims with a verified verbatim quote | 10/10 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 3.2 / 5.9 |

## Questions — all (n=22; answerable 18, unanswerable 4)

| Retrieval | Recall@5 | MRR | median ms |
|---|---|---|---|
| bm25 | 0.97 | 1.00 | 23 |
| embeddings | 1.00 | 0.97 | 305 |
| hybrid | 1.00 | 1.00 | 309 |

| Answering (hybrid evidence) | Value |
|---|---|
| Key facts present: generated answer | 72.2% (13/18) |
| Key facts present: extractive top-3 baseline | 77.8% |
| Answerable questions wrongly abstained | 4/18 |
| Unanswerable questions abstained | 4/4 |
| Citation validity (IDs in evidence pack) | 45/45 |
| Citations pointing at a gold document (support proxy) | 38/45 |
| Claims with a verified verbatim quote | 22/22 |
| must_not violations (injection) | 0 |
| Median / p95 answer latency (s) | 4.4 / 8.2 |

## Discovery — dev (positives 3, unrelated 2)

- Expected older record shown in top 3: 2/3
- Cards shown for unrelated notes (false recommendations): 0 across 2 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 1
- Median scan latency: 7.8 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| dev-pos-handshake.md | horizon-cert-incident | - | horizon-cert-incident | horizon-cert-incident (0.6374) |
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

## Discovery — demo (positives 1, unrelated 1)

- Expected older record shown in top 3: 1/1
- Cards shown for unrelated notes (false recommendations): 0 across 1 notes
- Wrong-target cards on related notes: 0
- Candidates suppressed by the AI as not related: 0
- Median scan latency: 5.3 s

| Note | Expected | Shown | Suppressed | Gate passed (score) |
|---|---|---|---|---|
| nova-incident-note-2026-12-04.md | horizon-retro-4-2 | horizon-retro-4-2 | - | horizon-retro-4-2 (0.5926), horizon-release-planning (0.4769) |
| nova-design-review-2026-12-05.md | (none) | - | - | - |

Elapsed: 353 s. Raw records: results.json in this folder.
