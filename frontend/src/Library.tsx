import { useState } from 'react'
import {
  api,
  errorMessage,
  type AskResponse,
  type DocDetail,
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
import { ArrowLeft, ChevronRight, FilePlus2, FileText, FolderOpen, Search, Trash2, Upload, ClipboardPaste } from 'lucide-react'
import { Banner, Button, Card, Chip, EmptyState, Field, Loading, Modal, OutcomeBadge, Tabs, eyebrow, focusRing, input, linkBtn, mono, muted, useLoad } from './ui.tsx'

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
        {err && <Banner tone="error">{err}</Banner>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={!ok} loading={busy}>
            <Trash2 size={16} aria-hidden="true" /> Delete permanently
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const MEM_TONE: Record<string, 'success' | 'warning' | 'danger'> = { done: 'success', partial: 'warning', failed: 'danger' }
const OUTCOMES = ['worked', 'failed', 'partial', 'unclear']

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
      <button type="button" className={`${linkBtn} font-mono text-xs`} aria-label={`Open source passage ${e.loc}`} onClick={() => open(e.chunk_id)}>
        {e.loc}
      </button>
    </>
  )
  return (
    <section aria-label="Compiled memory" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">Compiled memory</h3>
        <Chip tone={MEM_TONE[m.status]}>{m.status}</Chip>
        {m.provider && <Chip>{m.provider}{m.model ? ` · ${m.model}` : ''}</Chip>}
        {m.policy && <Chip>policy: {m.policy}</Chip>}
      </div>
      <p className={`text-xs ${muted}`}>AI-compiled index — the cited excerpt is the evidence, not this summary.</p>
      {m.status === 'failed' && <Banner tone="warn">Raw evidence only (compile failed: {m.error ?? 'unknown error'})</Banner>}
      {m.status === 'not compiled' && <p className={`text-sm ${muted}`}>This version has not been compiled yet.</p>}
      {err && <Banner tone="error">{err}</Banner>}
      {atomic.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">Atomic facts</caption>
            <thead className="bg-subtle text-xs uppercase">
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
                <tr key={i} className="border-t border-line align-top">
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
        <article key={i} className="space-y-1 rounded-md border border-line p-3 text-sm">
          {([['Problem', e.problem], ['Cause', e.cause], ['Attempt', e.attempt], ['Decision', e.decision], ['Rationale', e.rationale]] as const).map(
            ([k, v]) => v && (
              <p key={k}>
                <span className={eyebrow}>{k}</span> {v}
              </p>
            ),
          )}
          {e.outcome_status && (OUTCOMES.includes(e.outcome_status) ? <OutcomeBadge outcome={e.outcome_status} /> : <Chip>{e.outcome_status}</Chip>)}
          <p className={`border-t border-line pt-1 text-xs ${muted}`}>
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
      <Button onClick={run} loading={busy}>
        Project brief
      </Button>
      {err && <Banner tone="error">{err}</Banner>}
      {res && (
        <Card as="div">
          <AnswerView res={res} onOpen={onOpen} />
        </Card>
      )}
    </div>
  )
}

const DOC_TABS = [
  ['versions', 'Versions'],
  ['passages', 'Passages'],
  ['memory', 'Compiled memory'],
  ['changes', 'What changed'],
  ['discoveries', 'Discoveries'],
] as const
type DocTab = (typeof DOC_TABS)[number][0]

function DocTabs({ id, doc, sel, onSelect, admin, onOpen }: { id: string; doc: DocDetail; sel: string; onSelect: (v: string) => void; admin: boolean; onOpen: (e: Excerpt) => void }) {
  const [tab, setTab] = useState<DocTab>('versions')
  const { data: v, error } = useLoad<VersionDetail>(() => api.version(sel), [sel])
  const [scanFor, setScanFor] = useState<string | null>(null)
  const scan = scanFor === sel
  const [err, setErr] = useState('')
  const tabs = DOC_TABS.filter(([t]) => t !== 'changes' || doc.versions.length >= 2)
  const rescan = async () => {
    setErr('')
    try {
      await api.rescan(sel)
      setScanFor(sel)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }
  const cur = doc.versions.find((x) => x.id === sel)
  return (
    <Card as="div" className="space-y-4 !p-0">
      <div className="px-4 pt-2 sm:px-5">
        <Tabs label="Document" idPrefix="doc" tabs={tabs} value={tab} onChange={setTab} />
      </div>
      <div id="doc-panel" role="tabpanel" aria-labelledby={`doc-tab-${tab}`} className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
        {tab !== 'versions' && tab !== 'changes' && cur && (
          <p className={`text-xs ${muted}`}>
            Showing <span className="font-semibold text-fg">version {cur.n}</span>. Choose another on the Versions tab.
          </p>
        )}
        {tab === 'versions' && (
          <ul className="space-y-2">
            {doc.versions.map((x) => {
              const by = doc.versions.find((y) => y.id === x.superseded_by)
              return (
                <li key={x.id}>
                  <button
                    type="button"
                    aria-pressed={x.id === sel}
                    onClick={() => onSelect(x.id)}
                    className={`w-full cursor-pointer rounded-lg border p-3 text-left text-sm transition-colors duration-150 ${focusRing} ${x.id === sel ? 'border-primary bg-info-bg/60' : 'border-line hover:bg-subtle'}`}
                  >
                    <span className="font-semibold">Version {x.n}</span>{' '}
                    <Chip tone={x.status === 'current' ? 'success' : 'warning'}>{x.status}</Chip>
                    <span className={`mt-1 block text-xs ${muted}`}>
                      valid from {x.valid_from ?? '?'} until {x.valid_until ?? 'now'}
                      {by ? ` · superseded by version ${by.n}` : ''} · {x.chunks} passages · embeddings {x.embed_status}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {tab === 'changes' && <Changes docId={id} onOpen={onOpen} />}
        {tab !== 'versions' && tab !== 'changes' && error && <Banner tone="error">{error}</Banner>}
        {tab !== 'versions' && tab !== 'changes' && !v && !error && <Loading label="Loading version…" />}
        {v && tab === 'passages' && (
          <ul className="space-y-2">
            {v.chunk_list.map((c) => (
              <li key={c.id} className="rounded-lg border border-line p-3 text-sm">
                <p className={`mb-1 font-mono text-xs ${muted}`}>
                  {c.loc}
                  {c.heading ? ` · ${c.heading}` : ''}
                  {c.flagged ? ' · contains instruction-like text withheld from the AI' : ''}
                </p>
                <p className="whitespace-pre-wrap">{c.text}</p>
              </li>
            ))}
          </ul>
        )}
        {v && tab === 'memory' && <CompiledMemory m={v.memory} onOpen={onOpen} />}
        {v && tab === 'discoveries' && (
          <section aria-label="Discoveries for this version" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold">Rediscovered knowledge from this version</h3>
              {admin && <Button onClick={rescan}>Rescan</Button>}
            </div>
            {err && <Banner tone="error">{err}</Banner>}
            {scan ? (
              <ScanProgress vid={sel} admin={admin} onOpen={onOpen} />
            ) : v.discoveries.length ? (
              v.discoveries.map((d) => <DiscoveryCard key={d.id} card={d} admin={admin} onOpen={onOpen} />)
            ) : (
              <p className={`text-sm ${muted}`}>{v.discovery_note ?? 'No discoveries for this version.'}</p>
            )}
          </section>
        )}
      </div>
    </Card>
  )
}

function DocView({ id, onBack, ...p }: Props & { id: string; onBack: () => void }) {
  const { data: doc, error, reload } = useLoad(() => api.document(id), [id])
  const [vid, setVid] = useState<string | null>(null)
  const [adding, setAdding] = useState<'' | 'upload' | 'paste'>('')
  const [del, setDel] = useState(false)
  const [err, setErr] = useState('')
  if (error) return <Banner tone="error">{error}</Banner>
  if (!doc) return <Loading label="Loading document…" />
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
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to library
      </Button>
      <div>
        <h2 className="text-xl font-semibold break-words">{cur.title}</h2>
        <p className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm ${muted}`}>
          <span>{doc.project}</span> · <span>{cur.kind}</span> · <span className="font-mono">{cur.occurred_at ?? 'undated'}</span>
          {doc.archived && <Chip tone="warning">archived</Chip>}
        </p>
      </div>
      {p.admin && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAdding(adding === 'upload' ? '' : 'upload')}>
            <Upload size={16} aria-hidden="true" /> Add new version (file)
          </Button>
          <Button onClick={() => setAdding(adding === 'paste' ? '' : 'paste')}>
            <ClipboardPaste size={16} aria-hidden="true" /> Add new version (paste)
          </Button>
          <Button onClick={archive}>{doc.archived ? 'Unarchive' : 'Archive'}</Button>
          <Button variant="danger" onClick={() => setDel(true)}>
            <Trash2 size={16} aria-hidden="true" /> Delete permanently
          </Button>
        </div>
      )}
      {err && <Banner tone="error">{err}</Banner>}
      {adding && (
        <Card>
          {adding === 'upload' ? (
            <UploadForm {...p} versionOf={versionOf} onChanged={changed} heading="New version from a file" />
          ) : (
            <PasteForm {...p} versionOf={versionOf} onChanged={changed} heading="New version from pasted text" />
          )}
        </Card>
      )}
      <ProjectBrief project={doc.project} onOpen={p.onOpen} />
      <DocTabs id={id} doc={doc} sel={sel} onSelect={setVid} admin={p.admin} onOpen={p.onOpen} />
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
  const [sort, setSort] = useState<'event' | 'added' | 'name'>('event')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<'' | 'upload' | 'paste'>('')
  const { data, error, loading, reload } = useLoad(
    () => api.documents(undefined, undefined, archived),
    [archived],
  )
  const changed = () => {
    reload()
    p.onChanged()
  }
  if (open) return <DocView {...p} id={open} onBack={() => { setOpen(null); changed() }} />

  const query = text.trim().toLocaleLowerCase()
  const documents = (data ?? []).filter((d) => Boolean(d.archived) === archived)
  const projects = [...new Set(archived ? documents.map((d) => d.project) : p.status?.project_names ?? documents.map((d) => d.project))]
  const filters = Boolean(project || kind || query)
  const clearFilters = () => { setProject(''); setKind(''); setText('') }
  const rows: DocRow[] = documents.filter((d) => (!project || d.project === project) && (!kind || d.kind === kind)
    && (!query || [d.title, d.project, d.author ?? ''].some((field) => field.toLocaleLowerCase().includes(query))))
  if (sort === 'name') rows.sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'added') rows.sort((a, b) => b.created_at.localeCompare(a.created_at))
  const openBtn = `rounded text-left font-semibold break-words text-fg hover:text-accent hover:underline ${focusRing}`
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1" role="group" aria-label="Document visibility">
          {(['Active', 'Archived'] as const).map((label) => {
            const selected = archived === (label === 'Archived')
            return (
              <Button key={label} size="sm" variant="ghost" aria-pressed={selected} className={selected ? '!bg-info-bg !text-info-fg' : ''}
                onClick={() => { if (!selected) { setArchived(!archived); clearFilters() } }}>
                {label}
              </Button>
            )
          })}
        </div>
        {p.admin && (
          <div className="flex flex-wrap gap-2">
            <Button variant={adding === 'paste' ? 'primary' : 'secondary'} aria-expanded={adding === 'paste'} onClick={() => setAdding(adding === 'paste' ? '' : 'paste')}>
              <FilePlus2 size={16} aria-hidden="true" /> Paste text
            </Button>
            <Button variant="primary" aria-expanded={adding === 'upload'} onClick={() => setAdding(adding === 'upload' ? '' : 'upload')}>
              <Upload size={16} aria-hidden="true" /> Upload files
            </Button>
          </div>
        )}
      </div>
      {p.admin && adding && (
        <Card aria-label="Add documents">
          {adding === 'upload'
            ? <UploadForm {...p} heading="Upload documents" onChanged={changed} />
            : <PasteForm {...p} heading="Add pasted text" onChanged={changed} defaultKind="other" />}
        </Card>
      )}
      <Card aria-label="Library filters" className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(14rem,1fr)_minmax(8rem,10rem)_minmax(8rem,10rem)_minmax(8rem,10rem)]">
          <Field label="Find documents">
            <span className="relative block">
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input type="search" className={`${input} pl-9`} value={text} placeholder="Title, project or author" onChange={(e) => setText(e.target.value)} />
            </span>
          </Field>
          <Field label="Project">
            <select className={input} value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">All projects</option>
              {projects.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Field>
          <Field label="Kind">
            <select className={input} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All kinds</option>
              {p.status?.kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </Field>
          <Field label="Sort by">
            <select className={input} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="event">Newest event date</option>
              <option value="added">Recently added</option>
              <option value="name">Title A–Z</option>
            </select>
          </Field>
        </div>
      </Card>
      <section aria-label="Documents" className="space-y-3">
        {error && <Banner tone="error">{error}</Banner>}
        {loading && documents.length === 0 && <Loading label="Loading documents…" />}
        {data && (!loading || documents.length > 0) && (
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted">
              {filters ? `${rows.length} of ${documents.length} documents` : `${documents.length} ${documents.length === 1 ? 'document' : 'documents'}`}
            </p>
            {filters && <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>}
          </div>
        )}
        {!loading && !error && rows.length === 0 && (
          <EmptyState icon={FolderOpen} title={filters ? 'No documents match' : archived ? 'No archived documents' : 'Your library is empty'}>
            {filters ? 'Try a different title, project, or author.' : archived ? 'Documents you archive will appear here.' : 'Upload a file or paste text to start building the library.'}
          </EmptyState>
        )}
        {rows.length > 0 && (
          <>
            <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface shadow-sm md:block" aria-busy={loading}>
              <table className="w-full min-w-[38rem] text-left text-sm">
                <caption className="sr-only">Documents in the library</caption>
                <thead className="bg-subtle text-xs text-muted uppercase">
                  <tr>
                    {['Document', 'Project', 'Event date', 'Version', 'Embeddings'].map((h) => (
                      <th key={h} scope="col" className="px-4 py-3 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="border-t border-line transition-colors duration-150 hover:bg-subtle/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="shrink-0 rounded-lg bg-subtle p-2 text-accent"><FileText size={17} aria-hidden="true" /></span>
                          <div>
                            <button type="button" className={openBtn} onClick={() => setOpen(d.doc_id)}>{d.title}</button>
                            <p className="mt-0.5 text-xs text-muted"><span className="capitalize">{d.kind}</span> · {d.chunks} {d.chunks === 1 ? 'passage' : 'passages'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">{d.project}</td>
                      <td className={`px-4 py-3 whitespace-nowrap ${mono}`}>{d.occurred_at ?? 'Undated'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Chip>v{d.n}{d.versions > 1 && ` of ${d.versions}`}</Chip>
                      </td>
                      <td className="px-4 py-3 capitalize text-muted">{d.embed_status === 'done' ? 'Indexed' : d.embed_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-3 md:hidden">
              {rows.map((d) => (
                <li key={d.id} className="rounded-xl border border-line bg-surface p-4 shadow-sm">
                  <button type="button" className={`${openBtn} flex min-h-11 w-full items-center justify-between gap-3`} onClick={() => setOpen(d.doc_id)}>
                    {d.title} <ChevronRight size={17} aria-hidden="true" className="shrink-0 text-accent" />
                  </button>
                  <p className={`mt-1 text-sm ${muted}`}>
                    {d.project} · <span className="capitalize">{d.kind}</span> · <span className="font-mono">{d.occurred_at ?? 'Undated'}</span>
                  </p>
                  <p className={`mt-1 text-xs ${muted}`}>
                    v{d.n} · {d.chunks} {d.chunks === 1 ? 'passage' : 'passages'} · {d.embed_status === 'done' ? 'Embeddings indexed' : `Embeddings ${d.embed_status}`}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
