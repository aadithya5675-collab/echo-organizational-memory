import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage, type AskResponse, type AskSource, type Claim, type Status } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { Alert, Chip, Field, Spinner, btn, btnPrimary, input, muted, panel } from './ui.tsx'

export const BRIEF_QUESTION =
  'Give a brief of this project: its goals, key decisions with their reasons, failed attempts and lessons, and open questions.'

const srcExcerpt = (s: AskSource, highlight?: string | null): Excerpt => ({
  label: s.id,
  title: s.title,
  project: s.project,
  date: s.occurred_at,
  loc: s.loc,
  text: s.text,
  highlight,
  status: s.status,
  version: s.version,
  flagged: s.flagged,
})

function SourceBadge({ id, res, claim, onOpen }: { id: string; res: AskResponse; claim?: Claim; onOpen: (e: Excerpt) => void }) {
  const s = res.sources.find((x) => x.id === id)
  if (!s) return <span className="text-xs">[{id}]</span>
  return (
    <button
      type="button"
      onClick={() => onOpen(srcExcerpt(s, claim?.quote_verified ? claim.support_excerpt : null))}
      aria-label={`Open source ${id}: ${s.title}`}
      className="rounded bg-indigo-100 px-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-200 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:bg-indigo-950 dark:text-indigo-200 dark:hover:bg-indigo-900"
    >
      [{id}]
    </button>
  )
}

