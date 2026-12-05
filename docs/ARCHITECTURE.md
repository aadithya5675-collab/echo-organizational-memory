# Echo architecture

Echo is one Python process (FastAPI + a single background worker) and one SQLite file, with a React UI served from
the same origin. The AI runs locally through Ollama: one embedding model and one generative model. Nothing else is
required: no vector database, no graph database, no message broker, no paid API.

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
| `echo/ai.py` | Grounded answers (schema, validation, repair, abstention, extractive fallback), follow-up query construction, version comparison |
| `echo/discovery.py` | Forgotten Knowledge Discovery: candidate generation, calibrated gate, experience cards, suppression, dedup |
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
- Lexical search works the moment a document is committed; embeddings and discovery run after, on one worker, and
  are resumed at startup if the process stopped. Their status is visible per version (`pending/done/failed/off`).
- If the embedding model is down, retrieval falls back to BM25 and says so. If the generative model is down or its
  output fails validation twice, Echo shows the retrieved excerpts and says the AI answer is unavailable: it never
  shows unvalidated text.

## Scale and cost (honest limits)
- Designed for a team-sized corpus: the workspace cap is 20,000 chunks; vector search is exhaustive cosine in numpy
  (about 30 MB of vectors at the cap). Beyond that, the next steps are an ANN index (e.g. sqlite-vec or pgvector),
  Postgres for concurrent writers, object storage for originals, and a job queue for embeddings and discovery.
- Local AI cost is electricity on the laptop that runs Ollama (measured latency in `docs/RESULTS.md`).
- Cloud: one free Render web service (512 MB). It runs search, history, library, timeline and retrieval-only
  discovery; the language and embedding models do not run there. The free filesystem is ephemeral: the synthetic
  library is re-seeded at every start and uploads disappear on restart, redeploy or idle spin-down. Production
  would need a persistent database and backups. See `docs/CLOUD.md`.
