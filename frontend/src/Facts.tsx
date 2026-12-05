import { useState, type FormEvent } from 'react'
import { api, type Fact, type Status } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { SourceLinks } from './SourceLinks.tsx'
import { ArrowRight, Search } from 'lucide-react'
import { Banner, Button, Card, Chip, Field, Loading, PageIntro, Spinner, input, muted, useLoad } from './ui.tsx'

const day = (s: string | null) => (s ? s.slice(0, 10) : '?')
const ended = (f: Fact) => f.invalid_at ?? f.expired_at

function FactCard({ f, onOpen, struck }: { f: Fact; onOpen: (e: Excerpt) => void; struck?: boolean }) {
  const end = ended(f)
  return (
    <div className="space-y-1.5 text-sm">
      <p className={`leading-relaxed ${struck ? 'line-through opacity-70' : ''}`}>{f.fact}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip className="font-mono">
          valid {day(f.valid_at)} → {end ? day(end) : 'now'}
        </Chip>
        <Chip tone={f.status === 'valid' ? 'success' : 'neutral'}>{f.status}</Chip>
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
      <PageIntro>What the documents say is true, and when that stopped being true.</PageIntro>
      <Banner tone="warn">Facts are extracted by AI from the documents — check the cited source before relying on them.</Banner>
      {off && (
        <Banner tone="neutral">
          Fact memory is off on this deployment (local AI only){changes.data?.reason ? ` — ${changes.data.reason}` : ''}
        </Banner>
      )}
      {(changes.error || facts.error) && <Banner tone="error">{changes.error ?? facts.error}</Banner>}
      {building && (
        <Banner tone="info">
          <span aria-live="polite" className="flex items-center gap-2">
            <Spinner /> No facts yet — extraction runs in the background ({fs?.episodes ?? 0} of {status?.versions ?? '?'} versions
            processed).
          </span>
          {fs?.last_error && <span className="mt-1 block text-xs">Last error: {fs.last_error}</span>}
        </Banner>
      )}

      {!off && (
        <section aria-label="What changed" className="space-y-3">
          <h3 className="text-lg font-semibold">What changed</h3>
          {changes.data?.changes.length === 0 && <p className={`text-sm ${muted}`}>No changed or conflicting facts found.</p>}
          {changes.data?.changes.map((c, i) =>
            c.kind === 'invalidated' ? (
              <Card as="div" key={i} className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-start">
                <div>
                  <p className={`mb-1 text-xs ${muted}`}>
                    valid from {day(c.old.valid_at)} → invalidated on {day(ended(c.old))}
                  </p>
                  <FactCard f={c.old} onOpen={onOpen} struck />
                </div>
                <ArrowRight aria-hidden="true" className="hidden self-center text-muted md:block" />
                <div>
                  {c.new ? <FactCard f={c.new} onOpen={onOpen} /> : <p className={`text-sm ${muted}`}>No replacement fact found.</p>}
                </div>
              </Card>
            ) : (
              <Card as="div" key={i}>
                <Chip tone="warning" className="mb-2">needs review</Chip>
                <div className="grid gap-3 md:grid-cols-2">
                  {c.facts.map((f) => (
                    <FactCard key={f.id} f={f} onOpen={onOpen} />
                  ))}
                </div>
              </Card>
            ),
          )}
        </section>
      )}

      {!off && (
        <section aria-label="Facts" className="space-y-3">
          <h3 className="text-lg font-semibold">Facts</h3>
          <Card as="div" className="!p-0">
          <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end sm:p-5">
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
            <Button type="submit" variant="primary">
              <Search size={16} aria-hidden="true" /> Search
            </Button>
          </form>
          </Card>
          <div aria-live="polite" aria-busy={facts.loading}>
            {facts.loading && !facts.data && <Loading label="Loading facts…" />}
            {facts.data?.enabled && facts.data.facts.length === 0 && term && <p className={`text-sm ${muted}`}>No matching facts.</p>}
          </div>
          <ul className="space-y-2">
            {facts.data?.facts.map((f) => (
              <li key={f.id}>
                <Card as="div">
                  <FactCard f={f} onOpen={onOpen} struck={f.status === 'invalidated'} />
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
