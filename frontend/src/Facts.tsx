import { useState, type FormEvent } from 'react'
import { api, type Fact, type Status } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { SourceLinks } from './SourceLinks.tsx'
import { Alert, Chip, Field, Spinner, btnPrimary, input, muted, panel, useLoad } from './ui.tsx'

const day = (s: string | null) => (s ? s.slice(0, 10) : '?')
const ended = (f: Fact) => f.invalid_at ?? f.expired_at

function FactCard({ f, onOpen, struck }: { f: Fact; onOpen: (e: Excerpt) => void; struck?: boolean }) {
  const end = ended(f)
  return (
    <div className="space-y-1.5 text-sm">
      <p className={`leading-relaxed ${struck ? 'line-through opacity-70' : ''}`}>{f.fact}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip>
          valid {day(f.valid_at)} → {end ? day(end) : 'now'}
        </Chip>
        <Chip className={f.status === 'valid' ? '!bg-emerald-100 !text-emerald-900' : '!bg-slate-200 !text-slate-800'}>{f.status}</Chip>
      </div>
      <SourceLinks ids={f.source_versions} onOpen={onOpen} />
    </div>
  )
}

export default function Facts({ status, onOpen }: { status: Status | undefined; onOpen: (e: Excerpt) => void }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [project, setProject] = useState('')
  const changes = useLoad(api.factChanges, [])
  const facts = useLoad(() => api.facts(term || undefined, project || undefined), [term, project])
  const off = changes.data && !changes.data.enabled
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTerm(q.trim())
  }
  const fs = status?.facts
  const building = facts.data?.enabled && facts.data.facts.length === 0 && !term

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Fact memory</h2>
        <p className={`text-sm ${muted}`}>What the documents say is true, and when that stopped being true.</p>
      </div>
      <Alert tone="warn">Facts are extracted by AI from the documents — check the cited source before relying on them.</Alert>
      {off && (
        <Alert tone="neutral">
          Fact memory is off on this deployment (local AI only){changes.data?.reason ? ` — ${changes.data.reason}` : ''}
        </Alert>
      )}
      {(changes.error || facts.error) && <Alert tone="error">{changes.error ?? facts.error}</Alert>}
      {building && (
        <Alert tone="info">
          <span aria-live="polite" className="flex items-center gap-2">
            <Spinner /> No facts yet — extraction runs in the background ({fs?.episodes ?? 0} of {status?.versions ?? '?'} versions
            processed).
          </span>
          {fs?.last_error && <span className="mt-1 block text-xs">Last error: {fs.last_error}</span>}
        </Alert>
      )}

      {!off && (
        <section aria-label="What changed" className="space-y-3">
          <h3 className="text-base font-semibold">What changed</h3>
          {changes.data?.changes.length === 0 && <p className={`text-sm ${muted}`}>No changed or conflicting facts found.</p>}
          {changes.data?.changes.map((c, i) =>
            c.kind === 'invalidated' ? (
              <div key={i} className={`${panel} grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-start`}>
                <div>
                  <p className={`mb-1 text-xs ${muted}`}>
                    valid from {day(c.old.valid_at)} → invalidated on {day(ended(c.old))}
                  </p>
                  <FactCard f={c.old} onOpen={onOpen} struck />
                </div>
                <span aria-hidden="true" className="hidden self-center text-xl md:block">→</span>
                <div>
                  {c.new ? <FactCard f={c.new} onOpen={onOpen} /> : <p className={`text-sm ${muted}`}>No replacement fact found.</p>}
                </div>
              </div>
            ) : (
              <div key={i} className={panel}>
                <Chip className="mb-2 !bg-amber-100 !text-amber-900">needs review</Chip>
                <div className="grid gap-3 md:grid-cols-2">
                  {c.facts.map((f) => (
                    <FactCard key={f.id} f={f} onOpen={onOpen} />
                  ))}
                </div>
              </div>
            ),
          )}
        </section>
      )}

      {!off && (
        <section aria-label="Facts" className="space-y-3">
          <h3 className="text-base font-semibold">Facts</h3>
          <form onSubmit={submit} className={`${panel} grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end`}>
            <Field label="Search facts">
              <input className={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. retry limit" />
            </Field>
            <Field label="Project">
              <select className={input} value={project} onChange={(e) => setProject(e.target.value)}>
                <option value="">All projects</option>
                {status?.project_names.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <button type="submit" className={btnPrimary}>
              Search
            </button>
          </form>
          <div aria-live="polite" aria-busy={facts.loading}>
            {facts.loading && !facts.data && (
              <p className={`flex items-center gap-2 text-sm ${muted}`}>
                <Spinner /> Loading facts…
              </p>
            )}
            {facts.data?.enabled && facts.data.facts.length === 0 && term && <p className={`text-sm ${muted}`}>No matching facts.</p>}
          </div>
          <ul className="space-y-2">
            {facts.data?.facts.map((f) => (
              <li key={f.id} className={panel}>
                <FactCard f={f} onOpen={onOpen} struck={f.status === 'invalidated'} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
