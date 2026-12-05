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
import { ArrowLeft, FilePlus2, FolderOpen, Search, Trash2, Upload, ClipboardPaste } from 'lucide-react'
import { Banner, Button, Card, Chip, EmptyState, Field, Loading, Modal, OutcomeBadge, PageIntro, Tabs, eyebrow, focusRing, input, linkBtn, mono, muted, useLoad } from './ui.tsx'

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
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<'' | 'upload' | 'paste'>('')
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
  const openBtn = `cursor-pointer rounded text-left font-semibold text-accent hover:underline ${focusRing}`
  return (
    <div className="space-y-5">
      <PageIntro>Every document is kept as immutable versions; new content never overwrites the old.</PageIntro>
      <Card aria-label="Library toolbar" className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_11rem_11rem_auto] lg:items-end">
          <Field label="Search titles">
            <span className="relative block">
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input className={`${input} pl-9`} value={text} onChange={(e) => setText(e.target.value)} />
            </span>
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
          <label className="flex min-h-11 items-center gap-2 text-sm lg:min-h-9">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            Show archived
          </label>
        </div>
        {p.admin && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button variant={adding === 'upload' ? 'primary' : 'secondary'} aria-expanded={adding === 'upload'} onClick={() => setAdding(adding === 'upload' ? '' : 'upload')}>
              <Upload size={16} aria-hidden="true" /> Upload files
            </Button>
            <Button variant={adding === 'paste' ? 'primary' : 'secondary'} aria-expanded={adding === 'paste'} onClick={() => setAdding(adding === 'paste' ? '' : 'paste')}>
              <FilePlus2 size={16} aria-hidden="true" /> Paste text
            </Button>
          </div>
        )}
      </Card>
      {p.admin && adding && (
        <Card aria-label="Add documents">
          {adding === 'upload' ? <UploadForm {...p} onChanged={changed} /> : <PasteForm {...p} onChanged={changed} defaultKind="other" />}
        </Card>
      )}
      <section aria-label="Documents" className="space-y-3">
        {error && <Banner tone="error">{error}</Banner>}
        {loading && !data && <Loading label="Loading documents…" />}
        {!loading && rows.length === 0 && (
          <EmptyState icon={FolderOpen} title="No documents match.">
            Adjust the search or filters{p.admin ? ', or add a document with Upload files or Paste text' : ''}.
          </EmptyState>
        )}
        {rows.length > 0 && (
          <>
            <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface shadow-sm md:block" aria-busy={loading}>
              <table className="w-full min-w-[40rem] text-left text-sm">
                <caption className="sr-only">Documents in the library</caption>
                <thead className="bg-subtle text-xs text-muted uppercase">
                  <tr>
                    {['Title', 'Project', 'Kind', 'Event date', 'Version', 'Passages', 'Embeddings'].map((h) => (
                      <th key={h} scope="col" className="px-3 py-2.5 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="border-t border-line transition-colors duration-150 hover:bg-subtle/60">
                      <td className="px-3 py-2.5">
                        <button type="button" className={openBtn} onClick={() => setOpen(d.doc_id)}>
                          {d.title}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">{d.project}</td>
                      <td className="px-3 py-2.5">{d.kind}</td>
                      <td className={`px-3 py-2.5 whitespace-nowrap ${mono}`}>{d.occurred_at ?? '—'}</td>
                      <td className={`px-3 py-2.5 whitespace-nowrap ${mono}`}>
                        {d.n} of {d.versions}
                      </td>
                      <td className={`px-3 py-2.5 ${mono}`}>{d.chunks}</td>
                      <td className="px-3 py-2.5">{d.embed_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-3 md:hidden">
              {rows.map((d) => (
                <li key={d.id} className="rounded-xl border border-line bg-surface p-4 shadow-sm">
                  <button type="button" className={`${openBtn} min-h-11 break-words`} onClick={() => setOpen(d.doc_id)}>
                    {d.title}
                  </button>
                  <p className={`mt-1 text-sm ${muted}`}>
                    {d.project} · {d.kind} · <span className="font-mono">{d.occurred_at ?? '—'}</span>
                  </p>
                  <p className={`mt-1 text-xs ${muted}`}>
                    version <span className="font-mono">{d.n} of {d.versions}</span> · <span className="font-mono">{d.chunks}</span> passages · embeddings {d.embed_status}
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
