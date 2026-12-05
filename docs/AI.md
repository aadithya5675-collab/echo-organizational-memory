# How Echo uses AI

Echo uses two different kinds of model, and keeps them apart:

| Role | Model (local, Ollama) | What it does | What it never does |
|---|---|---|---|
| **Embedding** (not generative) | `all-minilm` (23M parameters, 384 dimensions, 512-token context) | Turns chunks, sentences and questions into vectors so meaning can be compared even when the words differ | Write text, decide anything |
| **Generative** | `qwen3:8b` (Q4_K_M, thinking off, temperature 0) | Writes cited answers, experience cards and version comparisons as JSON that the server validates | Search, see anything outside the evidence pack, call tools, write to the database |

Both are configurable (`ECHO_EMBED_MODEL`, `ECHO_LLM_MODEL`). The cloud copy runs with embeddings off
(`ECHO_EMBED_MODEL=off`) and generates with Adaption hosted `qwen3.8-27b` when `ADAPTION_API_KEY` is set (provider
`adaption`, see `docs/ADAPT.md`); without the key it is search-only and says so. No model was trained for Echo: there
is no custom checkpoint.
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
  them as a graph: the Knowledge graph view, and the entity/relation context shown next to every answer. It can also
  rank chunks for a question (as a third list in the fusion) and rescue discovery candidates just below the gate;
  both were measured (docs/RESULTS.md, run4), did not help on this corpus, and are therefore opt-in. Graph-found
  chunks are Echo's own chunks, so anything the graph contributes still passes the same citation checks.
- **Graphiti** (Apache-2.0) turns each version into an episode dated by its event date and extracts facts with
  validity times; when a later record contradicts an earlier fact, the earlier one is marked invalidated (e.g.
  "Atlas sends a weekly report", valid 2026-07-09, invalidated when the fortnightly cadence was agreed). The UI shows
  these as AI-extracted with links to their sources; possible conflicts between different documents are labelled
  "needs review", never as confirmed contradictions.
- Both call `qwen3:8b` with thinking turned off (`think: false` / `reasoning_effort: "none"`); with thinking on,
  extraction took 2–10 minutes per document. Both are disabled in the cloud copy (its image installs `requirements.txt` only,
  without the graph and fact layers).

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
   0.55. Without embeddings, a stemmed, IDF-weighted term overlap gate is used and labelled as lexical (threshold 0.17
   since `bdaf3d5`; `docs/RESULTS.md`).
3. For each older project that passes (at most 3 cards, one per project), the model sees the new excerpts (C*) and
   the matched record plus its other chunks and related records from that project (H*), and must first choose a
   relation: `not_related`, `same_kind_of_problem`, `same_decision_or_proposal` or `same_risk`. `not_related`
   suppresses the card (kept, visible as "suppressed", for audit). A precision verifier (`echo/verifier.py`) can
   check each candidate first; it is off by default (`ECHO_VERIFIER=1`).
4. A card states: headline, current problem [C], past problem [H], what was tried and its stated outcome [H]
   (failed attempts first; "unclear" when the source states no outcome), why it is relevant [C+H], what may differ,
   and a suggested check, phrased as something to investigate, not an instruction. Every part must cite valid
   labels or the card falls back to retrieval-only (excerpts and the matched sentence pair, no generated text).
   Card validation: each claim needs a verbatim quote from a cited excerpt on the right side (C for the new record, H
   for the older one). The claim text must be supported by its quote plus the cited excerpts, measured as lexical
   overlap, not entailment (quote-only overlap rejected every summary in a real-model check, commit `b07410e`). Tried
   items with no supporting quote are dropped. An outcome the quote does not state is shown as "outcome not stated".
   Candidates recalled from compiled memory are shown only with a validated AI card (memory recall is off by default,
   `ECHO_DISCOVERY_MEMORY=0`).
5. Cards are deduplicated per (new version, old version), invalidated when either record is deleted or archived,
   flagged stale when the older record gets a newer version, and carry the server-computed time gap.
   Useful / not useful / dismiss feedback is stored for people and never changes sources or trains anything.

Design notes from prior art (ideas only, no code reused): matching on the problem description and abstaining below a
threshold follows Groundhog CI's recurring-failure matcher; the short headline + grounded explanation + suggested
action format follows the 2026 "Context Graphs for Proactive Enterprise Agents" preprint; validity windows follow
Zep/Graphiti's temporal model. Proactive resurfacing itself is not new; Echo's contribution is doing it on ordinary
documents across projects, with cited, validated experience cards and an explicit "not related" path.

## Memory compiler and hosted inference
- `echo/memory.py` compiles each version into facts and narratives once. It validates against the exact text sent to
  the model: a number must be a whole token inside its support excerpt (8 is not 80); a unit must sit next to the
  number (seconds are not minutes); dates must be verbatim; each narrative field (problem, cause, attempt, decision,
  rationale) is kept only if its excerpt supports it; a negated cause ("cause was not identified") forces cause "";
  an outcome is kept only if the excerpt states it. Malformed output fails closed (status partial or failed).
  Retrieval terms must use words from the source. Entries are marked generated: derived text, not quotations.
- Known gap: discovery reads compiled memory without checking its policy version. Memory recall is off by default.
- `echo/ai.py` Adaption calls: `store: false` (documented parameter); non-stop finish reasons and schema mismatches are
  rejected; one total deadline, `ECHO_AI_DEADLINE_S` (default 90 s), covers the retry and the json_object fallback;
  failed and truncated calls are counted in usage; error messages are sanitized; `health()` reports whether the last
  call worked (no secrets) in `/status` and the header; an identical request that failed non-transiently is not
  repeated for 60 s.

## Responsible handling
- Local-first: with Ollama, document text never leaves the machine. When `ECHO_LLM_PROVIDER=adaption` is set (the
  cloud configuration), the text of the scoped evidence, new notes and compiled documents is sent to the Adaption
  endpoint with `store: false`. Only synthetic data is used in this event.
- The model never receives credentials, user names, the full corpus or anything outside the scoped evidence pack.
- Request logs carry method, path, status, latency and user only: never questions, answers or document text.
- All demo data is synthetic (Northstar Engineering, fictional) and labelled as such in every file.
- Known failure modes: the model can still paraphrase a source wrongly while citing it correctly; similar symptoms
  do not prove the same cause (every card says what may differ); pattern-extracted timeline items are labelled
  unverified; the evaluation is small and synthetic.
