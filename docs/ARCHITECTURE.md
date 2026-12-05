# Echo architecture

Echo is one Python process (FastAPI + two background workers) and one SQLite file, with a React UI served from the
same origin. Locally the AI runs through Ollama: one embedding model and one generative model. In the cloud copy
generation goes to Adaption hosted inference and embeddings are off (see Cloud deployment). Two optional layers
add structure on top, both embedded in the same process with file storage: a **knowledge graph** built with
LightRAG (NetworkX + file vector store) and a **temporal fact memory** built with Graphiti on the embedded relate-db
graph store. No database server or message broker is needed; Adaption hosted inference is optional and needs an API key.

```mermaid
flowchart TD
    U[Upload TXT / MD / PDF / DOCX<br/>or paste a meeting note / update] --> X[ingest.py<br/>extract real text, limits, type checks<br/>page + paragraph locations]
    X --> C[chunk ~130 words, max 180<br/>never across pages; heading kept]
    C --> T[(SQLite: documents → immutable versions → chunks<br/>FTS5 BM25 index, memory items)]
    T -->|one transaction| OK[searchable immediately]
    OK --> W[background worker]
    W --> E[all-minilm embeddings<br/>chunks + sentences]
    E --> T
    W --> D[discovery.py<br/>new sentences vs EARLIER records of OTHER projects]
    D -->|score ≥ calibrated gate| L[qwen3:8b experience card<br/>JSON schema + citation validation]
    L -->|related| K[(discovery cards)]
    L -->|not related| R[(suppressed, kept for audit)]
    Q[Question + last 3 turns] --> S[retrieval.py<br/>scope filter FIRST: current / as-of / history]
    S --> B[BM25 top 30] & V[cosine top 30]
    B & V --> F[Reciprocal Rank Fusion k=60<br/>≤3 chunks per version, top 8]
    F --> G[ai.py: S1..S8 evidence pack<br/>instruction-like text withheld]
    G --> J[qwen3:8b JSON claims<br/>validate IDs + verbatim quotes<br/>1 repair, else search-only]
    J --> UI[React UI: answer + clickable sources]
    K --> UI
```

