import { X } from 'lucide-react'
import { Banner, Button, Chip, Modal, mono, muted } from './ui.tsx'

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
      <mark className="rounded bg-mark px-0.5 text-fg">{text.slice(i, i + mark.length)}</mark>
      {text.slice(i + mark.length)}
    </>
  )
}

export function SourceDrawer({ excerpt, onClose }: { excerpt: Excerpt; onClose: () => void }) {
  const mark = excerpt.highlight?.trim() || ''
  const found = mark !== '' && excerpt.text.toLowerCase().includes(mark.toLowerCase())
  return (
    <Modal label="Source excerpt" onClose={onClose} side="right">
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-line p-4">
          <div className="min-w-0">
            <p className={`${mono} text-xs ${muted}`}>{excerpt.label ? `Source ${excerpt.label}` : 'Source'}</p>
            <h2 className="text-lg leading-snug font-semibold break-words">{excerpt.title}</h2>
            <p className={`mt-1 text-sm ${muted}`}>
              {excerpt.project} · {excerpt.date ?? 'undated'} · {excerpt.loc}
              {excerpt.version ? ` · version ${excerpt.version}` : ''}
            </p>
            {excerpt.status === 'superseded' && (
              <Chip tone="warning" className="mt-2">superseded version</Chip>
            )}
          </div>
          <Button size="sm" onClick={onClose}>
            <X size={16} aria-hidden="true" /> Close
          </Button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {excerpt.flagged && <Banner tone="warn">Contains instruction-like text withheld from the AI.</Banner>}
          {mark && !found && (
            <Banner tone="info">
              Cited quote (matched after whitespace and punctuation normalisation): “{mark}”
            </Banner>
          )}
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {found ? <Highlighted text={excerpt.text} mark={mark} /> : excerpt.text}
          </p>
        </div>
      </div>
    </Modal>
  )
}
