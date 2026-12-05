# ECHO — Organizational Memory

**Remember the decision. Recover the context. Rediscover the lesson.**

Echo turns scattered project records (meeting notes, reports, decisions, incident lessons, emails, updates) into a
searchable memory that:

1. **Answers** natural-language questions across documents with verifiable citations, follow-ups and an honest
   "not in the library" when the answer is not there.
2. **Remembers** decisions as dated, immutable versions: v2 supersedes v1 but v1 stays queryable, "as of" questions
   use the version valid on that date, and Echo shows what changed between versions with citations.
3. **Discovers** without being asked: when a new update is added, Echo looks for *earlier* records from *other*
   projects that faced the same problem, and writes a cited experience card — what was tried (failed attempts
   first), what worked, why it is relevant, what may differ, and what to check. When the evidence is weak it stays
   silent, and shows what it suppressed.

Built for TRIVORA 2026 (Project Echo). **Cloud demo:** https://echo-memory-a0md.onrender.com (search-only mode, synthetic data re-seeded on each start; first request after idle takes about a minute). All sample data is synthetic (Northstar Engineering, a fictional company).

## Run it locally (about 5 minutes)
Needs Python 3.12, Node.js 20+ and, for the AI, [Ollama](https://ollama.com).

```powershell
# Windows (PowerShell)
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
ollama pull qwen3:8b
ollama pull all-minilm
.venv\Scripts\python -m echo.api
```
```bash
# macOS / Linux
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
npm --prefix frontend ci && npm --prefix frontend run build
ollama pull qwen3:8b && ollama pull all-minilm
.venv/bin/python -m echo.api
```
Open http://127.0.0.1:8000 and sign in as `demo`; the password is in `data/echo/demo-login.txt` (or set
`ECHO_DEMO_PASSWORD`). The synthetic library is seeded automatically on first start (`python -m echo.api seed`
does it explicitly; it is idempotent). Data lives in `data/echo/` (SQLite) and survives restarts.

Without Ollama Echo still works: search is keyword-only (BM25), answers become source excerpts labelled
"search only", and discovery cards show the matched excerpts without generated text. Settings:
[.env.example](.env.example).

## Try the headline feature
1. **Discover** → *New activity*: paste [samples/live/nova-incident-note-2026-12-04.md](samples/live/nova-incident-note-2026-12-04.md)
   as project `Nova`, kind `update`, date `2026-12-04`.
2. Within ~10–30 s a card appears: the Horizon release 4.2 retrospective from April (232 days earlier, another
   project), with the failed attempts (more workers, unlimited retries), the fix that worked, what may differ, and a
   check to run. Every label opens the original excerpt.
3. Paste [samples/live/nova-design-review-2026-12-05.md](samples/live/nova-design-review-2026-12-05.md): no card
   ("No sufficiently supported connection").

Full walkthrough: [docs/DEMO.md](docs/DEMO.md).

## Docs
[Architecture](docs/ARCHITECTURE.md) · [AI and responsible use](docs/AI.md) · [Evaluation results](docs/RESULTS.md)
[Demo script](docs/DEMO.md) · [Requirement matrix](docs/ACCEPTANCE.md)


## Tests and evaluation
```powershell
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -q          # 173 tests, fake models, no network (~20 s)
.venv\Scripts\python scripts\eval.py       # real retrieval + local models on the frozen labels (~6 min on an RTX 4060 laptop)
```

## Stack
FastAPI, SQLite (FTS5, WAL), NumPy, pypdfium2, React 19 + TypeScript + Tailwind CSS v4 (Vite), Ollama with
`qwen3:8b` and `all-minilm`. No vector or graph database, no paid API, no training.

## Credits
- Libraries: FastAPI, Uvicorn, Pydantic, httpx, NumPy, pypdfium2 (PDFium), SQLite FTS5, React, Vite, TypeScript,
  Tailwind CSS; pytest and reportlab for development.
- Models (local, via Ollama): `qwen3:8b` (Qwen, Apache-2.0) and `all-minilm` (sentence-transformers, Apache-2.0).
- Reused from the author's earlier project ADE: login/token handling (`echo/auth.py`), request-log and rate-limit
  helpers (`echo/ops.py`) and the frontend build configuration.
- Ideas (no code) from Groundhog CI, Zep/Graphiti's temporal model and the "Context Graphs for Proactive Enterprise
  Agents" preprint; RAG (Lewis et al., 2020) and Reciprocal Rank Fusion (Cormack et al., 2009).
- Sample data is synthetic (Northstar Engineering is fictional).

## License
MIT. Sample documents are synthetic and may be reused freely.
