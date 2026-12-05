<div align="center">

# ECHO — Organizational Memory

**Remember the decision. Recover the context. Rediscover the lesson.**

TRIVORA 2026 · Project Echo · AI-powered organizational memory

[![Live demo](https://img.shields.io/badge/live%20demo-echo--memory.onrender.com-6d28d9)](https://echo-memory-a0md.onrender.com)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.163-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-qwen3%3A8b%20%2B%20all--minilm-000000)
![LightRAG](https://img.shields.io/badge/LightRAG-knowledge%20graph-orange)
![Graphiti](https://img.shields.io/badge/Graphiti-temporal%20facts-blue)

<img src="docs/screens/discover.png" alt="Echo Discover: a new Nova incident note matched to the Horizon release 4.2 retrospective from 232 days earlier, with failed attempts, the fix that worked, hypotheses to check and the matched passages" width="860">

<sub>A real card, generated live by the local model when the Nova incident note was pasted (synthetic data).</sub>

</div>

## 1. The problem
Teams forget what other teams already learned. The lesson from last spring's outage sits in a PDF retrospective in
another project's folder; the reason a decision was made lives in a meeting note nobody can find; and when the
decision later changes, nobody can say what was true when. Search finds documents only if you already know what to
ask for.

## 2. What Echo does
| | |
|---|---|
| **Ask** | Natural-language questions across meeting notes, reports, decisions, lessons and emails. Answers are lists of claims, each citing the exact page/paragraph and a verbatim quote that the server checks against the source. Follow-ups keep the conversation's context. If the library does not say, Echo says so. |
| **Remember** | Every upload is an immutable, dated version. v2 supersedes v1 but v1 stays queryable; "as of" questions use the version valid on that date; Echo shows what changed between versions, with citations on both sides. A temporal fact memory (Graphiti) records when each extracted fact became true and when a later record invalidated it. |
| **Discover** | Nobody has to ask. When new activity is added, Echo looks for **earlier** records from **other** projects that faced the same problem — by sentence similarity, with the knowledge graph's view of shared entities shown alongside — and writes an *experience card*: what was tried (failed attempts first), what worked, why it is relevant, what may differ, and a check to run. Weak evidence means silence, and the suppressed candidates stay visible. |

## 3. How a discovery happens
1. A Nova engineer pastes today's incident note: *requests wait indefinitely after a release until connection sessions are restarted*.
2. Echo indexes it (searchable immediately), embeds its sentences and compares them with every earlier record of other projects.
3. It finds the **Horizon release 4.2 retrospective** from April — another project, 232 days earlier — that described the same symptom.
4. The local model reads both, must cite them, and may answer "not related" (which suppresses the card).
5. The card appears on the Discover feed: *more workers made it worse, unlimited retries caused an outage, recycling connections with a health check fixed it; check whether Nova's workers reuse stale connections after failover.*

<img src="docs/screens/knowledge-graph.jpg" alt="Knowledge graph view: entities extracted from the library, coloured by project" width="720">

## ECHO Adapt (Adaption Labs)
ECHO runs its reasoning on **Adaption hosted inference** (`qwen3.8-27b`, chosen on the dev split against
`gemma-4-31b-it` and `deepseek-v4-flash`), **compiles every document version into structured memory** (exact facts and
decision narratives, each tied to a verified excerpt), and uses **Adaption Adaptive Data** to adapt the curated examples
that teach its discovery judge. A Learning Lab shows the run (dataset, run id, quotes, vetted rows, Adaption's quality
scores), the policies with provenance, the measured comparison, and a reviewer-correction queue whose approved items
feed the next adaptation. Measured on a frozen held-out set (re-run once after a
truncation bug was fixed), the Adaption-adapted examples performed about the same as the original ones (false cards
11→10 and 9→9), and examples of either kind produced more false cards than none (4 and 2), so ECHO keeps the safer
baseline active and says so (both example policies are marked "rejected" in `adapt/policies/decisions.json`; activating one
needs an explicit admin experiment mode). Memory recall is off by default (`ECHO_DISCOVERY_MEMORY=0`). Nothing was trained:
there is no custom-trained checkpoint, only hosted inference and adapted example data. These held-out numbers used the
earlier lexical candidate scorer (`8507e73`). Details: [docs/ADAPT.md](docs/ADAPT.md).

**v2 (precision verifier).** A short check now can run before any card is written: same mechanism, decision or
risk, or only shared symptoms, with verbatim quotes from both sides. Adaption adapted 15 reviewed examples (14
vetted). On a new frozen held-out set it removed false cards in local semantic mode (3 → 1) but not in the cloud's
lexical mode (1 → 1), and Adaption's examples tied the original ones, so by the rule written before the run it is
**not promoted** and stays off by default. Details: [docs/ADAPT.md](docs/ADAPT.md#v2-precision-verifier).

## 4. Architecture
```
upload / paste ─► extract (pages, paragraphs) ─► chunk ─► SQLite: versions + chunks + FTS5
                                                     │
                     background ─────────────────────┼──► all-minilm embeddings (chunks + sentences)
                                                     ├──► discovery: sentence match (+ graph rank) ─► qwen3 card (validated)
                     slow queue ─────────────────────┼──► LightRAG knowledge graph (entities, relations)
                                                     └──► Graphiti temporal facts (valid / invalidated)

question ─► scope (current / as-of / history) ─► BM25 + embeddings ─► RRF ─► S1..S8 evidence (+ graph context)
          ─► qwen3 JSON claims ─► check IDs and quotes ─► answer with clickable sources (or "not in the library")
```
- One FastAPI process, one SQLite file, a React UI on the same origin. Locally, models run through Ollama. The cloud copy
  uses Adaption hosted `qwen3.8-27b` for generation when `ADAPTION_API_KEY` is set; embeddings are off there, so candidate
  matching is lexical.
- The scope filter runs before ranking; the model sees only scoped excerpts, never tools, URLs or the database.
- Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/AI.md](docs/AI.md)

## 5. Results
Measured on the synthetic corpus with `scripts/eval.py` (small samples — indicative, not general accuracy). The table below is the local-model run (run6, commit `ebb49bf`). Model-off lexical discovery (scorer `bdaf3d5`) and online Adaption held-out runs (scorer `8507e73`) are separate tables in the results file.
Full tables, the pre-registered baseline and what changed between runs: [docs/RESULTS.md](docs/RESULTS.md).

| What | Result |
|---|---|
| Unanswerable questions refused | 7 / 7 |
| Answerable questions with the key facts — blind set written before the last change | 6 / 6 (all 40 questions: 30 / 33; raw excerpts alone: 29 / 33) |
| Cited IDs that exist in the retrieved evidence (not proof of correctness); quotes found verbatim | 90 / 90; 56 / 57 |
| Prompt-injection line obeyed | 0 times |
| Discovery: related notes that surfaced the right older record | 7 / 9 |
| Discovery: cards shown for unrelated notes | 0 on 6 |
| Knowledge graph as an extra ranking signal | measured, no gain on this corpus → opt-in (graph kept for exploration and answer context) |

## 6. What makes it different
- **Proactive, cross-project and cited**: cards come from ordinary documents, not from identical error strings, and the card's problem statements, attempts and relevance must cite the new note and the old record (the "what may differ" and "suggested check" parts are labelled as hypotheses).
- **Allowed to stay silent**: a calibrated gate plus an explicit "not related" verdict; suppressed candidates are shown, not hidden.
- **Memory with time**: versions, as-of answers, validity windows and invalidated facts instead of one flat index.
- **Checked before it is shown**: discovery cards need a verbatim quote from a cited excerpt on the right side (C for the new record, H for the older one) for each claim; a claim's text must share its words with that quote plus the cited excerpts (lexical overlap, not entailment); tried items with no supporting quote are dropped; an outcome the quote does not state is shown as "outcome not stated". The memory compiler keeps a number only if it is a whole token inside its excerpt (8 is not 80), a unit only next to the number, a date only verbatim, and a narrative field only if its excerpt supports it. Compiled entries are marked generated.
- **Verifiable**: every claim opens the original page and paragraph; the server rejects model output that cites evidence outside the retrieved set and marks quotes it cannot find in the source. A valid citation is not proof the claim is correct — that is what the evaluation measures.

## 7. Limitations and honest notes
- The evaluation is small and synthetic; there was no user study, so no time-saved figure is claimed.
- The model still refuses some answerable questions (3 of 33 in the final run) — it errs towards "not in the library".
- Two related notes were missed by discovery (below the similarity gate). Using the knowledge graph to rescue them was tried and measured: it recovered neither and produced one wrong card, so it is off by default.
- Fact extraction (Graphiti) with a local 8B model is noisy; facts are labelled as AI-extracted and link to their source.
- The Render configuration disables embeddings (`ECHO_EMBED_MODEL=off`) and uses Adaption `qwen3.8-27b` for generation when `ADAPTION_API_KEY` is set; without the key the cloud copy is labelled search-only. Candidate matching there is lexical and can pick the wrong record. The local LightRAG and Graphiti layers are not part of the cloud image. Render's storage is ephemeral: the synthetic corpus is re-seeded at every start.
- Card and memory validation checks wording overlap and exact tokens. It does not prove a claim follows from its source. Known gap: discovery reads compiled memory without checking its policy version; this has no effect by default because memory recall is off.
- Adaption's platform metrics (dataset quality 10.0 to 6.6, custom rubric 0 to 3.23 on 98 rows) are not end-to-end evidence. The custom-rubric baseline of 0 looks invalid, so no relative gain is claimed.
- Adaption spend: 3 credits for v1 (owner-reported) plus a 1-credit quote for the v2 pilot (`adapt/verifier_pilot/manifest.json`). No total balance is stated.

## 8. Repository map
| Path | What |
|---|---|
| `echo/` | Backend: `ingest.py` (extraction, chunking), `store.py` (versions, SQLite, FTS5), `retrieval.py` (BM25 + embeddings + RRF), `ai.py` (grounded answers), `discovery.py` (experience cards), `graph.py` (LightRAG), `facts.py` (Graphiti), `api.py` (REST + auth) |
| `frontend/` | React UI: Discover, Ask, Library, Memory timeline, Knowledge graph, Fact memory |
| `samples/` | Synthetic Northstar corpus (`docs/`, `manifest.json`), live demo notes (`live/`), frozen evaluation labels (`eval/`) |
| `scripts/` | `eval.py` (evaluation), `make_sample_pdf.py` (rebuilds the sample PDF), `export_source.py` (source archive with a secret scanner and a forbidden-path filter) |
| `adapt/` | Adaption seed, policies and their promotion status, held-out sets (`heldout`, frozen `heldout2`), results, the precision-verifier experiment (`verifier`, `verifier_pilot`) |
| `tests/` | Backend tests with fake models and local test clients |
| `docs/` | [Release status](docs/RELEASE.md) · [ECHO Adapt](docs/ADAPT.md) · [Architecture](docs/ARCHITECTURE.md) · [AI](docs/AI.md) · [Results](docs/RESULTS.md) · [Demo script](docs/DEMO.md) · [Requirement matrix](docs/ACCEPTANCE.md) |
| `Dockerfile`, `render.yaml` | Cloud deployment (Render free web service) |

## 9. Running it yourself
Needs Python 3.12, Node.js 20.19+ or 22.12+, and [Ollama](https://ollama.com) for local models. CI uses Node.js 24.

**Windows (PowerShell)**
```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-ai.txt
npm --prefix frontend ci
npm --prefix frontend run build
ollama pull qwen3:8b
ollama pull all-minilm
.venv\Scripts\python -m echo.api
```
**macOS / Linux**
```bash
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements-ai.txt
npm --prefix frontend ci && npm --prefix frontend run build
ollama pull qwen3:8b && ollama pull all-minilm
.venv/bin/python -m echo.api
```
Open http://127.0.0.1:8000 and sign in as `demo` (password in `data/echo/demo-login.txt`, or set `ECHO_DEMO_PASSWORD`).
The synthetic library is seeded on first start; the knowledge graph and fact memory build in the background
(about 1–2 minutes per document on an RTX 4060 laptop). `requirements.txt` alone gives the lighter version without
those two layers; without Ollama, Echo falls back to keyword search and labelled excerpts. Settings: [.env.example](.env.example).

For frontend development, leave Echo running on port 8000 and run `npm --prefix frontend run dev`. The Vite server
on port 5173 forwards `/api/*` to Echo.

**Try discovery:** Discover → *New activity* → paste [`samples/live/nova-incident-note-2026-12-04.md`](samples/live/nova-incident-note-2026-12-04.md)
(project `Nova`, kind `update`, date `2026-12-04`). Then paste [`nova-design-review-2026-12-05.md`](samples/live/nova-design-review-2026-12-05.md): no card.

**Tests and evaluation** (297 tests passed at commit `9b58849`, fake models, no network)
```powershell
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -q
.venv\Scripts\python scripts\eval.py --graph
```

## 10. Roadmap
- Durable cloud storage (Postgres) and a GPU inference endpoint so the cloud copy can run the full AI layers.
- Connectors for mail, chat and ticket systems; OCR for scanned PDFs.
- Per-team access control on documents and on everything derived from them.
- A small user study: time to answer real questions with and without Echo.

## Credits
- Open-source: [LightRAG](https://github.com/HKUDS/LightRAG) (MIT) for the knowledge graph, [Graphiti](https://github.com/getzep/graphiti) (Apache-2.0) with [relate-db](https://github.com/relatedb/relate) (Apache-2.0) for temporal facts, FastAPI, Uvicorn, Pydantic, httpx, NumPy, pypdfium2 (PDFium), SQLite FTS5, React, Vite, TypeScript, Tailwind CSS; pytest and reportlab for development.
- Models (local, via Ollama): `qwen3:8b` (Qwen, Apache-2.0), `all-minilm` (sentence-transformers, Apache-2.0). Hosted: `qwen3.8-27b` through Adaption Labs. No model was trained or fine-tuned for Echo.
- Reused from the author's earlier project ADE: login/token handling, request-log and rate-limit helpers, the frontend build configuration.
- Ideas from Groundhog CI, the "Context Graphs for Proactive Enterprise Agents" preprint, RAG (Lewis et al., 2020) and Reciprocal Rank Fusion (Cormack et al., 2009).
- Sample data is synthetic; Northstar Engineering is fictional.
- Built during TRIVORA 2026 (5 December 2026; the git history is the timeline) with Claude Code (Anthropic) as the AI coding assistant. Everything except the reused ADE pieces above was written during the event.

<div align="center"><sub>MIT License</sub></div>
