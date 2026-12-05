import { useEffect, useRef, useState } from 'react'
import {
  api,
  errorMessage,
  type Discovery,
  type DiscoverySource,
  type Insight,
  type VersionDetail,
} from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { Check, Lightbulb, Network as NetworkIcon, Compass, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  Loading,
  OutcomeBadge,
  Spinner,
  citeBtn,
  eyebrow,
  input,
  mono,
  muted,
  useLoad,
} from './ui.tsx'

type Open = (e: Excerpt) => void

const toExcerpt = (s: DiscoverySource): Excerpt => ({
  label: s.label,
  title: s.title,
  project: s.project,
  date: s.occurred_at,
  loc: s.loc,
  text: s.text,
})

const RELATION: Record<string, string> = {
  same_kind_of_problem: 'Same kind of problem',
  same_decision_or_proposal: 'Same decision or proposal',
  same_risk: 'Same risk',
}

function Cites({ ids, sources, onOpen }: { ids: string[]; sources: DiscoverySource[]; onOpen: Open }) {
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
      {ids.map((id) => {
        const s = sources.find((x) => x.label === id)
        return s ? (
          <button
            key={id}
            type="button"
            onClick={() => onOpen(toExcerpt(s))}
            aria-label={`Open source ${id}: ${s.title}`}
            className={citeBtn}
          >
            {id}
          </button>
        ) : (
          <span key={id} className="text-xs">
            {id}
          </span>
        )
      })}
    </span>
  )
}

/** The verbatim excerpt a claim rests on, with its label; absent on cards saved before quotes existed. */
function Quote({ q, label }: { q?: string | null; label: string }) {
  return q ? (
    <blockquote className={`mt-1 border-l-2 border-line-strong pl-2 text-xs ${muted}`}>
      <span className="font-mono">{label}</span> “{q}”
    </blockquote>
  ) : null
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className={eyebrow}>{title}</h4>
      <div className="mt-1 text-sm leading-relaxed">{children}</div>
    </div>
  )
}

function ReviewControl({ id }: { id: string }) {
  const [open, setOpen] = useState<'correct' | 'incorrect' | null>(null)
  const [rel, setRel] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [queued, setQueued] = useState(false)
  const submit = async () => {
    if (!open) return
    setBusy(true)
    setErr('')
    try {
      await api.review(id, open, rel || undefined, reason.trim())
      setQueued(true)
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  if (queued) return <Chip tone="success" icon={Check}>Queued for review</Chip>
  return (
    <div className="w-full space-y-2" role="group" aria-label="Review this card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Review this card:</span>
        {(['correct', 'incorrect'] as const).map((v) => (
          <Button key={v} size="sm" className="aria-pressed:border-primary aria-pressed:bg-info-bg aria-pressed:text-info-fg" aria-pressed={open === v} onClick={() => setOpen(v)}>
            {v === 'correct' ? 'Correct' : 'Incorrect'}
          </Button>
        ))}
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block font-medium">Corrected relation (optional)</span>
            <select className={input} value={rel} onChange={(e) => setRel(e.target.value)}>
              <option value="">Keep as is</option>
              <option value="not_related">Not related</option>
              <option value="same_kind_of_problem">Same kind of problem</option>
              <option value="same_decision_or_proposal">Same decision or proposal</option>
              <option value="same_risk">Same risk</option>
            </select>
          </label>
          <label className="block min-w-48 flex-1">
            <span className="mb-1 block font-medium">Reason (optional)</span>
            <input className={input} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </label>
          <Button variant="primary" loading={busy} onClick={submit}>
            Submit review
          </Button>
        </div>
      )}
      {err && <p className="text-sm text-danger-fg">{err}</p>}
    </div>
  )
}

/** "Apr 2026" from an ISO date; falls back to the raw string. */
const monthYear = (d: string | null) => {
  const t = d ? new Date(`${d.slice(0, 10)}T00:00:00`) : null
  return t && !Number.isNaN(t.getTime()) ? t.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : (d ?? 'undated')
}