export function AnswerView({
  res,
  onOpen,
  onFollow,
}: {
  res: AskResponse
  onOpen: (e: Excerpt) => void
  onFollow?: (q: string) => void
}) {
  const searchOnly = res.status === 'search_only' || (!res.generated && res.status !== 'insufficient')
  return (
    <div className="space-y-3">
      {res.status === 'conflicting' && <Alert tone="warn">Sources disagree or changed over time.</Alert>}
      {res.status === 'insufficient' && <Alert tone="neutral">Not in the library. Echo will not guess.</Alert>}
      {searchOnly && <Alert tone="info">Search results only. AI unavailable or answer not established.</Alert>}
      {res.claims.length > 0 && (
        <ul className="space-y-3">
          {res.claims.map((c, i) => (
            <li key={i} className="text-sm leading-relaxed">
              {c.text}{' '}
              <span className="inline-flex flex-wrap gap-1 align-middle">
                {c.evidence_ids.map((id) => (
                  <SourceBadge key={id} id={id} res={res} claim={c} onOpen={onOpen} />
                ))}
              </span>
              {c.support_excerpt ? (
                <p className={`mt-1 border-l-2 border-emerald-500 pl-2 text-xs ${muted}`}>Verified quote: “{c.support_excerpt}”</p>
              ) : (
                <p className={`mt-1 text-xs ${muted}`}>No verbatim quote could be verified for this claim.</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {res.caveat && <p className={`text-sm italic ${muted}`}>{res.caveat}</p>}
      {res.follow_ups.length > 0 && onFollow && (
        <div className="flex flex-wrap gap-2" aria-label="Suggested follow-up questions" role="group">
          {res.follow_ups.map((f) => (
            <button key={f} type="button" className={`${btn} !rounded-full !py-1 !text-xs`} onClick={() => onFollow(f)}>
              {f}
            </button>
          ))}
        </div>
      )}
      {res.graph && (res.graph.entities.length > 0 || res.graph.relations.length > 0) && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Knowledge graph context</summary>
          <div className="mt-2 space-y-2">
            <ul className="space-y-1">
              {res.graph.entities.map((e) => (
                <li key={e.name}>
                  <span className="font-semibold">{e.name}</span>
                  {e.type && <Chip className="ml-2">{e.type}</Chip>}
                  {e.description && <span className={muted}> — {e.description}</span>}
                </li>
              ))}
            </ul>
            {res.graph.relations.length > 0 && (
              <ul className="space-y-1">
                {res.graph.relations.map((r, i) => (
                  <li key={i}>
                    {r.source} → {r.target}
                    {r.description && <span className={muted}> — {r.description}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}
      {res.sources.length > 0 && (
        <details open={searchOnly} className="text-sm">
          <summary className="cursor-pointer font-medium">Retrieved sources ({res.sources.length})</summary>
          <ul className="mt-2 space-y-2">
            {res.sources.map((s) => (
              <li key={s.id} className="rounded-md border border-slate-200 p-2 dark:border-slate-800">
                <button
                  type="button"
                  className="w-full text-left focus-visible:outline-2 focus-visible:outline-indigo-600"
                  onClick={() => onOpen(srcExcerpt(s))}
                >
                  <span className="font-semibold">[{s.id}]</span> {s.title}{' '}
                  <span className={muted}>
                    · {s.project} · {s.occurred_at ?? 'undated'} · v{s.version} · {s.loc}
                  </span>
                  {s.status === 'superseded' && <Chip className="ml-2 !bg-amber-100 !text-amber-900">superseded</Chip>}
                  {s.flagged && (
                    <span className="ml-2 text-xs text-amber-800 dark:text-amber-300">
                      contains instruction-like text withheld from the AI
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className={`text-xs ${muted}`}>
        {res.generated && res.generation.model
          ? `${res.generation.provider} · ${res.generation.model}`
          : 'no AI text'}{' '}
        · {res.ms.total} ms (retrieval {res.ms.retrieval} ms) · {res.retrieval.mode} · scope: {res.retrieval.scope}
      </p>
    </div>
  )
}

interface Turn {
  label: string
  question: string
  res?: AskResponse
  error?: string
}

export default function Ask({ status, onOpen }: { status: Status | undefined; onOpen: (e: Excerpt) => void }) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [project, setProject] = useState('')
  const [asOf, setAsOf] = useState('')
  const [useGraph, setUseGraph] = useState(false)
  const [hist, setHist] = useState<'auto' | 'on' | 'off'>('auto')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [turns])

  const send = async (question: string, label = question) => {
    const text = question.trim()
    if (!text || busy) return
    const history = turns
      .filter((t) => t.res)
      .slice(-3)
      .map((t) => ({ q: t.question.slice(0, 600), a: t.res!.claims.map((c) => c.text).join(' ').slice(0, 1200) || undefined }))
    setBusy(true)
    setQ('')
    setTurns((t) => [...t, { label, question: text }])
    try {
      const res = await api.ask({
        question: text,
        history,
        project: project || undefined,
        as_of: asOf || undefined,
        include_history: hist === 'auto' ? undefined : hist === 'on',
        use_graph: useGraph,
      })
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, res } : x)))
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: errorMessage(e) } : x)))
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(q)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Ask Echo</h2>
          <p className={`text-sm ${muted}`}>Answers cite the library. If it is not there, Echo says so.</p>
        </div>
        <button type="button" className={btn} onClick={() => setTurns([])} disabled={!turns.length || busy}>
          New conversation
        </button>
      </div>

      <div className={`${panel} grid gap-3 sm:grid-cols-3`}>
        <Field label="Project">
          <select className={input} value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">All projects</option>
            {status?.project_names.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="As of date">
          <input type="date" className={input} value={asOf} onChange={(e) => setAsOf(e.target.value)} />
        </Field>
        <Field label="Include history">
          <select className={input} value={hist} onChange={(e) => setHist(e.target.value as 'auto' | 'on' | 'off')}>
            <option value="auto">Auto (from wording)</option>
            <option value="on">On (superseded versions too)</option>
            <option value="off">Off (current only)</option>
          </select>
        </Field>
        {status?.graph?.enabled && (
          <label className="flex items-center gap-2 text-sm sm:col-span-3">
            <input
              type="checkbox"
              checked={useGraph}
              onChange={(e) => setUseGraph(e.target.checked)}
              className="h-4 w-4 accent-indigo-700"
            />
            Also rank with knowledge graph (experimental)
          </label>
        )}
      </div>

      <div className="space-y-4" aria-live="polite" aria-busy={busy}>
        {turns.length === 0 && (
          <div className={`${panel} text-sm`}>
            <p className="font-medium">Try asking</p>
            <ul className={`mt-1 list-disc pl-5 ${muted}`}>
              <li>Why did Horizon limit retries?</li>
              <li>What happened before that?</li>
            </ul>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[90%] rounded-lg bg-indigo-700 px-3 py-2 text-sm text-white dark:bg-indigo-500">
              {t.label}
            </p>
            <div className={panel}>
              {t.error && <Alert tone="error">{t.error}</Alert>}
              {!t.res && !t.error && (
                <p className="flex items-center gap-2 text-sm">
                  <Spinner /> Searching the library and composing a cited answer…
                </p>
              )}
              {t.res && <AnswerView res={t.res} onOpen={onOpen} onFollow={i === turns.length - 1 ? (f) => void send(f) : undefined} />}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="sticky bottom-0 space-y-2 bg-slate-50 py-3 dark:bg-slate-950">
        <label htmlFor="ask-q" className="sr-only">
          Your question
        </label>
        <div className="flex gap-2">
          <textarea
            id="ask-q"
            rows={2}
            maxLength={600}
            className={input}
            value={q}
            placeholder="Ask about decisions, incidents, lessons…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send(q)
              }
            }}
          />
          <button type="submit" className={btnPrimary} disabled={busy || q.trim().length < 2}>
            {busy ? <Spinner /> : 'Ask'}
          </button>
        </div>
        {project && (
          <button
            type="button"
            className={btn}
            disabled={busy}
            onClick={() => void send(BRIEF_QUESTION, `Project brief: ${project}`)}
          >
            Project brief for {project}
          </button>
        )}
      </form>
    </div>
  )
}
