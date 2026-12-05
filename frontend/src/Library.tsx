import { useState } from 'react'
import {
  api,
  errorMessage,
  type AskResponse,
  type DocRow,
  type MemoryEntry,
  type Status,
  type VersionDetail,
} from './echoApi.ts'
import { AnswerView, BRIEF_QUESTION } from './Ask.tsx'
import { Changes } from './Changes.tsx'
import { DiscoveryCard, ScanProgress } from './Discovery.tsx'
import { PasteForm, UploadForm } from './Ingest.tsx'
import type { Excerpt } from './SourceDrawer.tsx'
import { Alert, Chip, Field, Modal, Spinner, btn, btnDanger, btnPrimary, input, linkBtn, muted, panel, useLoad } from './ui.tsx'

interface Props {
  status: Status | undefined
  admin: boolean
  onOpen: (e: Excerpt) => void
  onChanged: () => void
}

function DeleteDialog({ id, title, onClose, onDeleted }: { id: string; title: string; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = typed === title || typed === id
  return (
    <Modal label="Permanently delete document" onClose={onClose}>
      <form
        className="space-y-3 p-5"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await api.remove(id)
            onDeleted()
          } catch (x) {
            setErr(errorMessage(x))
            setBusy(false)
          }
        }}
      >
        <h2 className="text-lg font-semibold">Permanently delete?</h2>
        <p className="text-sm">
          This removes every version, passage and discovery card citing “{title}”. It cannot be undone. Archive instead
          to hide it reversibly.
        </p>
        <Field label="Type the document title or id to confirm">
          <input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
        </Field>
        {err && <Alert tone="error">{err}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={btnDanger} disabled={!ok || busy}>
            Delete permanently
          </button>
        </div>
      </form>
    </Modal>
  )
}

const MEM_TONE: Record<string, string> = {
  done: '!bg-emerald-100 !text-emerald-900',
  partial: '!bg-amber-100 !text-amber-900',
  failed: '!bg-red-100 !text-red-900',
}