function Explained({ ins, c, onOpen }: { ins: Insight; c: Discovery; onOpen: Open }) {
  const src = c.sources
  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-line bg-subtle p-3">
          <Section title={`Now · ${c.new.project}`}>
            {ins.current_problem.text}
            <Cites ids={ins.current_problem.ids} sources={src} onOpen={onOpen} />
            <Quote q={ins.current_problem.quote} label="Quote from new record:" />
          </Section>
        </div>
        <div className="rounded-lg border border-line bg-subtle p-3">
          <Section title={`Then · ${c.old.project}`}>
            {ins.past_problem.text}
            <Cites ids={ins.past_problem.ids} sources={src} onOpen={onOpen} />
            <Quote q={ins.past_problem.quote} label="Quote from older record:" />
          </Section>
        </div>
      </div>
      {ins.tried.length > 0 && (
        <Section title="What was tried">
          <ul className="space-y-2">
            {ins.tried.map((t, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2">
                {t.outcome === 'unclear' ? <Chip tone="neutral">Outcome not stated</Chip> : <OutcomeBadge outcome={t.outcome} />}
                <span className="min-w-0 flex-1 basis-60">
                  {t.action}
                  <Cites ids={t.ids} sources={src} onOpen={onOpen} />
                  <Quote q={t.quote} label="Quote:" />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Why it is relevant">
        {ins.why_relevant.text}
        <Cites ids={ins.why_relevant.ids} sources={src} onOpen={onOpen} />
        <Quote q={ins.why_relevant.c_quote} label="New record:" />
        <Quote q={ins.why_relevant.h_quote} label="Older record:" />
      </Section>
      {(ins.differences || ins.suggestion) && (
        <div className="space-y-3 rounded-lg border border-dashed border-line-strong bg-info-bg/50 p-3 text-sm">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-info-fg uppercase">
            <Lightbulb size={14} aria-hidden="true" /> Hypotheses to check, not established facts
          </p>
          {ins.differences && <Section title="What may differ">{ins.differences}</Section>}
          {ins.suggestion && <Section title="Suggested check — investigate, not an instruction">{ins.suggestion}</Section>}
        </div>
      )}
    </div>
  )
}

function Evidence({ c, onOpen }: { c: Discovery; onOpen: Open }) {
  return (
    <div className="mt-4 space-y-3">
      {c.signals.matched.length > 0 && (
        <Section title="Matched passages">
          <ul className="space-y-2">
            {c.signals.matched.map((m, i) => (
              <li key={i} className="grid gap-2 md:grid-cols-2">
                <blockquote className="border-l-2 border-line-strong pl-3">
                  <span className={`text-xs ${muted}`}>New: </span>
                  {m.new_sentence}
                </blockquote>
                <blockquote className="border-l-2 border-line-strong pl-3">
                  <span className={`text-xs ${muted}`}>
                    Older (<span className="font-mono">{Math.round(m.similarity * 100)}%</span>
                    {c.signals.lexical_method ? ' term match' : ' similar'}):{' '}
                  </span>
                  {m.old_sentence}
                </blockquote>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!c.insight && (
        <div role="note">
          <Banner tone="warn">
            <strong>Possible match only — not verified by AI.</strong>{' '}
            {c.signals.mode?.startsWith('lexical')
              ? 'Found by shared words, which can point at the wrong record. Read both excerpts before relying on it.'
              : 'The AI explanation is unavailable; check the excerpts yourself.'}
          </Banner>
        </div>
      )}
      {!c.insight && (
        <Section title="Retrieved excerpts">
          <ul className="flex flex-wrap gap-2">
            {c.sources.map((s) => (
              <li key={s.label}>
                <Button size="sm" onClick={() => onOpen(toExcerpt(s))} title={s.title} aria-label={`${s.label} · ${s.title} · ${s.loc}`}>
                  {s.label} · {s.loc}
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}

const FB: [string, 'useful' | 'not_useful' | 'dismissed', typeof Check][] = [
  ['Useful', 'useful', ThumbsUp],
  ['Not useful', 'not_useful', ThumbsDown],
  ['Dismiss', 'dismissed', X],
]

export function DiscoveryCard({
  card,
  admin,
  onOpen,
  onDismissed,
  suppressed = false,
}: {
  card: Discovery
  admin: boolean
  onOpen: Open
  onDismissed?: (id: string) => void
  suppressed?: boolean
}) {
  const [fb, setFb] = useState(card.feedback)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ins = card.insight
  const headline = ins?.headline || card.old.title
  const thr = card.signals.threshold
  const cosine = card.signals.cosine !== null
  const threshold = thr ? (cosine ? thr.cosine : thr.lexical) : undefined
  const suppression = card.status === 'rejected' ? card.mode
    : card.status === 'superseded' ? 'superseded by a later scan' : 'dismissed by a user'

  const send = async (value: 'useful' | 'not_useful' | 'dismissed') => {
    setBusy(true)
    setErr('')
    try {
      await api.feedback(card.id, value)
      setFb(value)
      if (value === 'dismissed') onDismissed?.(card.id)
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card as="div" className={suppressed ? 'border-dashed opacity-80' : ''}>
      <article aria-label={headline}>
        {suppressed && (
          <p className={`mb-2 ${eyebrow}`}>
            Suppressed · {suppression}
          </p>
        )}
        <h3 className="text-lg leading-snug font-semibold break-words">{headline}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className={`text-sm ${muted}`}>
            <span className="font-medium text-fg">{card.old.project}</span> · {monthYear(card.old.occurred_at)}
            {card.gap_days !== undefined ? ` · ${card.gap_days} days earlier` : ''}
          </p>
          {ins && <Chip tone="info">{RELATION[ins.relation] ?? ins.relation}</Chip>}
          {card.stale && <Chip tone="warning">Stale: the older record has a newer version since this card was made</Chip>}
          {card.signals.memory_recalled && <Chip tone="info">Recalled via compiled memory</Chip>}
        </div>
        {card.signals.graph_rescued ? (
          <div className="mt-3">
            <Banner tone="info">
              <span className="inline-flex items-center gap-1 font-semibold">
                <NetworkIcon size={14} aria-hidden="true" /> Found via knowledge graph
              </span>
              {card.signals.graph_entities?.length ? ` · shared entities: ${card.signals.graph_entities.join(', ')}` : ''}
              {thr?.cosine_with_graph !== undefined &&
                ` · score ${card.score.toFixed(2)} ≥ graph threshold ${thr.cosine_with_graph.toFixed(2)}`}
            </Banner>
          </div>
        ) : (
          card.signals.graph_rank != null && (
            <p className={`mt-2 text-xs ${muted}`}>also ranked #{card.signals.graph_rank} by the knowledge graph</p>
          )
        )}
        {ins && <Explained ins={ins} c={card} onOpen={onOpen} />}
        <Evidence c={card} onOpen={onOpen} />
        <div className={`mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 ${muted}`}>
          <p className={`${mono} text-xs`}>
            {card.mode} · score {card.score.toFixed(2)}
            {threshold !== undefined && ` ${card.score >= threshold ? '≥' : '<'} threshold ${threshold.toFixed(2)}`}
            {card.signals.mode ? ` · ${card.signals.mode}` : ''}
            {card.signals.policy ? ` · judge policy ${card.signals.policy.id}` : ''}
          </p>
          {admin && !suppressed && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Feedback">
              {FB.map(([label, value, Icon]) => (
                <Button
                  key={value}
                  size="sm"
                  className="aria-pressed:border-primary aria-pressed:bg-info-bg aria-pressed:text-info-fg"
                  aria-pressed={fb === value}
                  disabled={busy}
                  onClick={() => send(value)}
                >
                  <Icon size={14} aria-hidden="true" /> {label}
                </Button>
              ))}
            </div>
          )}
        </div>
        {err && <p className="mt-2 text-sm text-danger-fg">{err}</p>}
        {admin && !suppressed && (
          <div className={`mt-3 text-xs ${muted}`}>
            <ReviewControl id={card.id} />
          </div>
        )}
      </article>
    </Card>
  )
}

/** Cards from the feed (or one version) with a toggle that also reveals what Echo chose not to show. */
export function DiscoveryPanel({
  version,
  admin,
  onOpen,
  refreshKey = 0,
  heading,
}: {
  version?: string
  admin: boolean
  onOpen: Open
  refreshKey?: number
  heading?: string
}) {
  const [hidden, setHidden] = useState(false)
  const [gone, setGone] = useState<string[]>([])
  const { data, error, loading } = useLoad(() => api.discoveries(hidden, version), [hidden, version, refreshKey])
  const isSup = (d: Discovery) => d.status !== 'shown' || d.feedback === 'dismissed'
  const shown = (data ?? []).filter((d) => !isSup(d) && !gone.includes(d.id))
  const sup = (data ?? []).filter(isSup)

  return (
    <section className="space-y-4" aria-busy={loading} aria-label="Discoveries">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-0">
        {heading && <h2 className="text-xl font-bold tracking-tight">{heading}</h2>}
        <label className="flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-muted">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="h-4 w-4 accent-primary" />
          Show suppressed matches
        </label>
      </div>
      {error && <Banner tone="error">{error}</Banner>}
      <div aria-live="polite">
        {loading && !data && <Loading label="Loading discoveries…" />}
        {data && shown.length === 0 && (
          <EmptyState icon={Compass} title="No matches to show yet">
            {admin ? 'Add a project update, incident, or decision to look for earlier matches.' : 'Matches appear here as new activity is scanned.'}
          </EmptyState>
        )}
      </div>
      {shown.map((d) => (
        <DiscoveryCard key={d.id} card={d} admin={admin} onOpen={onOpen} onDismissed={(id) => setGone((g) => [...g, id])} />
      ))}
      {hidden && sup.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">Suppressed candidates ({sup.length})</h3>
          {sup.map((d) => (
            <DiscoveryCard key={d.id} card={d} admin={false} onOpen={onOpen} suppressed />
          ))}
        </div>
      )}
      {hidden && data && sup.length === 0 && <p className={`text-sm ${muted}`}>No suppressed candidates.</p>}
    </section>
  )
}

const STEPS = ['Saved', 'Indexing', 'Scanning older projects', 'Done'] as const

/** Saved → Indexing → Scanning → Done, with a progress line. `at` is the active step index (STEPS.length = all done). */
function Stepper({ at }: { at: number }) {
  return (
    <div>
      <div className="h-1 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
        <div className="h-full rounded-full bg-linear-to-r from-secondary-strong to-primary transition-[width] duration-300 ease-out" style={{ width: `${(Math.min(at, STEPS.length - 1) / (STEPS.length - 1)) * 100}%` }} />
      </div>
      <ol className="mt-2 grid grid-cols-2 gap-1 text-xs sm:grid-cols-4">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === at ? 'step' : undefined} className={`flex items-center gap-1.5 ${i <= at ? 'font-semibold text-fg' : muted}`}>
            {i < at || at >= STEPS.length - 1 ? <Check size={14} aria-hidden="true" className="text-success-fg" /> : i === at ? <Spinner /> : <span className="h-3.5 w-3.5 rounded-full border border-line-strong" aria-hidden="true" />}
            {label}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Polls a freshly added version until background discovery finishes, then shows its cards. */
export function ScanProgress({
  vid,
  admin,
  onOpen,
  onChanged,
}: {
  vid: string
  admin: boolean
  onOpen: Open
  onChanged?: () => void
}) {
  const [v, setV] = useState<VersionDetail | null>(null)
  const [err, setErr] = useState('')
  const changed = useRef(onChanged)
  useEffect(() => {
    changed.current = onChanged
  })
  useEffect(() => {
    let live = true
    let timer = 0
    const t0 = Date.now()
    const tick = async () => {
      try {
        const d = await api.version(vid)
        if (!live) return
        setV(d)
        if (['done', 'failed', 'skipped'].includes(d.discovery_status)) {
          changed.current?.()
          return
        }
        if (Date.now() - t0 > 300_000) {
          setErr('Still working in the background. Check back in a moment.')
          return
        }
      } catch (e) {
        if (live) setErr(errorMessage(e))
        return
      }
      timer = window.setTimeout(tick, 2000)
    }
    void tick()
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [vid])

  const st = v?.discovery_status
  const working = !err && (!v || st === 'pending' || st === 'running')
  return (
    <div className="space-y-3" aria-live="polite">
      {err && <Banner tone="warn">{err}</Banner>}
      {working && (
        <div className="space-y-2">
          <Stepper at={v?.embed_status === 'pending' ? 1 : v ? 2 : 0} />
          <p className={`text-sm ${muted}`}>
            {v?.embed_status === 'pending' ? 'Indexing the new text…' : 'Scanning older projects for related knowledge…'}
          </p>
        </div>
      )}
      {st === 'skipped' && <p className={`text-sm ${muted}`}>Saved. Discovery was not run for this version.</p>}
      {st === 'failed' && <Banner tone="error">{v?.discovery_note ?? 'Discovery failed.'}</Banner>}
      {st === 'done' && (
        <>
          <Stepper at={STEPS.length} />
          <Banner tone={v!.discoveries.length ? 'ok' : 'neutral'}>{v!.discovery_note}</Banner>
          {v!.discoveries.map((d) => (
            <DiscoveryCard key={d.id} card={d} admin={admin} onOpen={onOpen} />
          ))}
        </>
      )}
    </div>
  )
}
