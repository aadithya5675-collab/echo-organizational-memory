import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage, type AskResponse, type AskSource, type Claim, type Status } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { ChevronDown, MessageSquare, RotateCcw, SendHorizontal } from 'lucide-react'
import { Banner, Button, Card, Chip, EmptyState, Field, Loading, PageIntro, citeBtn, input, mono, muted } from './ui.tsx'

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
      <p className={`${mono} text-xs ${muted}`}>
        {res.generated && res.generation.model
          ? `${res.generation.provider} · ${res.generation.model}`
          : 'no AI text'}{' '}
        · {res.ms.total} ms (retrieval {res.ms.retrieval} ms) · {res.retrieval.mode} · scope: {res.retrieval.scope}
      </p>
    </div>
  )
}

const STARTERS = [
  'What did Horizon try during the April incident, and what did they decide about retries?',
  'How often does Atlas send written status reports now, and what was it originally?',
  'Who approved the Atlas analyst laptops?',
]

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageIntro>Answers cite the library. If it is not there, Echo says so.</PageIntro>
        <Button onClick={() => setTurns([])} disabled={!turns.length || busy}>
          <RotateCcw size={16} aria-hidden="true" /> New conversation
        </Button>
      </div>

      <Card aria-label="Question scope" className="grid gap-3 sm:grid-cols-3">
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
      </Card>

      <div className="space-y-4" aria-live="polite" aria-busy={busy}>
        {turns.length === 0 && (
          <EmptyState icon={MessageSquare} title="Ask about decisions, incidents or lessons">
            <p>Try one of these, or type your own question below.</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {STARTERS.map((x) => (
                <Button key={x} size="sm" className="!rounded-full" disabled={busy} onClick={() => void send(x)}>
                  {x}
                </Button>
              ))}
            </div>
          </EmptyState>
        )}
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[90%] rounded-xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-on-primary">
              {t.label}
            </p>
            <Card as="div">
              {t.error && <Banner tone="error">{t.error}</Banner>}
              {!t.res && !t.error && <Loading label="Searching the library and composing a cited answer…" />}
              {t.res && <AnswerView res={t.res} onOpen={onOpen} onFollow={i === turns.length - 1 ? (f) => void send(f) : undefined} />}
            </Card>
          </div>
        ))}
        <div ref={end} className="scroll-mb-40" />
      </div>

      <form onSubmit={submit} className="sticky bottom-0 -mx-4 space-y-2 border-t border-line bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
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
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send(q)
              }
            }}
          />
          <Button type="submit" variant="primary" className="shrink-0" loading={busy} disabled={q.trim().length < 2}>
            {!busy && <SendHorizontal size={16} aria-hidden="true" />} Ask
          </Button>
        </div>
        {project && (
          <Button size="sm" disabled={busy} onClick={() => void send(BRIEF_QUESTION, `Project brief: ${project}`)}>
            Project brief for {project}
          </Button>
        )}
      </form>
    </div>
  )
}
