# How Echo uses AI

Echo uses two different kinds of model, and keeps them apart:

| Role | Model (local, Ollama) | What it does | What it never does |
|---|---|---|---|
| **Embedding** (not generative) | `all-minilm` (23M parameters, 384 dimensions, 512-token context) | Turns chunks, sentences and questions into vectors so meaning can be compared even when the words differ | Write text, decide anything |
| **Generative** | `qwen3:8b` (Q4_K_M, thinking off, temperature 0) | Writes cited answers, experience cards and version comparisons as JSON that the server validates | Search, see anything outside the evidence pack, call tools, write to the database |

Both are configurable (`ECHO_EMBED_MODEL`, `ECHO_LLM_MODEL`). The cloud copy runs with both off and says so.
Model choice was measured on the development questions: `qwen2.5-coder:7b` answered "insufficient" to every
question including easy ones, `qwen3:8b` produced cited answers and abstained on off-topic questions, so it is the
default. The embedding model refuses input longer than its context (`truncate: false`), so chunks are capped at
180 words and nothing is silently cut.

## Retrieval (search finds; the model explains)
1. The **scope** is fixed first: current versions by default; every version for questions about history
   ("originally", "changed", "before"...); the latest version on or before a date for "as of" questions.
2. **BM25** (SQLite FTS5, porter stemming) and **cosine similarity** over embeddings each return their top 30
   within scope. User text is reduced to quoted terms, so no FTS syntax from users reaches the engine.
3. **Reciprocal Rank Fusion** (score = Σ 1/(60 + rank)) merges the lists without pretending their scores are
   comparable; at most 3 chunks per version keep the evidence diverse; the top 8 become the evidence pack.
4. Follow-ups: a short or pronoun-led question borrows the previous question's words for retrieval. Fresh sources
   are retrieved every turn; earlier answers are context only, never evidence.

## Knowledge graph (LightRAG) and fact memory (Graphiti)
- **LightRAG** (MIT) uses the generative model to extract entities and relations from Echo's own chunks and stores
  them as a graph. For a question (or a new note) it ranks chunks through matching entities and relations. Those
  chunk ids join BM25 and embeddings in the rank fusion, so graph-found evidence still goes through the same citation
  checks; the entities and relations used are shown next to the answer. Discovery uses it as a second signal: an
  older record the graph ranks in its top 3 may pass with a slightly lower sentence score (0.42 instead of 0.47),
  and the AI judge still decides.
- **Graphiti** (Apache-2.0) turns each version into an episode dated by its event date and extracts facts with
  validity times; when a later record contradicts an earlier fact, the earlier one is marked invalidated (e.g.
  "Atlas sends a weekly report", valid 2026-07-09, invalidated when the fortnightly cadence was agreed). The UI shows
  these as AI-extracted with links to their sources; possible conflicts between different documents are labelled
  "needs review", never as confirmed contradictions.
- Both call `qwen3:8b` with thinking turned off (`think: false` / `reasoning_effort: "none"`); with thinking on,
  extraction took 2–10 minutes per document. Both are off in the cloud copy.

## Grounded answers
The model gets the excerpts labelled S1..S8 with project, title, kind, event date, version status and location,
and must return:
```json
{"status": "answered | insufficient | conflicting",
 "claims": [{"text": "...", "evidence_ids": ["S2"], "support_excerpt": "verbatim phrase from S2"}],
 "caveat": "...", "follow_ups": ["..."]}
```
The server then checks every claim: all its IDs must be in this pack (one unknown ID drops the claim), and the
support excerpt must occur in a cited source after whitespace/quote normalisation (otherwise the claim is kept but
marked "quote not verified" and no quote is shown). If nothing valid remains, the model gets one repair turn with
the reasons; if that fails too, the user sees the retrieved excerpts and "AI answer not established". Answers are
rendered as plain text and citations are built from server-side IDs.

Limits: a valid ID or a matching quote does not prove the claim follows from the source. That is why
`scripts/eval.py` measures key facts, abstention, citation support and quote verification separately, and why
the UI always shows the source next to the claim.

## Forgotten Knowledge Discovery (the innovation challenge)
Triggered by new knowledge, not by a question:
1. A new or updated record is indexed. Its sentences (metadata lines such as dates and bylines excluded) are
   compared with the sentences of **current** records from **other projects** with an **earlier event date**.
2. Each older sentence keeps its best match; a record's score is the mean of its two best sentence matches. The gate
   (0.47) was set on the development split, where unrelated notes scored at most 0.40 and related ones at least
   0.55. Without embeddings, an IDF-weighted term overlap gate (0.15) is used and labelled as lexical.
3. For each older project that passes (at most 3 cards, one per project), the model sees the new excerpts (C*) and
   the matched record plus its other chunks and related records from that project (H*), and must first choose a
   relation: `not_related`, `same_kind_of_problem`, `same_decision_or_proposal` or `same_risk`. `not_related`
   suppresses the card (kept, visible as "suppressed", for audit).
4. A card states: headline, current problem [C], past problem [H], what was tried and its stated outcome [H]
   (failed attempts first; "unclear" when the source states no outcome), why it is relevant [C+H], what may differ,
   and a suggested check, phrased as something to investigate, not an instruction. Every part must cite valid
   labels or the card falls back to retrieval-only (excerpts and the matched sentence pair, no generated text).
5. Cards are deduplicated per (new version, old version), invalidated when either record is deleted or archived,
   flagged stale when the older record gets a newer version, and carry the server-computed time gap.
   Useful / not useful / dismiss feedback is stored for people and never changes sources or trains anything.

Design notes from prior art (ideas only, no code reused): matching on the problem description and abstaining below a
threshold follows Groundhog CI's recurring-failure matcher; the short headline + grounded explanation + suggested
action format follows the 2026 "Context Graphs for Proactive Enterprise Agents" preprint; validity windows follow
Zep/Graphiti's temporal model. Proactive resurfacing itself is not new; Echo's contribution is doing it on ordinary
documents across projects, with cited, validated experience cards and an explicit "not related" path.

## Responsible handling
- Local-first: with Ollama, document text never leaves the machine. A hosted provider is not wired in; adding one
  would need explicit consent to send document text, and should only ever see synthetic data in this event.
- The model never receives credentials, user names, the full corpus or anything outside the scoped evidence pack.
- Request logs carry method, path, status, latency and user only: never questions, answers or document text.
- All demo data is synthetic (Northstar Engineering, fictional) and labelled as such in every file.
- Known failure modes: the model can still paraphrase a source wrongly while citing it correctly; similar symptoms
  do not prove the same cause (every card says what may differ); pattern-extracted timeline items are labelled
  unverified; the evaluation is small and synthetic.
