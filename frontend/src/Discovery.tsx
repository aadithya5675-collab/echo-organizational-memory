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
import { Alert, Chip, Spinner, btn, btnPrimary, input, muted, panel, useLoad } from './ui.tsx'

type Open = (e: Excerpt) => void

const toExcerpt = (s: DiscoverySource): Excerpt => ({
  label: s.label,
  title: s.title,
  project: s.project,
  date: s.occurred_at,
  loc: s.loc,
  text: s.text,
})

const OUTCOME: Record<string, string> = {
  failed: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  worked: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  partial: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  unclear: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
}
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
            className="rounded bg-indigo-100 px-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-200 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:bg-indigo-950 dark:text-indigo-200 dark:hover:bg-indigo-900"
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{title}</h4>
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
  if (queued) return <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300" role="status">Queued for review</p>
  return (
    <div className="w-full space-y-2" role="group" aria-label="Review this card">
      <div className="flex items-center gap-2">
        <span className="font-medium">Review:</span>
        {(['correct', 'incorrect'] as const).map((v) => (
          <button key={v} type="button" className={btn} aria-pressed={open === v} onClick={() => setOpen(v)}>
            {v === 'correct' ? 'Correct' : 'Incorrect'}
          </button>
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
          <button type="button" className={btnPrimary} disabled={busy} onClick={submit}>
            Submit review
          </button>
        </div>
      )}
      {err && <p className="text-sm text-red-700 dark:text-red-300">{err}</p>}
    </div>
  )
}

