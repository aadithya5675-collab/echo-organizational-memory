import { useState } from 'react'
import { Check, Copy, FileText, X } from 'lucide-react'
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
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(excerpt.text)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }
  return (
    <Modal label="Source excerpt" onClose={onClose} side="right">
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-line bg-subtle/50 p-4 sm:p-5">
          <div className="min-w-0">
            <p className={`mb-1.5 flex items-center gap-2 ${mono} text-xs ${muted}`}>
              <FileText size={15} aria-hidden="true" className="text-accent" />
              {excerpt.label ? `Source ${excerpt.label}` : 'Source'}
            </p>
            <h2 className="text-xl leading-snug font-bold break-words tracking-tight">{excerpt.title}</h2>
            <p className={`mt-1 text-sm ${muted}`}>
              {excerpt.project} · {excerpt.date ?? 'undated'} · {excerpt.loc}
              {excerpt.version ? ` · version ${excerpt.version}` : ''}
            </p>
            {excerpt.status === 'superseded' && (
              <Chip tone="warning" className="mt-2">superseded version</Chip>
            )}
          </div>
          <Button size="sm" variant="ghost" aria-label="Close source excerpt" onClick={onClose}>
            <X size={19} aria-hidden="true" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {excerpt.flagged && <Banner tone="warn">Contains instruction-like text withheld from the AI.</Banner>}
          {mark && !found && (
            <Banner tone="info">
              Cited quote (matched after whitespace and punctuation normalisation): “{mark}”
            </Banner>
          )}
          <p className="rounded-xl border border-line bg-surface p-4 text-[0.95rem] leading-relaxed break-words whitespace-pre-wrap">
            {found ? <Highlighted text={excerpt.text} mark={mark} /> : excerpt.text}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line p-4 sm:px-5">
          <Button size="sm" onClick={copy}>
            {copyState === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            {copyState === 'copied' ? 'Copied' : 'Copy excerpt'}
          </Button>
          <span role="status" className="text-xs text-muted">
            {copyState === 'copied' ? 'Excerpt copied to the clipboard.' : copyState === 'failed' ? 'Select and copy the text to copy it manually.' : ''}
          </span>
        </div>
      </div>
    </Modal>
  )
}
