import { useEffect, useState } from 'react'
import { api, clearSession, errorMessage, getSession, setUnauthorizedHandler, type Session, type Status } from './echoApi.ts'
import Ask from './Ask.tsx'
import Facts from './Facts.tsx'
import Graph from './Graph.tsx'
import Home from './Home.tsx'
import LearningLab from './LearningLab.tsx'
import Library from './Library.tsx'
import Login, { Mark } from './Login.tsx'
import { SourceDrawer, type Excerpt } from './SourceDrawer.tsx'
import Timeline from './Timeline.tsx'
import { btn, Chip, useLoad } from './ui.tsx'

const PAGES = [
  ['discover', 'Discover'],
  ['ask', 'Ask Echo'],
  ['library', 'Library'],
  ['timeline', 'Memory timeline'],
  ['graph', 'Knowledge graph'],
  ['facts', 'Fact memory'],
  ['learning', 'Learning Lab'],
] as const
type Page = (typeof PAGES)[number][0]

function StatusPill({ status, admin, onChanged }: { status: Status | undefined; admin: boolean; onChanged: () => void }) {
  const [note, setNote] = useState('')
  if (!status) return null
  const ai = status.generation.model ? `AI: ${status.generation.provider} · ${status.generation.model}` : 'AI off — search only'
  const retry = async () => {
    try {
      const r = await api.retryEmbeddings()
      setNote(`${r.queued} queued`)
      onChanged()
    } catch (e) {
      setNote(errorMessage(e))
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" role="status" aria-label="Library status">
      <Chip>
        {status.documents} docs · {status.projects} projects
      </Chip>
      <Chip>
        {status.embedded}/{status.chunks} passages embedded
      </Chip>
      <Chip>{status.retrieval_mode}</Chip>
      <Chip>{status.graph?.enabled ? `graph: ${status.graph.nodes} nodes · ${status.graph.edges} edges` : 'graph off'}</Chip>
      <Chip>{status.facts?.enabled ? `${status.facts.facts} facts` : 'facts off'}</Chip>
      <Chip className={status.generation.model ? '' : '!bg-amber-100 !text-amber-900'}>{ai}</Chip>
      {admin && status.embedded < status.chunks && status.pending.embeddings === 0 && (
        <button type="button" className={`${btn} !px-2 !py-0.5 !text-xs`} onClick={retry}>
          Retry embeddings
        </button>
      )}
      {note && <span>{note}</span>}
    </div>
  )
}

function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [page, setPage] = useState<Page>('discover')
  const [excerpt, setExcerpt] = useState<Excerpt | null>(null)
  const admin = session.role === 'admin'
  const { data: status, reload } = useLoad(api.status, [])
  useEffect(() => {
    const t = window.setInterval(reload, 10_000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <Mark />
            <span className="text-lg font-bold">Echo</span>
            <span className="hidden text-xs text-slate-500 sm:inline dark:text-slate-400">Organizational memory</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span>
              {session.user} <Chip>{session.role}</Chip>
            </span>
            <button type="button" className={btn} onClick={onLogout}>
              Log out
            </button>
          </div>
          <div className="w-full">
            <StatusPill status={status} admin={admin} onChanged={reload} />
          </div>
        </div>
        <nav aria-label="Main" className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4">
          {PAGES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={page === id ? 'page' : undefined}
              onClick={() => setPage(id)}
              className={`border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-indigo-600 ${page === id ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'}`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        {page === 'discover' && <Home status={status} admin={admin} onOpen={setExcerpt} onChanged={reload} />}
        <div hidden={page !== 'ask'}>
          <Ask status={status} onOpen={setExcerpt} />
        </div>
        {page === 'library' && <Library status={status} admin={admin} onOpen={setExcerpt} onChanged={reload} />}
        {page === 'graph' && <Graph status={status} onOpen={setExcerpt} />}
        {page === 'facts' && <Facts status={status} onOpen={setExcerpt} />}
        {page === 'learning' && <LearningLab admin={admin} />}
        {page === 'timeline' && <Timeline status={status} onOpen={setExcerpt} />}
      </main>
      {excerpt && <SourceDrawer excerpt={excerpt} onClose={() => setExcerpt(null)} />}
    </div>
  )
}

export default function Echo() {
  const [session, setSession] = useState<Session | null>(getSession)
  useEffect(() => {
    setUnauthorizedHandler(() => setSession(null))
  }, [])
  if (!session) return <Login onLogin={setSession} />
  return (
    <Shell
      session={session}
      onLogout={() => {
        clearSession()
        setSession(null)
      }}
    />
  )
}
