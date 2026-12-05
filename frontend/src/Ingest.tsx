import { useId, useState, type DragEvent, type FormEvent } from 'react'
import { api, errorMessage, type IngestResult, type Status } from './echoApi.ts'
import { ScanProgress } from './Discovery.tsx'
import type { Excerpt } from './SourceDrawer.tsx'
import { FileUp, ScanSearch, Upload } from 'lucide-react'
import { Banner, Button, Field, buttonClass, focusRing, input, muted, todayLocal } from './ui.tsx'

interface Common {
  status: Status | undefined
  admin: boolean
  onOpen: (e: Excerpt) => void
  onChanged: () => void
  /** Add a version to this existing document instead of creating a new one. */
  versionOf?: { id: string; project: string; title: string; kind: string }
  heading?: string
}

interface Meta {
  project: string
  kind: string
  date: string
  author: string
  title: string
}

function MetaFields({
  meta,
  set,
  status,
  fixedProject,
  titleLabel,
  titleRequired,
}: {
  meta: Meta
  set: (m: Meta) => void
  status: Status | undefined
  fixedProject: boolean
  titleLabel: string
  titleRequired: boolean
}) {
  const list = useId()
  const upd = (k: keyof Meta) => (e: { target: { value: string } }) => set({ ...meta, [k]: e.target.value })
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={titleLabel}>
        <input className={input} value={meta.title} onChange={upd('title')} required={titleRequired} maxLength={120} />
      </Field>
      <Field label="Project">
        <input
          className={input}
          value={meta.project}
          onChange={upd('project')}
          list={list}
          required
          maxLength={40}
          readOnly={fixedProject}
        />
        <datalist id={list}>
          {status?.project_names.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </Field>
      <Field label="Kind">
        <select className={input} value={meta.kind} onChange={upd('kind')}>
          {(status?.kinds ?? ['update']).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </Field>
      <Field label="Event date">
        <input type="date" className={input} value={meta.date} onChange={upd('date')} />
      </Field>
      <Field label="Author (optional)">
        <input className={input} value={meta.author} onChange={upd('author')} maxLength={60} />
      </Field>
    </div>
  )
}

const initMeta = (c: Common, kind: string): Meta => ({
  project: c.versionOf?.project ?? '',
  kind: c.versionOf?.kind ?? kind,
  date: todayLocal(),
  author: '',
  title: c.versionOf?.title ?? '',
})

function Results({ results, c }: { results: IngestResult[]; c: Common }) {
  return (
    <ul className="space-y-3" aria-live="polite">
      {results.map((r, i) => (
        <li key={i} className="rounded-lg border border-line bg-subtle/60 p-3 text-sm">
          {r.ok === false ? (
            <Banner tone="error">
              <strong>{r.file}</strong>: {r.error}
            </Banner>
          ) : (
            <>
              <p>
                <strong>{r.file ?? r.title}</strong>:{' '}
                {r.duplicate ? 'identical content is already in the library (no new version).' : `saved as version ${r.n}, ${r.chunks} passages.`}
              </p>
              {!r.duplicate && (
                <div className="mt-2">
                  <ScanProgress vid={r.id} admin={c.admin} onOpen={c.onOpen} onChanged={c.onChanged} />
                </div>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

export function PasteForm(c: Common & { defaultKind?: string }) {
  const [meta, setMeta] = useState(() => initMeta(c, c.defaultKind ?? 'update'))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [results, setResults] = useState<IngestResult[]>([])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const r = await api.paste({
        text,
        title: meta.title.trim(),
        project: meta.project.trim(),
        kind: meta.kind,
        occurred_at: meta.date || undefined,
        author: meta.author.trim() || undefined,
        version_of: c.versionOf?.id,
        discover: true,
      })
      setResults([{ ...r, ok: true, file: r.title }])
      setText('')
      c.onChanged()
    } catch (x) {
      setErr(errorMessage(x))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {c.heading && <h3 className="text-lg font-semibold">{c.heading}</h3>}
      <MetaFields
        meta={meta}
        set={setMeta}
        status={c.status}
        fixedProject={!!c.versionOf}
        titleLabel="Title"
        titleRequired
      />
      <Field label="Text" hint="Paste a project update, issue or note (up to 100,000 characters).">
        <textarea
          className={`${input} min-h-36`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          maxLength={100_000}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={busy} disabled={!c.admin}>
          {!busy && <ScanSearch size={16} aria-hidden="true" />} Save and scan history
        </Button>
        {!c.admin && <span className={`text-sm ${muted}`}>Read-only account.</span>}
      </div>
      {err && <Banner tone="error">{err}</Banner>}
      {results.length > 0 && <Results results={results} c={c} />}
    </form>
  )
}

const OK_EXT = ['.txt', '.md', '.markdown', '.pdf', '.docx']

export function UploadForm(c: Common) {
  const [meta, setMeta] = useState(() => initMeta(c, 'other'))
  const [files, setFiles] = useState<File[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [drag, setDrag] = useState(false)
  const [results, setResults] = useState<IngestResult[]>([])
  const pickId = useId()
  const maxMb = c.status?.limits.file_mb ?? 5
  const maxFiles = c.versionOf ? 1 : (c.status?.limits.files_per_upload ?? 10)

  const add = (list: FileList | File[]) => {
    const ok: File[] = []
    const bad: string[] = []
    for (const f of Array.from(list)) {
      if (!OK_EXT.some((x) => f.name.toLowerCase().endsWith(x))) bad.push(`${f.name}: unsupported type (use ${OK_EXT.join(' ')})`)
      else if (f.size > maxMb * 1024 * 1024) bad.push(`${f.name}: larger than ${maxMb} MB`)
      else ok.push(f)
    }
    const next = [...files, ...ok].slice(0, maxFiles)
    if (files.length + ok.length > maxFiles) bad.push(`Only ${maxFiles} file(s) per upload.`)
    setFiles(next)
    setProblems(bad)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrag(false)
    if (c.admin) add(e.dataTransfer.files)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!files.length) return setErr('Choose at least one file.')
    setBusy(true)
    setErr('')
    const form = new FormData()
    for (const f of files) form.append('files', f)
    form.append('project', meta.project.trim())
    form.append('kind', meta.kind)
    form.append('occurred_at', meta.date)
    form.append('author', meta.author.trim())
    form.append('title', meta.title.trim())
    if (c.versionOf) form.append('version_of', c.versionOf.id)
    form.append('discover', 'true')
    try {
      const r = await api.upload(form)
      setResults(r.results)
      setFiles([])
      c.onChanged()
    } catch (x) {
      setErr(errorMessage(x))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {c.heading && <h3 className="text-lg font-semibold">{c.heading}</h3>}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={`rounded-xl border-2 border-dashed p-6 text-center text-sm transition-colors duration-150 ${drag ? 'border-primary bg-info-bg' : 'border-line-strong bg-subtle/50'}`}
      >
        <FileUp size={24} aria-hidden="true" className="mx-auto mb-1 text-muted" />
        <p>Drag files here, or</p>
        <label
          htmlFor={pickId}
          className={`${buttonClass()} mt-2 cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/60 has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background`}
        >
          Choose files
          <input
            id={pickId}
            type="file"
            multiple={maxFiles > 1}
            accept={OK_EXT.join(',')}
            disabled={!c.admin}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files) add(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
        <p className={`mt-2 text-xs ${muted}`}>
          {OK_EXT.join(' ')} · up to {maxMb} MB each{maxFiles > 1 ? ` · up to ${maxFiles} files` : ''}
        </p>
      </div>
      {files.length > 0 && (
        <ul className="text-sm">
          {files.map((f) => (
            <li key={f.name} className="flex items-center justify-between gap-2 py-0.5">
              <span className="truncate">
                {f.name} <span className={muted}>({Math.ceil(f.size / 1024)} KB)</span>
              </span>
              <button
                type="button"
                className={`min-h-11 cursor-pointer rounded px-2 text-xs text-danger-fg underline lg:min-h-0 ${focusRing}`}
                onClick={() => setFiles(files.filter((x) => x !== f))}
                aria-label={`Remove ${f.name}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {problems.length > 0 && (
        <Banner tone="error">
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Banner>
      )}
      <MetaFields
        meta={meta}
        set={setMeta}
        status={c.status}
        fixedProject={!!c.versionOf}
        titleLabel={files.length > 1 ? 'Title (ignored for several files: names are used)' : 'Title (optional, defaults to the file name)'}
        titleRequired={false}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={busy} disabled={!c.admin || !meta.project.trim()}>
          {!busy && <Upload size={16} aria-hidden="true" />} Upload
        </Button>
        {!c.admin && <span className={`text-sm ${muted}`}>Read-only account.</span>}
      </div>
      {err && <Banner tone="error">{err}</Banner>}
      {results.length > 0 && <Results results={results} c={c} />}
    </form>
  )
}
