// Typed client for the Echo backend. All calls go to /api/*; the session lives in sessionStorage only.

export type Role = 'admin' | 'viewer'
export interface Session {
  token: string
  user: string
  role: Role
}

const SESSION_KEY = 'echo.session'

export function getSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}
export const saveSession = (s: Session) => sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
export const clearSession = () => sessionStorage.removeItem(SESSION_KEY)

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onUnauthorized: () => void = () => {}
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong.')

interface Opts {
  method?: string
  json?: unknown
  form?: FormData
}

async function req<T>(path: string, { method = 'GET', json, form }: Opts = {}): Promise<T> {
  const session = getSession()
  const headers: Record<string, string> = {}
  if (method !== 'GET') headers['X-Echo-Client'] = '1'
  if (session) headers.Authorization = `Bearer ${session.token}`
  let body: BodyInit | undefined
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  } else if (form) body = form
  let res: Response
  try {
    res = await fetch(`/api${path}`, { method, headers, body })
  } catch {
    throw new ApiError(0, 'Cannot reach the Echo server.')
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    try {
      const d = (await res.json()) as { detail?: string | { msg: string }[] }
      if (typeof d.detail === 'string') msg = d.detail
      else if (Array.isArray(d.detail)) msg = d.detail.map((x) => x.msg).join('; ')
    } catch {
      /* keep the generic message */
    }
    if (res.status === 401 && path !== '/auth/login' && session && getSession()?.token === session.token) {
      clearSession()
      onUnauthorized()
    }
    throw new ApiError(res.status, msg)
  }
  return (await res.json()) as T
}

// ---------- types ----------
export interface Status {
  documents: number
  projects: number
  versions: number
  chunks: number
  embedded: number
  discoveries: number
  project_names: string[]
  version: string
  generation: { provider: string; model: string | null; reason?: string; usage?: Usage; health?: { last_call_ok: boolean | null; last_error_kind: string | null; last_error_at: string | null } }
  embedding: { model: string | null; last_call_ok: boolean | null; error: string | null }
  retrieval_mode: string
  pending: { embeddings: number; discovery: number }
  kinds: string[]
  limits: { file_mb: number; files_per_upload: number }
  graph?: { enabled: boolean; model?: string; reason?: string; indexed_versions: number; nodes: number; edges: number; last_error: string | null }
  facts?: { enabled: boolean; model?: string; reason?: string; episodes: number; facts: number; invalidated: number; last_error: string | null }
}

export interface Usage {
  calls: number
  failed: number
  prompt_tokens: number
  completion_tokens: number
}

export interface MemoryEntry {
  kind: 'atomic' | 'narrative'
  subject?: string
  attribute?: string
  value?: string
  unit?: string
  problem?: string
  cause?: string
  attempt?: string
  outcome_status?: string
  decision?: string
  rationale?: string
  excerpt: string
  chunk_id: string
  loc: string
}
export interface Memory {
  status: 'done' | 'partial' | 'failed' | 'not compiled'
  policy?: string
  entries: MemoryEntry[]
  terms?: string[]
  dropped?: number
  provider?: string | null
  model?: string | null
  error?: string | null
  updated_at?: string
}

export interface Policy {
  id: string
  status: 'rejected' | 'experimental' | 'promoted'
  reason: string | null
  evidence: string | null
  created_at: string
  source: { file: string; rows: number; sha256: string; dataset_id: string; run_id: string }
  examples: number
  examples_sha256: string
}
export interface Manifest {
  task?: string
  dataset_id?: string
  seed_rows?: number
  seed_sha256?: string
  ingested_rows?: number
  quotes?: { at: string; expand_similar_rows: number; estimated_credits: number }[]
  run_id?: string
  run_quote_credits?: number
  adapted_rows?: number
  accepted_rows?: number
  rejected_rows?: number
  adapted_sha256?: string
  platform_quality?: { status: string; score_before?: number; score_after?: number; improvement_percent?: number }
  custom_eval?: Record<string, unknown>
  events?: ({ at: string; event: string } & Record<string, unknown>)[]
}
export interface LearningResult {
  title?: string
  notes?: string
  table?: Record<string, unknown>[]
  [k: string]: unknown
}
export interface Learning {
  active_policy: string | null
  experiment: boolean
  active_record: { id: string; experiment?: boolean; activated_by?: string; at?: string } | null
  effective_policy: string | null
  verifier?: { enabled: boolean; set: string | null }
  override_source: 'env' | 'file' | 'none'
  policies: Policy[]
  manifest: Manifest
  results: LearningResult[]
  generation: { provider: string; model: string | null; reason?: string; usage?: Usage }
}
export interface Review {
  id: string
  discovery_id: string
  verdict: 'correct' | 'incorrect'
  corrected_relation: string | null
  reason: string
  reviewer: string
  created_at: string
  approved_by: string | null
  approved_at: string | null
  card: Discovery
}