function Explained({ ins, c, onOpen }: { ins: Insight; c: Discovery; onOpen: Open }) {
  const src = c.sources
  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Section title={`Now · ${c.new.project}`}>
          {ins.current_problem.text}
          <Cites ids={ins.current_problem.ids} sources={src} onOpen={onOpen} />
        </Section>
        <Section title={`Then · ${c.old.project}`}>
          {ins.past_problem.text}
          <Cites ids={ins.past_problem.ids} sources={src} onOpen={onOpen} />
        </Section>
      </div>
      {ins.tried.length > 0 && (
        <Section title="What was tried">
          <ul className="space-y-1.5">
            {ins.tried.map((t, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${OUTCOME[t.outcome]}`}>
                  {t.outcome}
                </span>
                <span>
                  {t.action}
                  <Cites ids={t.ids} sources={src} onOpen={onOpen} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Why it is relevant">
        {ins.why_relevant.text}
        <Cites ids={ins.why_relevant.ids} sources={src} onOpen={onOpen} />
      </Section>
      {ins.differences && <Section title="What may differ">{ins.differences}</Section>}
      {ins.suggestion && (
        <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3 text-sm dark:border-indigo-900 dark:bg-indigo-950">
          <p className="text-xs font-semibold tracking-wide text-indigo-800 uppercase dark:text-indigo-300">
            Suggested check — investigate, not an instruction
          </p>
          <p className="mt-1">{ins.suggestion}</p>
        </div>
      )}
    </div>
  )
}

function Evidence({ c, onOpen }: { c: Discovery; onOpen: Open }) {
  return (
    <div className="mt-3 space-y-3">
      {c.signals.matched.length > 0 && (
        <Section title="Matched passages">
          <ul className="space-y-2">
            {c.signals.matched.map((m, i) => (
              <li key={i} className="grid gap-2 md:grid-cols-2">
                <blockquote className="border-l-2 border-slate-300 pl-3 dark:border-slate-600">
                  <span className={`text-xs ${muted}`}>New: </span>
                  {m.new_sentence}
                </blockquote>
                <blockquote className="border-l-2 border-slate-300 pl-3 dark:border-slate-600">
                  <span className={`text-xs ${muted}`}>Older ({Math.round(m.similarity * 100)}% similar): </span>
                  {m.old_sentence}
                </blockquote>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!c.insight && (
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
          <strong>Possible match only — not verified by AI.</strong>{' '}
          {c.signals.mode?.startsWith('lexical')
            ? 'Found by shared words, which can point at the wrong record. Read both excerpts before relying on it.'
            : 'The AI explanation is unavailable; check the excerpts yourself.'}
        </p>
      )}
      {!c.insight && (
        <Section title="Retrieved excerpts">
          <ul className="flex flex-wrap gap-2">
            {c.sources.map((s) => (
              <li key={s.label}>
                <button type="button" className={btn} onClick={() => onOpen(toExcerpt(s))}>
                  {s.label} · {s.title} · {s.loc}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}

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
  const thr = card.signals.threshold
  const cosine = card.signals.cosine !== null
  const threshold = thr ? (cosine ? thr.cosine : thr.lexical) : undefined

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
  const FB: [string, 'useful' | 'not_useful' | 'dismissed'][] = [
    ['Useful', 'useful'],
    ['Not useful', 'not_useful'],
    ['Dismiss', 'dismissed'],
  ]

  return (
    <article
      className={`${panel} ${suppressed ? 'border-dashed opacity-75' : ''}`}
      aria-label={ins?.headline ?? `Related record from ${card.old.project}`}
    >
      {suppressed && (
        <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          Suppressed — not shown to users · {card.status === 'rejected' ? card.mode : 'dismissed by a user'}
        </p>
      )}
      <h3 className="text-base font-semibold">{ins?.headline || `Related record from ${card.old.project}`}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Chip>
          {card.old.project} · {card.old.occurred_at ?? 'undated'}
          {card.gap_days !== undefined ? ` · ${card.gap_days} days earlier` : ''}
        </Chip>
        {ins && <Chip className="!bg-indigo-100 !text-indigo-900">{RELATION[ins.relation] ?? ins.relation}</Chip>}
        {card.stale && (
          <Chip className="!bg-amber-100 !text-amber-900">
            Stale: the older record has a newer version since this card was made
          </Chip>
        )}
      </div>
      {card.signals.graph_rescued ? (
        <p className="mt-2 rounded-md border border-violet-300 bg-violet-50 px-3 py-2 text-sm text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-100">
          <span className="font-semibold">Found via knowledge graph</span>
          {card.signals.graph_entities?.length ? ` · shared entities: ${card.signals.graph_entities.join(', ')}` : ''}
          {thr?.cosine_with_graph !== undefined &&
            ` · score ${card.score.toFixed(2)} ≥ graph threshold ${thr.cosine_with_graph.toFixed(2)}`}
        </p>
      ) : (
        card.signals.graph_rank != null && (
          <p className={`mt-2 text-xs ${muted}`}>also ranked #{card.signals.graph_rank} by the knowledge graph</p>
        )
      )}
      {(card.signals.memory_recalled || card.signals.policy) && (
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {card.signals.memory_recalled && <Chip className="!bg-violet-100 !text-violet-900">Recalled via compiled memory</Chip>}
          {card.signals.policy && <Chip>Judge policy: {card.signals.policy.id}</Chip>}
        </div>
      )}
      {ins && <Explained ins={ins} c={card} onOpen={onOpen} />}
      <Evidence c={card} onOpen={onOpen} />
      <div className={`mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800 ${muted}`}>
        <p>
          {card.mode} · score {card.score.toFixed(2)}
          {threshold !== undefined && ` ${card.score >= threshold ? '≥' : '<'} threshold ${threshold.toFixed(2)}`}
          {card.signals.mode ? ` · ${card.signals.mode}` : ''}
        </p>
        {admin && !suppressed && (
          <div className="flex gap-2" role="group" aria-label="Feedback">
            {FB.map(([label, value]) => (
              <button
                key={value}
                type="button"
                className={btn}
                aria-pressed={fb === value}
                disabled={busy}
                onClick={() => send(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {err && <p className="mt-2 text-sm text-red-700 dark:text-red-300">{err}</p>}
      {admin && !suppressed && (
        <div className={`mt-3 text-xs ${muted}`}>
          <ReviewControl id={card.id} />
        </div>
      )}
    </article>
  )
}

/** Cards from the feed (or one version) with a toggle that also reveals what Echo chose not to show. */
export function DiscoveryPanel({
  version,
  admin,
  onOpen,
  refreshKey = 0,
}: {
  version?: string
  admin: boolean
  onOpen: Open
  refreshKey?: number
}) {
  const [hidden, setHidden] = useState(false)
  const [gone, setGone] = useState<string[]>([])
  const { data, error, loading } = useLoad(() => api.discoveries(hidden, version), [hidden, version, refreshKey])
  const isSup = (d: Discovery) => d.status !== 'shown' || d.feedback === 'dismissed'
  const shown = (data ?? []).filter((d) => !isSup(d) && !gone.includes(d.id))
  const sup = (data ?? []).filter(isSup)

  return (
    <section className="space-y-4" aria-busy={loading}>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={hidden}
          onChange={(e) => setHidden(e.target.checked)}
          className="h-4 w-4 accent-indigo-700"
        />
        Show suppressed candidates
        <span className={`text-xs ${muted}`}>(what Echo judged too weak or unrelated to show)</span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <div aria-live="polite">
        {loading && !data && (
          <p className={`flex items-center gap-2 text-sm ${muted}`}>
            <Spinner /> Loading discoveries…
          </p>
        )}
        {data && shown.length === 0 && (
          <div className={`${panel} text-sm`}>
            <p className="font-medium">No rediscovered knowledge yet.</p>
            <p className={`mt-1 ${muted}`}>
              Echo scans older projects whenever new knowledge is added. “No sufficiently supported connection” is a
              valid outcome: Echo stays silent rather than guess.
            </p>
          </div>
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
  return (
    <div className="space-y-3" aria-live="polite">
      {err && <Alert tone="warn">{err}</Alert>}
      {!err && (!v || st === 'pending' || st === 'running') && (
        <p className="flex items-center gap-2 text-sm">
          <Spinner />
          {v?.embed_status === 'pending'
            ? 'Indexing the new text…'
            : 'Scanning older projects for related knowledge…'}
        </p>
      )}
      {st === 'skipped' && <p className={`text-sm ${muted}`}>Saved. Discovery was not run for this version.</p>}
      {st === 'failed' && <Alert tone="error">{v?.discovery_note ?? 'Discovery failed.'}</Alert>}
      {st === 'done' && (
        <>
          <Alert tone={v!.discoveries.length ? 'ok' : 'neutral'}>{v!.discovery_note}</Alert>
          {v!.discoveries.map((d) => (
            <DiscoveryCard key={d.id} card={d} admin={admin} onOpen={onOpen} />
          ))}
        </>
      )}
    </div>
  )
}
