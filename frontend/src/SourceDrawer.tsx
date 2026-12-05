import { Alert, Chip, Modal, btn, muted } from './ui.tsx'

export interface Excerpt {
  title: string
  project: string
  date: string | null
  loc: string
  text: string
  label?: string
  highlight?: string | null
  status?: string
  version?: number
  flagged?: boolean
}

function Highlighted({ text, mark }: { text: string; mark: string }) {
  const i = text.toLowerCase().indexOf(mark.toLowerCase())
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-yellow-200 px-0.5 text-slate-900">{text.slice(i, i + mark.length)}</mark>
      {text.slice(i + mark.length)}
    </>
  )
}

export function SourceDrawer({ excerpt, onClose }: { excerpt: Excerpt; onClose: () => void }) {
  const mark = excerpt.highlight?.trim() || ''
  const found = mark !== '' && excerpt.text.toLowerCase().includes(mark.toLowerCase())
  return (
    <Modal label="Source excerpt" onClose={onClose} side>
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="min-w-0">
            <p className={`text-xs ${muted}`}>{excerpt.label ? `Source ${excerpt.label}` : 'Source'}</p>
            <h2 className="text-lg font-semibold break-words">{excerpt.title}</h2>
            <p className={`mt-1 text-sm ${muted}`}>
              {excerpt.project} · {excerpt.date ?? 'undated'} · {excerpt.loc}
              {excerpt.version ? ` · version ${excerpt.version}` : ''}
            </p>
            {excerpt.status === 'superseded' && (
              <Chip className="mt-2 !bg-amber-100 !text-amber-900">superseded version</Chip>
            )}
          </div>
          <button type="button" className={btn} onClick={onClose}>
            Close
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {excerpt.flagged && <Alert tone="warn">Contains instruction-like text withheld from the AI.</Alert>}
          {mark && !found && (
            <Alert tone="info">
              Cited quote (matched after whitespace and punctuation normalisation): “{mark}”
            </Alert>
          )}
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {found ? <Highlighted text={excerpt.text} mark={mark} /> : excerpt.text}
          </p>
        </div>
      </div>
    </Modal>
  )
}
