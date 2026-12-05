# Echo — requirement matrix (official Project Echo brief)

Status: **PASS** = implemented and checked with the evidence named; **PARTIAL** = works with a stated limit;
**NOT DONE** = not built. Numbers come from `docs/RESULTS.md` (synthetic corpus, small samples).

| PDF section | Requirement | Implementation | Evidence | Status | Known limitation |
|---|---|---|---|---|---|
| 3.1 | Accept documents, reports, transcripts, text | Upload TXT/MD/PDF/DOCX (multi-file) and paste text with project, kind, event date, author (`echo/ingest.py`, `POST /documents`, `/documents/text`) | `tests/test_ingest.py`, `tests/test_api.py`; Library UI | PASS | No OCR (scanned PDFs are refused with a reason), no live email/calendar connectors |
| 3.1 | Extract and process meaningful information | Real extracted text, page and paragraph locations, headings; pattern-extracted decision/lesson sentences (labelled unverified) | Library → document → passages; Timeline | PASS | Pattern extraction is a hint, not verified truth |
| 3.1 | Searchable knowledge units, multiple sources | Chunks (~130 words, ≤180) in SQLite FTS5 + embeddings, searchable immediately after upload | `tests/test_retrieval.py` (fresh upload searchable) | PASS | Sized for team corpora (20k-chunk cap) |
| 3.2 | Natural-language questions across sources | Hybrid BM25 + embeddings (RRF), grounded answer over up to 8 sources | RESULTS: Recall@5, multi-document questions | PASS | Small synthetic corpus: retrieval nearly saturated |
| 3.2 | References to original sources | Every claim cites S-labels mapped server-side to chunk/version/page; verified verbatim quote; click opens the excerpt | RESULTS: citation validity, quote verification; Ask UI | PASS | A valid citation does not prove entailment (measured separately) |
| 3.2 | Contextual follow-up | Last 3 turns sent as context (never evidence); short/pronoun follow-ups borrow the previous question for retrieval | RESULTS follow_up questions; `tests/test_answers.py` | PARTIAL | Vague follow-ups can still be abstained on |
| 3.2 | Honest missing-information answer | `insufficient` status; "Not in the library — Echo will not guess" | RESULTS: unanswerable abstention | PASS | Some answerable questions are also abstained on (reported) |
| 3.3 | Preserve decisions, discussions, events, updates | Kinds meeting/email/report/decision/lesson/update; event date separate from upload time | Timeline UI; seed corpus | PASS | |
| 3.3 | Connect related information across documents | Multi-document answers; discovery across projects; related records of the same older project join a card | RESULTS discovery | PASS | |
| 3.3 | Historical context; new info updates memory, old kept | Immutable versions, `valid_from/valid_until/superseded_by`, as-of queries, history mode, "what changed" comparison | `tests/test_store.py`; Atlas cadence demo; RESULTS as_of/history questions | PASS | Version links are explicit (chosen by the user), not inferred |
| 3.4 | Meaningful GenAI | Local `qwen3:8b`: cited answers, experience cards, version comparison; `all-minilm` embeddings for semantic search | `docs/AI.md`; RESULTS | PASS | Cloud copy has no model (labelled) |
| 3.4 | Minimize unsupported responses | Scope filter before retrieval; schema + ID + quote validation; one repair; extractive fallback; injection lines withheld | RESULTS; `tests/test_answers.py`, injection test | PASS | Not "hallucination-free"; see RESULTS |
| 3.4 | Source attribution | Server-built citations with page/paragraph; source drawer | Ask UI | PASS | |
| 3.5 | Intuitive upload / manage / access | Discover, Ask, Library, Timeline; drag-and-drop, paste, versions, archive, delete (confirmed) | Browser check (admin + viewer, light + dark) | PASS | |
| 3.5 | Answers shown with supporting information | Claims with badges, highlighted quotes, retrieved sources list, model and latency | Ask UI | PASS | |
| 4.1 | Forgotten Knowledge Discovery: triggered by new activity, across projects, earlier sources, explains relevance, references | Automatic scan on every upload/paste; sentence-level semantic gate; LLM experience card with failed attempts, outcome, why relevant, what differs, suggested check; suppression; dedup; stale flag | RESULTS discovery (hits, misses, zero false cards on unrelated notes); demo note | PASS | Small labelled set; one held-out miss per held-out set; cloud is lexical + retrieval-only |
| 4 | Advanced: memory evolution, conflict detection, decision intelligence | Versions + as-of + "what changed"; Graphiti temporal facts with invalidation and "possible conflict — needs review" across documents; `conflicting` answer status | Fact memory view; Library changes view; RESULTS | PASS | Local 8B fact extraction is noisy; conflicts are flagged for review, not asserted |
| 4 | Knowledge graph | LightRAG entity/relation graph over the library; graph-ranked evidence in Ask; graph signal in discovery | Knowledge graph view; RESULTS (graph modes) | PASS | Local only; building takes ~1–2 min per document |
| 4 | Personalized retrieval, analytics | — | — | NOT DONE | One shared workspace; no usage analytics |
| 5.1 | Explain AI models and techniques | `docs/AI.md` | — | PASS | |
| 5.1 | Evaluate AI outputs | `scripts/eval.py`, frozen labels, BM25 vs embeddings vs hybrid, generated vs extractive, discovery positives/negatives, pre-registered baseline + fresh held-out set | `docs/RESULTS.md` (raw output regenerated by `scripts/eval.py`) | PASS | Automatic string checks; small n; no human user study |
| 5.1 | Responsible handling | Local-first, scoped evidence only, metadata-only logs, synthetic data, roles, CSRF, rate limit, upload limits | `docs/AI.md`, `docs/ARCHITECTURE.md`, `tests/test_api.py` | PASS | One shared workspace; no per-document ACL |
| 5.2 | Deploy a functional component to the cloud | Dockerfile + `render.yaml` on Render free: https://echo-memory-a0md.onrender.com | `docs/ARCHITECTURE.md` (Cloud deployment) smoke test (public checks) | PASS (signed-in flow: owner check pending) | Ephemeral storage; no AI in cloud; cold start after idle |
| 5.2 | Architecture, reliability, scalability, cost | `docs/ARCHITECTURE.md`, `docs/ARCHITECTURE.md` (Cloud deployment) | — | PASS | |
| 5.3 | Justify technology | `docs/ARCHITECTURE.md`, `docs/AI.md` | — | PASS | |
| 6 | Prototype, cloud, architecture, AI explanation, reproducible demo, source | This repository; `docs/DEMO.md`; `samples/` | — | PASS (cloud: see 5.2) | |
| 7 | Disclose existing components; privacy; team can explain | README "Credits" section; synthetic data only | — | PASS | Owner to confirm reuse rules with organizers |
