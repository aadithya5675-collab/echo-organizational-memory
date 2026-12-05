import { useState } from 'react'
import { api, errorMessage, type Status, type TimelineEntry } from './echoApi.ts'
import { Changes } from './Changes.tsx'
import type { Excerpt } from './SourceDrawer.tsx'
import { Alert, Chip, Field, Spinner, input, linkBtn, muted, panel, projectDot, useLoad } from './ui.tsx'

function Entry({ e, onOpenChunk, onOpen }: { e: TimelineEntry; onOpenChunk: (cid: string) => void; onOpen: (x: Excerpt) => void }) {
  const [diff, setDiff] = useState(false)
  const old = e.status === 'superseded'
  return (
    <li className="relative pl-6">
      <span className={`absolute top-1.5 left-0 h-3 w-3 rounded-full ${projectDot(e.project)}`} aria-hidden="true" />
      <div className={`${panel} ${old ? 'opacity-80' : ''}`}>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Chip>{e.occurred_at ?? 'undated'}</Chip>
          <Chip>{e.kind}</Chip>
          <Chip>{e.project}</Chip>
          <Chip>v{e.n}</Chip>
          {old && (
            <Chip className="!bg-amber-100 !text-amber-900">
              superseded{e.valid_until ? ` on ${e.valid_until}` : ''}
            </Chip>
          )}
        </div>
        <h3 className={`mt-2 text-sm font-semibold ${old ? 'line-through' : ''}`}>{e.title}</h3>
        {old && e.superseded_by && (
          <div className="mt-2">
            <button type="button" className={linkBtn + ' text-xs'} aria-expanded={diff} onClick={() => setDiff(!diff)}>
              {diff ? 'Hide' : 'What changed in the next version?'}
            </button>
            {diff && (
              <div className="mt-2">
                <Changes docId={e.doc_id} from={e.id} to={e.superseded_by} onOpen={onOpen} />
              </div>
            )}
          </div>
        )}
        {e.items.length > 0 && (
          <div className="mt-2">
            <p className={`text-xs ${muted}`}>pattern-extracted (verify in source)</p>
            <ul className="mt-1 space-y-1.5">
              {e.items.map((it, i) => (
                <li key={i} className="text-sm">
                  <Chip className={it.kind === 'decision' ? '!bg-indigo-100 !text-indigo-900' : '!bg-emerald-100 !text-emerald-900'}>
                    {it.kind}
                  </Chip>{' '}
                  <button
                    type="button"
                    onClick={() => onOpenChunk(it.chunk_id)}
                    className="text-left hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600"
                  >
                    “{it.quote}” <span className={`text-xs ${muted}`}>· {it.loc}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </li>
  )
}

export default function Timeline({ status, onOpen }: { status: Status | undefined; onOpen: (e: Excerpt) => void }) {
  const [project, setProject] = useState('')
  const [grouped, setGrouped] = useState(true)
  const [err, setErr] = useState('')
  const { data, error, loading } = useLoad(() => api.timeline(project || undefined), [project])

  const openChunk = async (cid: string) => {
    setErr('')
    try {
      const c = await api.chunk(cid)
      onOpen({
        title: c.version.title,
        project: c.version.project,
        date: c.version.occurred_at,
        loc: c.loc,
        text: c.text,
        status: c.version.status,
        version: c.version.n,
        flagged: !!c.flagged,
      })
    } catch (e) {
      setErr(errorMessage(e))
    }
  }

  const groups = grouped
    ? Object.entries(
        (data ?? []).reduce<Record<string, TimelineEntry[]>>((acc, x) => ({ ...acc, [x.project]: [...(acc[x.project] ?? []), x] }), {}),
      )
    : [['All projects', data ?? []] as const]

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Memory timeline</h2>
        <p className={`text-sm ${muted}`}>Every version, current and superseded, ordered by event date.</p>
      </div>
      <div className={`${panel} grid gap-3 sm:grid-cols-2`}>
        <Field label="Project">
          <select className={input} value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">All projects</option>
            {status?.project_names.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Layout">
          <select className={input} value={grouped ? 'g' : 'm'} onChange={(e) => setGrouped(e.target.value === 'g')}>
            <option value="g">Grouped by project</option>
            <option value="m">Merged chronologically</option>
          </select>
        </Field>
      </div>
      {(error || err) && <Alert tone="error">{error || err}</Alert>}
      <div aria-live="polite" aria-busy={loading}>
        {loading && !data && (
          <p className="flex items-center gap-2 text-sm">
            <Spinner /> Loading timeline…
          </p>
        )}
        {data?.length === 0 && <p className={`text-sm ${muted}`}>Nothing in the library yet.</p>}
      </div>
      {groups.map(([name, entries]) => (
        <section key={name} aria-label={name}>
          {grouped && (
            <h3 className="mb-2 flex items-center gap-2 text-base font-semibold">
              <span className={`h-3 w-3 rounded-full ${projectDot(name)}`} aria-hidden="true" /> {name}
            </h3>
          )}
          <ol className="relative space-y-3 border-l-2 border-slate-200 pl-3 dark:border-slate-800">
            {entries.map((e) => <Entry key={e.id} e={e} onOpenChunk={openChunk} onOpen={onOpen} />)}
          </ol>
        </section>
      ))}
    </div>
  )
}