export interface GraphNode {
  id: string
  type: string | null
  description: string | null
  degree: number
  projects: string[]
  versions: string[]
}
export interface GraphEdge {
  source: string
  target: string
  description: string | null
  weight: number
  versions: string[]
}
export interface GraphData {
  enabled: boolean
  reason?: string | null
  nodes: GraphNode[]
  edges: GraphEdge[]
}
export interface Fact {
  id: string
  fact: string
  valid_at: string | null
  invalid_at: string | null
  expired_at: string | null
  subject: string
  object: string
  source_versions: string[]
  status: 'valid' | 'invalidated'
}
export type FactChange =
  | { kind: 'invalidated'; old: Fact; new: Fact | null }
  | { kind: 'possible conflict — needs review'; facts: Fact[] }

export interface VersionInfo {
  id: string
  doc_id: string
  n: number
  title: string
  kind: string
  occurred_at: string | null
  author: string | null
  source_name: string | null
  source_type: string | null
  chars: number
  pages: number | null
  note: string | null
  created_at: string
  embed_status: string
  discovery_status: string
  discovery_note: string | null
  project: string
  status: 'current' | 'superseded'
  valid_from: string | null
  valid_until: string | null
  superseded_by: string | null
  archived: boolean
  chunks: number
}
export interface DocRow extends VersionInfo {
  versions: number
}
export interface DocDetail {
  id: string
  doc_key: string
  project: string
  archived: boolean
  versions: VersionInfo[]
}
export interface Chunk {
  id: string
  version_id: string
  ordinal: number
  page: number | null
  loc: string
  heading: string | null
  text: string
  flagged: number
}
export interface ChunkDetail extends Chunk {
  version: VersionInfo
}

export interface Cited {
  text: string
  ids: string[]
  quote?: string | null // verbatim supporting excerpt (absent on cards saved before quotes existed)
  c_quote?: string | null
  h_quote?: string | null
}
export interface Insight {
  relation: string
  headline: string | null
  current_problem: Cited
  past_problem: Cited
  tried: { action: string; outcome: 'worked' | 'failed' | 'partial' | 'unclear'; ids: string[]; quote?: string | null }[]
  why_relevant: Cited
  differences: string | null
  suggestion: string | null
  meta?: { model?: string; ms?: number }
}
export interface DiscoverySource {
  label: string
  chunk_id: string
  title: string
  project: string
  kind: string
  occurred_at: string | null
  loc: string
  text: string
}
export interface Discovery {
  id: string
  score: number
  signals: {
    score: number
    threshold?: { cosine: number; lexical: number; cosine_with_graph?: number }
    graph_rank?: number | null
    graph_rescued?: boolean
    graph_entities?: string[]
    cosine: number | null
    lexical: number | null
    lexical_method?: string | null
    shared_terms: string[]
    matched: { new_sentence: string; old_sentence: string; similarity: number }[]
    mode: string | null
    memory_rank?: number | null
    memory_recalled?: boolean
    policy?: { id: string; examples_sha256: string } | null
  }
  sources: DiscoverySource[]
  insight: Insight | null
  mode: string
  status: 'shown' | 'rejected' | 'superseded'
  feedback: string | null
  new: VersionInfo
  old: VersionInfo
  stale: boolean
  gap_days?: number
}
export interface VersionDetail extends VersionInfo {
  chunk_list: Chunk[]
  discoveries: Discovery[]
  memory: Memory
}

export interface IngestResult extends VersionInfo {
  duplicate: boolean
  file?: string
  ok?: boolean
  error?: string
}

export interface AskSource {
  id: string
  chunk_id: string
  title: string
  project: string
  kind: string
  occurred_at: string | null
  version: number
  status: 'current' | 'superseded'
  loc: string
  text: string
  flagged: boolean
}
export interface Claim {
  text: string
  evidence_ids: string[]
  support_excerpt: string | null
  quote_verified: boolean
}
export interface AskResponse {
  status: 'answered' | 'conflicting' | 'insufficient' | 'search_only'
  generated: boolean
  claims: Claim[]
  caveat: string | null
  follow_ups: string[]
  sources: AskSource[]
  generation: { provider: string; model: string | null }
  graph?: { entities: { name: string; type: string | null; description: string | null }[]; relations: { source: string; target: string; description: string | null }[] }
  retrieval: { mode: string; query: string; scope: string }
  ms: { retrieval: number; total: number }
}
export interface AskBody {
  question: string
  history: { q: string; a?: string }[]
  project?: string
  as_of?: string
  include_history?: boolean
  use_graph?: boolean
}