function CompiledMemory({ m, onOpen }: { m: VersionDetail['memory']; onOpen: (e: Excerpt) => void }) {
  const [err, setErr] = useState('')
  const open = async (cid: string) => {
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
  const atomic = m.entries.filter((e) => e.kind === 'atomic')
  const narr = m.entries.filter((e) => e.kind === 'narrative')
  const Evidence = ({ e }: { e: MemoryEntry }) => (
    <>
      <q className="italic">{e.excerpt}</q>{' '}
      <button type="button" className={`${linkBtn} text-xs`} aria-label={`Open source passage ${e.loc}`} onClick={() => open(e.chunk_id)}>
        {e.loc}
      </button>
    </>
  )
  return (
    <section aria-label="Compiled memory" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">Compiled memory</h3>
        <Chip className={MEM_TONE[m.status] ?? ''}>{m.status}</Chip>
        {m.provider && <Chip>{m.provider}{m.model ? ` · ${m.model}` : ''}</Chip>}
        {m.policy && <Chip>policy: {m.policy}</Chip>}
      </div>
      <p className={`text-xs ${muted}`}>AI-compiled index — the cited excerpt is the evidence, not this summary.</p>
      {m.status === 'failed' && <Alert tone="warn">Raw evidence only (compile failed: {m.error ?? 'unknown error'})</Alert>}
      {m.status === 'not compiled' && <p className={`text-sm ${muted}`}>This version has not been compiled yet.</p>}
      {err && <Alert tone="error">{err}</Alert>}
      {atomic.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">Atomic facts</caption>
            <thead className="bg-slate-100 text-xs uppercase dark:bg-slate-800">
              <tr>
                {['Subject', 'Attribute', 'Value', 'Evidence'].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {atomic.map((e, i) => (
                <tr key={i} className="border-t border-slate-200 align-top dark:border-slate-800">
                  <td className="px-3 py-2">{e.subject}</td>
                  <td className="px-3 py-2">{e.attribute}</td>
                  <td className="px-3 py-2">{[e.value, e.unit].filter(Boolean).join(' ')}</td>
                  <td className="px-3 py-2 text-xs">
                    <Evidence e={e} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {narr.map((e, i) => (
        <article key={i} className="space-y-1 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800">
          {([['Problem', e.problem], ['Cause', e.cause], ['Attempt', e.attempt], ['Decision', e.decision], ['Rationale', e.rationale]] as const).map(
            ([k, v]) => v && (
              <p key={k}>
                <span className={`text-xs font-semibold uppercase ${muted}`}>{k}</span> {v}
              </p>
            ),
          )}
          {e.outcome_status && <Chip>{e.outcome_status}</Chip>}
          <p className={`border-t border-slate-200 pt-1 text-xs dark:border-slate-800 ${muted}`}>
            <Evidence e={e} />
          </p>
        </article>
      ))}
      {m.terms && m.terms.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Retrieval terms">
          {m.terms.map((t) => (
            <Chip key={t}>{t}</Chip>
          ))}
        </div>
      )}
      {!!m.dropped && <p className={`text-xs ${muted}`}>dropped {m.dropped} unsupported items</p>}
    </section>
  )
}

function VersionView({ vid, admin, onOpen }: { vid: string; admin: boolean; onOpen: (e: Excerpt) => void }) {
  const { data: v, error } = useLoad<VersionDetail>(() => api.version(vid), [vid])
  const [scan, setScan] = useState(false)
  const [err, setErr] = useState('')
  if (error) return <Alert tone="error">{error}</Alert>
  if (!v) return <p className="flex items-center gap-2 text-sm"><Spinner /> Loading…</p>
  const rescan = async () => {
    setErr('')
    try {
      await api.rescan(vid)
      setScan(true)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }
  return (
    <div className="space-y-4">
      <ul className="space-y-2">
        {v.chunk_list.map((c) => (
          <li key={c.id} className="rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800">
            <p className={`mb-1 text-xs ${muted}`}>
              {c.loc}
              {c.heading ? ` · ${c.heading}` : ''}
              {c.flagged ? ' · contains instruction-like text withheld from the AI' : ''}
            </p>
            <p className="whitespace-pre-wrap">{c.text}</p>
          </li>
        ))}
      </ul>
      <CompiledMemory m={v.memory} onOpen={onOpen} />
      <section aria-label="Discoveries for this version" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Rediscovered knowledge from this version</h3>
          {admin && (
            <button type="button" className={btn} onClick={rescan}>
              Rescan
            </button>
          )}
        </div>
        {err && <Alert tone="error">{err}</Alert>}
        {scan ? (
          <ScanProgress vid={vid} admin={admin} onOpen={onOpen} />
        ) : v.discoveries.length ? (
          v.discoveries.map((d) => <DiscoveryCard key={d.id} card={d} admin={admin} onOpen={onOpen} />)
        ) : (
          <p className={`text-sm ${muted}`}>{v.discovery_note ?? 'No discoveries for this version.'}</p>
        )}
      </section>
    </div>
  )
}

function ProjectBrief({ project, onOpen }: { project: string; onOpen: (e: Excerpt) => void }) {
  const [res, setRes] = useState<AskResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async () => {
    setBusy(true)
    setErr('')
    try {
      setRes(await api.ask({ question: BRIEF_QUESTION, history: [], project }))
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3" aria-live="polite">
      <button type="button" className={btn} onClick={run} disabled={busy}>
        {busy && <Spinner />} Project brief
      </button>
      {err && <Alert tone="error">{err}</Alert>}
      {res && (
        <div className={panel}>
          <AnswerView res={res} onOpen={onOpen} />
        </div>
      )}
    </div>
  )
}

function DocView({ id, onBack, ...p }: Props & { id: string; onBack: () => void }) {
  const { data: doc, error, reload } = useLoad(() => api.document(id), [id])
  const [vid, setVid] = useState<string | null>(null)
  const [adding, setAdding] = useState<'' | 'upload' | 'paste'>('')
  const [del, setDel] = useState(false)
  const [err, setErr] = useState('')
  if (error) return <Alert tone="error">{error}</Alert>
  if (!doc) return <p className="flex items-center gap-2 text-sm"><Spinner /> Loading…</p>
  const cur = doc.versions[0]
  const sel = vid ?? cur.id
  const changed = () => {
    reload()
    p.onChanged()
  }
  const archive = async () => {
    try {
      await api.archive(id, !doc.archived)
      changed()
    } catch (e) {
      setErr(errorMessage(e))
    }
  }
  const versionOf = { id, project: doc.project, title: cur.title, kind: cur.kind }

  return (
    <div className="space-y-4">
      <button type="button" className={btn} onClick={onBack}>
        ← Back to library
      </button>
      <div>
        <h2 className="text-xl font-semibold break-words">{cur.title}</h2>
        <p className={`text-sm ${muted}`}>
          {doc.project} · {cur.kind} · {cur.occurred_at ?? 'undated'}
          {doc.archived ? ' · archived' : ''}
        </p>
      </div>
      {p.admin && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => setAdding(adding === 'upload' ? '' : 'upload')}>
            Add new version (file)
          </button>
          <button type="button" className={btn} onClick={() => setAdding(adding === 'paste' ? '' : 'paste')}>
            Add new version (paste)
          </button>
          <button type="button" className={btn} onClick={archive}>
            {doc.archived ? 'Unarchive' : 'Archive'}
          </button>
          <button type="button" className={btnDanger} onClick={() => setDel(true)}>
            Delete permanently
          </button>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
      {adding && (
        <section className={panel}>
          {adding === 'upload' ? (
            <UploadForm {...p} versionOf={versionOf} onChanged={changed} heading="New version from a file" />
          ) : (
            <PasteForm {...p} versionOf={versionOf} onChanged={changed} heading="New version from pasted text" />
          )}
        </section>
      )}
      {doc.versions.length >= 2 && (
        <section className={panel} aria-label="What changed">
          <Changes docId={id} onOpen={p.onOpen} />
        </section>
      )}
      <ProjectBrief project={doc.project} onOpen={p.onOpen} />
      <section aria-label="Versions">
        <h3 className="mb-2 text-base font-semibold">Versions</h3>
        <ul className="space-y-2">
          {doc.versions.map((v) => {
            const by = doc.versions.find((x) => x.id === v.superseded_by)
            return (
              <li key={v.id}>
                <button
                  type="button"
                  aria-pressed={v.id === sel}
                  onClick={() => setVid(v.id)}
                  className={`w-full rounded-md border p-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-indigo-600 ${v.id === sel ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950' : 'border-slate-200 dark:border-slate-800'}`}
                >
                  <span className="font-semibold">Version {v.n}</span>{' '}
                  <Chip className={v.status === 'current' ? '!bg-emerald-100 !text-emerald-900' : '!bg-amber-100 !text-amber-900'}>
                    {v.status}
                  </Chip>
                  <span className={`mt-1 block text-xs ${muted}`}>
                    valid from {v.valid_from ?? '?'} until {v.valid_until ?? 'now'}
                    {by ? ` · superseded by version ${by.n}` : ''} · {v.chunks} passages · embeddings {v.embed_status}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      <VersionView key={sel} vid={sel} admin={p.admin} onOpen={p.onOpen} />
      {del && (
        <DeleteDialog
          id={id}
          title={cur.title}
          onClose={() => setDel(false)}
          onDeleted={() => {
            p.onChanged()
            onBack()
          }}
        />
      )}
    </div>
  )
}

export default function Library(p: Props) {
  const [project, setProject] = useState('')
  const [kind, setKind] = useState('')
  const [text, setText] = useState('')
  const [archived, setArchived] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [tab, setTab] = useState<'upload' | 'paste'>('upload')
  const { data, error, loading, reload } = useLoad(
    () => api.documents(project || undefined, kind || undefined, archived),
    [project, kind, archived],
  )
  const changed = () => {
    reload()
    p.onChanged()
  }
  if (open) return <DocView {...p} id={open} onBack={() => { setOpen(null); changed() }} />

  const rows: DocRow[] = (data ?? []).filter((d) => d.title.toLowerCase().includes(text.toLowerCase()))
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Library</h2>
        <p className={`text-sm ${muted}`}>Every document is kept as immutable versions; new content never overwrites the old.</p>
      </div>
      {p.admin && (
        <section className={`${panel} space-y-3`} aria-label="Add documents">
          <div role="tablist" className="flex gap-2">
            {(['upload', 'paste'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                type="button"
                aria-selected={tab === t}
                className={tab === t ? btnPrimary : btn}
                onClick={() => setTab(t)}
              >
                {t === 'upload' ? 'Upload files' : 'Paste text'}
              </button>
            ))}
          </div>
          {tab === 'upload' ? <UploadForm {...p} onChanged={changed} /> : <PasteForm {...p} onChanged={changed} defaultKind="other" />}
        </section>
      )}
      <section aria-label="Documents" className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Search titles">
            <input className={input} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Field label="Project">
            <select className={input} value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">All</option>
              {p.status?.project_names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
          <Field label="Kind">
            <select className={input} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All</option>
              {p.status?.kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-indigo-700" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            Show archived
          </label>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800" aria-busy={loading}>
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Documents in the library</caption>
            <thead className="bg-slate-100 text-xs uppercase dark:bg-slate-800">
              <tr>
                {['Title', 'Project', 'Kind', 'Event date', 'Version', 'Passages', 'Embeddings'].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="px-3 py-2">
                    <button type="button" className="text-left font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-indigo-300" onClick={() => setOpen(d.doc_id)}>
                      {d.title}
                    </button>
                  </td>
                  <td className="px-3 py-2">{d.project}</td>
                  <td className="px-3 py-2">{d.kind}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{d.occurred_at ?? '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {d.n} of {d.versions}
                  </td>
                  <td className="px-3 py-2">{d.chunks}</td>
                  <td className="px-3 py-2">{d.embed_status}</td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={7} className={`px-3 py-6 text-center ${muted}`}>
                    No documents match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