## Components
| Module | Responsibility |
|---|---|
| `echo/ingest.py` | Real text extraction (UTF-8 text, pdfium for PDF pages, DOCX XML via the standard library), limits (5 MB, 30 pages, 100k characters), extension/content checks, paragraph and page locations, chunking, instruction-like text flagging |
| `echo/store.py` | SQLite schema, transactional writes, immutable versions with `valid_from` / `valid_until` / `superseded_by`, scope filter (`eligible`) used by every read, archive/delete cascade, timeline, discovery cards |
| `echo/retrieval.py` | FTS5 BM25 with sanitised queries, Ollama embeddings (`truncate: false`, vectors L2-normalised), exhaustive cosine over the scoped set, RRF fusion, per-version diversity |
| `echo/ai.py` | Grounded answers (schema, validation, repair, abstention, extractive fallback), follow-up query construction, version comparison; the single model-call boundary (Adaption hosted calls: `store: false`, finish and schema checks, total deadline, usage, health, cooldown) |
| `echo/discovery.py` | Forgotten Knowledge Discovery: candidate generation, calibrated gate, experience cards with per-claim verbatim quote validation, suppression, dedup |
| `echo/memory.py` | Memory compiler: facts and narratives per version, validated against the exact text sent to the model, marked generated |
| `echo/policy.py`, `echo/verifier.py` | Judge example policies with promotion status (non-promoted ones need experiment mode); optional precision verifier (off by default, `ECHO_VERIFIER=1`) |
| `echo/graph.py` | LightRAG adapter: indexes Echo's own chunks (so graph hits map back to citable chunks), entity/relation graph for the UI, graph ranking for Ask and discovery; deletes follow the source document |
| `echo/facts.py` | Graphiti adapter: each version is an episode dated by its event date; extracted facts carry valid/invalid times; "what changed" lists invalidated facts and possible conflicts; every fact links back to its source versions |
| `echo/api.py` | REST API, auth middleware, CSRF header, rate limit, security headers, background worker, seed, static UI |
| `echo/auth.py`, `echo/ops.py` | scrypt users + HMAC tokens, request logs (metadata only), rate limiter (adapted from the owner's earlier ADE project) |
| `frontend/` | React 19 + TypeScript + Tailwind: Discover, Ask, Library, Memory timeline |

## Identity and provenance
- A **document** is a logical record (`doc_key`, project). Each content change is a new **version** (immutable,
  SHA-256 of the extracted text); the previous version is kept and marked superseded. Identical content is a
  duplicate and creates nothing. A new version must be requested explicitly for a chosen document, never guessed
  from a title.
- A **chunk** id is `<version id prefix>-<ordinal>` and carries page and paragraph range. Every citation in the UI
  is built from these ids on the server, never from model output.
- Event date (`occurred_at`) and upload time (`created_at`) are separate. "As of" queries use event dates; records
  without an event date never support a historical claim.

## Access boundary
- Every route except `/health` and the static UI needs a bearer token. `viewer` may read and may POST only to
  `/ask` and `/search` (read-only inference); every write is `admin`. Non-GET requests must carry `X-Echo-Client: 1`
  (blocks cross-site form posts). One shared, authenticated workspace: no multi-tenancy or per-document ACL is
  claimed.
- The scope filter runs before ranking, vector search and the model call, so nothing outside scope can be ranked,
  counted or cited.
- The model receives only scoped excerpts, the question and the last three turns (marked as context, not evidence).
  It has no tools, no network, no write path. Instruction-like sentences in documents are replaced by a marker
  before the model sees them and are shown to people as flagged.

## Reliability
- Writes are one SQLite transaction (WAL, foreign keys, busy timeout); a failed upload leaves nothing behind.
- Deleting a document removes, in the same transaction, every discovery card that cites any of its chunks (not only the
  primary pair); saving a card re-checks that every cited chunk still exists and is not archived; reading re-validates
  all cited sources and marks a card stale if any of them has a newer version. Scope: application access — no claim of
  physical erasure from disk or backups.
- The upload transaction saves both the searchable text and its pending indexing and discovery status. The indexing
  worker resumes unfinished jobs at startup. Knowledge-graph and fact extraction run on a separate worker and
  reuse each version's stored graph data and episode when available.
- If the embedding model is down, retrieval falls back to BM25 and says so. If the generative model is down or its
  output fails validation twice, Echo shows the retrieved excerpts and says the AI answer is unavailable: it never
  shows unvalidated text.
- Discovery's lexical fallback ranks stemmed terms and corroborating sentences. When generation and embeddings
  are disabled, startup queues older unreviewed lexical suggestions for a fresh scan. Superseded suggestions stay
  visible in the suppressed list, and cards with feedback or reviews retain their history.

## Scale and cost (honest limits)
- Designed for a team-sized corpus: the workspace cap is 20,000 chunks; vector search is exhaustive cosine in numpy
  (about 30 MB of vectors at the cap). Beyond that, the next steps are an ANN index (e.g. sqlite-vec or pgvector),
  Postgres for concurrent writers, object storage for originals, and a job queue for embeddings and discovery.
- Local AI cost is electricity on the laptop that runs Ollama (measured latency in `docs/RESULTS.md`).
- Cloud: see "Cloud deployment" below.

## Cloud deployment
**Status:** live at **https://echo-memory-a0md.onrender.com** (Render free web service `echo-memory`, region Oregon,
created from `render.yaml` on 2026-12-05). The earlier Sentinel service (`ade-sentinel`) was deleted the same day at
the owner's request.