export interface TimelineItem {
  kind: 'decision' | 'lesson'
  quote: string
  chunk_id: string
  loc: string
}
export interface TimelineEntry extends VersionInfo {
  items: TimelineItem[]
}

export interface Change {
  aspect: string
  kind: 'changed' | 'added' | 'removed' | 'unchanged'
  before: string | null
  before_ids: string[]
  after: string | null
  after_ids: string[]
}
export interface Changes {
  from: VersionInfo
  to: VersionInfo
  summary: string
  generated: boolean
  changes: Change[]
  sources: Record<string, { chunk_id: string; loc: string; text: string }>
}

export interface PasteBody {
  text: string
  title: string
  project: string
  kind: string
  occurred_at?: string
  author?: string
  version_of?: string
  discover: boolean
}

const qs = (o: Record<string, string | boolean | undefined>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const api = {
  login: (username: string, password: string) =>
    req<Session>('/auth/login', { method: 'POST', json: { username, password } }),
  status: () => req<Status>('/status'),
  documents: (project?: string, kind?: string, archived?: boolean) =>
    req<DocRow[]>(`/documents${qs({ project, kind, archived })}`),
  document: (id: string) => req<DocDetail>(`/documents/${id}`),
  version: (vid: string) => req<VersionDetail>(`/versions/${vid}`),
  changes: (docId: string, frm?: string, to?: string) =>
    req<Changes>(`/documents/${docId}/changes${qs({ frm, to })}`),
  chunk: (cid: string) => req<ChunkDetail>(`/chunks/${cid}`),
  upload: (form: FormData) => req<{ results: IngestResult[] }>('/documents', { method: 'POST', form }),
  paste: (body: PasteBody) => req<IngestResult>('/documents/text', { method: 'POST', json: body }),
  archive: (id: string, archived: boolean) =>
    req<{ ok: boolean }>(`/documents/${id}/archive`, { method: 'POST', json: { archived } }),
  remove: (id: string) => req<{ ok: boolean }>(`/documents/${id}?confirm=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  ask: (body: AskBody) => req<AskResponse>('/ask', { method: 'POST', json: body }),
  discoveries: (hidden = false, version?: string) =>
    req<Discovery[]>(`/discoveries${qs({ version, include_hidden: hidden })}`),
  feedback: (id: string, value: 'useful' | 'not_useful' | 'dismissed') =>
    req<{ ok: boolean }>(`/discoveries/${id}/feedback`, { method: 'POST', json: { value } }),
  rescan: (vid: string) => req<{ ok: boolean }>(`/versions/${vid}/rescan`, { method: 'POST', json: {} }),
  retryEmbeddings: () => req<{ queued: number }>('/embeddings/retry', { method: 'POST', json: {} }),
  graph: (project?: string, limit = 150) => req<GraphData>(`/graph${qs({ project, limit: String(limit) })}`),
  facts: (q?: string, project?: string) =>
    req<{ enabled: boolean; reason?: string | null; facts: Fact[] }>(`/facts${qs({ q, project })}`),
  factChanges: () => req<{ enabled: boolean; reason?: string | null; changes: FactChange[] }>('/facts/changes'),
  learning: () => req<Learning>('/learning'),
  setPolicy: (id: string | null, experiment = false) =>
    req<{ active_policy: string | null; experiment: boolean }>('/learning/policy', { method: 'POST', json: { id, experiment } }),
  review: (did: string, verdict: 'correct' | 'incorrect', corrected_relation: string | undefined, reason: string) =>
    req<{ id: string }>(`/discoveries/${did}/review`, { method: 'POST', json: { verdict, corrected_relation: corrected_relation || undefined, reason } }),
  reviews: () => req<Review[]>('/reviews'),
  approveReview: (id: string) => req<{ ok: boolean }>(`/reviews/${id}/approve`, { method: 'POST', json: {} }),
  exportReviews: () => req<{ rows: Record<string, unknown>[]; note: string }>('/reviews/export'),
  timeline: (project?: string) => req<TimelineEntry[]>(`/timeline${qs({ project })}`),
}
