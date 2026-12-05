import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage, type AskBody, type AskResponse, type AskSource, type Claim, type Status } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { ArrowUpRight, ChevronDown, MessageSquare, RotateCcw, SendHorizontal, SlidersHorizontal } from 'lucide-react'
import { Banner, Button, Card, Chip, Field, Loading, citeBtn, focusRing, input, mono, muted } from './ui.tsx'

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
  if (!s) return <span className="font-mono text-xs">[{id}]</span>
  return (
    <button
      type="button"
      onClick={() => onOpen(srcExcerpt(s, claim?.quote_verified ? claim.support_excerpt : null))}
      aria-label={`Open source ${id}: ${s.title}`}
      className={citeBtn}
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
      {res.status === 'conflicting' && <Banner tone="warn">Sources disagree or changed over time.</Banner>}
      {res.status === 'insufficient' && <Banner tone="neutral">Not in the library. Echo will not guess.</Banner>}
      {searchOnly && <Banner tone="info">Search results only. AI unavailable or answer not established.</Banner>}
      {res.claims.length > 0 && (
        <ul className="space-y-3">
          {res.claims.map((c, i) => (
            <li key={i} className="rounded-lg border border-line bg-subtle/60 p-3 text-sm leading-relaxed">
              {c.text}{' '}
              <span className="inline-flex flex-wrap gap-1 align-middle">
                {c.evidence_ids.map((id) => (
                  <SourceBadge key={id} id={id} res={res} claim={c} onOpen={onOpen} />
                ))}
              </span>
              {c.support_excerpt ? (
                <p className={`mt-1.5 border-l-2 border-success-fg pl-2 text-xs ${muted}`}>Verified quote: “{c.support_excerpt}”</p>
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
            <Button key={f} size="sm" className="!rounded-full" onClick={() => onFollow(f)}>
              {f}
            </Button>
          ))}
        </div>
      )}
      {res.graph && (res.graph.entities.length > 0 || res.graph.relations.length > 0) && (
        <details className="group rounded-lg border border-line text-sm">
          <summary className="flex min-h-11 items-center justify-between px-3 font-medium lg:min-h-9">
            Knowledge graph context <ChevronDown size={16} aria-hidden="true" className="transition-transform duration-150 group-open:rotate-180" />
          </summary>
          <div className="space-y-2 border-t border-line p-3">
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
        <details open={searchOnly} className="group rounded-lg border border-line text-sm">
          <summary className="flex min-h-11 items-center justify-between px-3 font-medium lg:min-h-9">
            Retrieved sources ({res.sources.length}) <ChevronDown size={16} aria-hidden="true" className="transition-transform duration-150 group-open:rotate-180" />
          </summary>
          <ul className="space-y-2 border-t border-line p-3">
            {res.sources.map((s) => (
              <li key={s.id} className="rounded-md border border-line p-2 transition-colors duration-150 hover:bg-subtle">
                <button
                  type="button"
                  className="w-full cursor-pointer rounded text-left"
                  onClick={() => onOpen(srcExcerpt(s))}
                >
                  <span className="font-mono font-semibold">[{s.id}]</span> {s.title}{' '}
                  <span className={muted}>
                    · {s.project} · {s.occurred_at ?? 'undated'} · v{s.version} · {s.loc}
                  </span>
                  {s.status === 'superseded' && <Chip tone="warning" className="ml-2 ">superseded</Chip>}
                  {s.flagged && (
                    <span className="ml-2 text-xs font-medium text-warning-fg">
                      contains instruction-like text withheld from the AI
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className={`text-xs ${muted}`}>
        <summary className="w-fit rounded py-1 font-medium">Search details</summary>
        <p className={`mt-1 ${mono}`}>
          {res.retrieval.scope} · {res.retrieval.mode} · {res.ms.total} ms
          {res.generated && res.generation.model && ` · ${res.generation.provider} · ${res.generation.model}`}
        </p>
      </details>
    </div>
  )
}

const STARTERS = [
  ['Investigate an incident', 'What did Horizon try during the April incident, and what did they decide about retries?'],
  ['Compare a decision over time', 'How often does Atlas send written status reports now, and what was it originally?'],
  ['Find an approval', 'Who approved the Atlas analyst laptops?'],
] as const

interface Turn {
  label: string
  request: AskBody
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
  const scope = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: 'nearest' })
  }, [turns])

  const run = async (request: AskBody, index: number) => {
    setBusy(true)
    setTurns((previous) => previous.map((turn, i) => i === index ? { ...turn, error: undefined } : turn))
    try {
      const res = await api.ask(request)
      setTurns((previous) => previous.map((turn, i) => i === index ? { ...turn, res } : turn))
    } catch (e) {
      setTurns((previous) => previous.map((turn, i) => i === index ? { ...turn, error: errorMessage(e) } : turn))
    } finally {
      setBusy(false)
    }
  }
  const send = (question: string, label = question) => {
    const text = question.trim()
    if (text.length < 2 || busy) return
    if (scope.current) scope.current.open = false
    const history = turns
      .filter((t) => t.res)
      .slice(-3)
      .map((t) => ({ q: t.request.question, a: t.res!.claims.map((c) => c.text).join(' ').slice(0, 1200) || undefined }))
    const request = {
      question: text.slice(0, 600),
      history,
      project: project || undefined,
      as_of: asOf || undefined,
      include_history: hist === 'auto' ? undefined : hist === 'on',
      use_graph: useGraph,
    }
    setQ('')
    setTurns((t) => [...t, { label, request }])
    void run(request, turns.length)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(q)
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Ask across your library and open the sources behind each answer.</p>
        {turns.length > 0 && (
          <Button variant="ghost" onClick={() => setTurns([])} disabled={busy}>
            <RotateCcw size={16} aria-hidden="true" /> New conversation
          </Button>
        )}
      </div>

      <details ref={scope} className="group rounded-xl border border-line bg-surface">
        <summary className="flex min-h-12 list-none items-center gap-2.5 px-3 py-2 text-sm font-semibold sm:px-4">
          <SlidersHorizontal size={17} aria-hidden="true" className="shrink-0 text-accent" />
          <span className="shrink-0">Search scope</span>
          <span className="min-w-0 truncate font-normal text-muted group-open:hidden">
            {project || 'All projects'}{asOf ? ` · as of ${asOf}` : hist === 'on' ? ' · includes history' : hist === 'off' ? ' · current only' : ''}
          </span>
          <ChevronDown size={17} className="ml-auto shrink-0 text-muted group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-3 sm:p-4">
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
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-3">
            <input
              type="checkbox"
              checked={useGraph}
              onChange={(e) => setUseGraph(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Also rank with knowledge graph (experimental)
          </label>
        )}
        </div>
      </details>

      {turns.length === 0 && (
        <section aria-labelledby="ask-starters" className="rounded-2xl border border-line bg-surface p-5 sm:p-7">
          <div className="mb-4 inline-flex rounded-xl bg-info-bg p-2.5 text-info-fg"><MessageSquare size={20} aria-hidden="true" /></div>
          <h2 id="ask-starters" className="text-xl font-bold tracking-tight sm:text-2xl">What would you like to know?</h2>
          <div className="mt-4 grid gap-2.5 md:grid-cols-3">
            {STARTERS.map(([label, question]) => (
              <button key={label} type="button" onClick={() => send(question)} aria-label={`${label}. ${question}`} title={question}
                className={`flex min-h-12 items-center justify-between gap-2 rounded-lg border border-line bg-subtle/55 px-3.5 py-2 text-left text-sm font-semibold hover:border-accent/40 hover:bg-info-bg ${focusRing}`}>
                {label} <ArrowUpRight size={16} className="shrink-0 text-accent" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="space-y-4" aria-live="polite">
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[90%] rounded-xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-on-primary">
              {t.label}
            </p>
            <Card as="div">
              {t.error && (
                <div className="space-y-2">
                  <Banner tone="error">{t.error}</Banner>
                  {i === turns.length - 1 && <Button size="sm" disabled={busy} onClick={() => void run(t.request, i)}>Retry question</Button>}
                </div>
              )}
              {!t.res && !t.error && <Loading label="Searching the library and composing a cited answer…" />}
              {t.res && <AnswerView res={t.res} onOpen={onOpen} onFollow={i === turns.length - 1 ? (f) => void send(f) : undefined} />}
            </Card>
          </div>
        ))}
        <div ref={end} className="scroll-mb-40" />
      </div>

      <form onSubmit={submit} className="sticky bottom-0 space-y-2 rounded-xl border border-line bg-surface/95 p-3 shadow-sm backdrop-blur sm:p-4">
        <label htmlFor="ask-q" className="sr-only">
          Your question
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id="ask-q"
            rows={2}
            maxLength={600}
            className={input}
            value={q}
            placeholder="Ask about decisions, incidents, lessons…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(q)
              }
            }}
          />
          <Button type="submit" variant="primary" className="shrink-0" loading={busy} disabled={q.trim().length < 2}>
            {!busy && <SendHorizontal size={16} aria-hidden="true" />} Ask
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line</span>
          {project && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => send(BRIEF_QUESTION, `Project brief: ${project}`)}>
              Project brief for {project}
            </Button>
          )}
          {q.length > 0 && <span className="ml-auto tabular-nums">{q.length}/600</span>}
        </div>
      </form>
    </div>
  )
}