### What runs where
| Component | Local (laptop) | Cloud (Render free web service) |
|---|---|---|
| API, auth, UI, library, upload, versions, timeline | yes | yes |
| BM25 search, as-of and history queries | yes | yes |
| Embeddings | Ollama with `all-minilm` | Disabled by `ECHO_EMBED_MODEL=off` |
| Generation | Ollama with `qwen3:8b` by default | Adaption with `qwen3.8-27b` when `ADAPTION_API_KEY` is set |
| Discovery | Semantic gate and AI experience cards | Lexical gate and AI experience cards when generation is available. Retrieval-only cards use the “possible match” label. |
| Memory recall in discovery | Off by default (`ECHO_DISCOVERY_MEMORY=0`) | Off by default |
| LightRAG graph, Graphiti facts | Optional, local (`requirements-ai.txt`) | Disabled: the image installs `requirements.txt` only |
| Storage | SQLite in `data/echo`, persistent | SQLite on the instance's **ephemeral** disk; the synthetic corpus is re-seeded at every start |

Render's container runs the API and UI. When hosted generation is enabled, the configured Adaption endpoint receives
the input for Ask, discovery, comparisons, and memory compilation (with `store: false`). The cloud copy therefore does
use a model when the key is set; without the key it is labelled search-only. The UI reports the active provider, the
retrieval mode and whether the last model call worked.

### Reliability and data retention (be precise)
- Render's free web services spin down after 15 minutes without traffic; the next request waits for a cold start.
- Their filesystem is ephemeral: anything uploaded is lost on restart, redeploy or spin-down. Echo therefore
  re-seeds the synthetic library at every start; the cloud copy is a **demonstration**, not durable memory.
  Durable organizational memory is shown locally, where SQLite persists across restarts.
- Health check: `GET /health` (public, minimal: status, index ready, document count, deployed commit).
- Secrets: `ECHO_SECRET_KEY`, `ECHO_DEMO_PASSWORD` and `ECHO_VIEWER_PASSWORD` are generated by Render and kept in its
  environment store; the service refuses to start without them (`ECHO_REQUIRE_SECRET_KEY=1`).

### Cost
The Render blueprint uses a free web service and an embedded SQLite database. Hosted inference uses the operator's
Adaption API account. Local Ollama inference runs on the operator's machine.

### Scaling path (not implemented)
Postgres (or a managed SQLite volume) for durable, concurrent storage; object storage for original files; a job
queue for embedding and discovery; a GPU inference endpoint or a hosted model with a data-processing agreement;
an ANN index (pgvector / sqlite-vec) past ~20k chunks; per-workspace access control.

### Deploy
1. Push this repository to a new GitHub repository.
2. In Render: New → Blueprint → select the repository (uses `render.yaml`), or point an existing web service at it
   with runtime Docker and health check path `/health`.
3. Read the generated `ECHO_DEMO_PASSWORD` / `ECHO_VIEWER_PASSWORD` in the Render dashboard (Environment).
4. Smoke test: `/health` shows the commit; sign in; upload a note; ask a question; open a source; paste a new
   activity and see a card or "no sufficiently supported connection".

### Smoke-test evidence (2026-12-05, 13:31–13:40 IST)
| Check | Result |
|---|---|
| First deploy (commit `c8604e8`; it was `deb2836` before the history rewrite that removed one file) | Live 2026-12-05 13:31 IST (Render events) |
| `GET /health` (warm) | 200 in 0.55–0.66 s; `{"status":"ok","service":"echo","version":"deb2836ee6b6","index":"ready","documents":15}` — the synthetic library was seeded at start |
| `GET /api/status` without a token | 401 |
| `GET /` | 200, the Echo UI |
| Unknown path (`/docs`) | 404 (no API docs or legacy routes exposed) |
| Security headers | CSP with `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store` |
| Old Sentinel URL | `https://ade-sentinel.onrender.com` → 404 after deletion |

Not yet tested by us in the cloud: the signed-in flow (upload, ask, discovery card, source click) — it needs the
Render-generated passwords, which the owner holds; cold start after idle spin-down. Both are listed for the owner's
pre-demo check in `docs/DEMO.md`.
