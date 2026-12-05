import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Activity,
  Brain,
  Compass,
  FlaskConical,
  FolderOpen,
  History,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  X,
  type LucideIcon,
} from 'lucide-react'
import { api, errorMessage, type Session, type Status } from './echoApi.ts'
import { Mark } from './Login.tsx'
import { SourceDrawer, type Excerpt } from './SourceDrawer.tsx'
import { Banner, Button, Chip, Loading, Modal, focusRing, useLoad } from './ui.tsx'

const Ask = lazy(() => import('./Ask.tsx'))
const Facts = lazy(() => import('./Facts.tsx'))
const Graph = lazy(() => import('./Graph.tsx'))
const Home = lazy(() => import('./Home.tsx'))
const LearningLab = lazy(() => import('./LearningLab.tsx'))
const Library = lazy(() => import('./Library.tsx'))
const Timeline = lazy(() => import('./Timeline.tsx'))

const PAGES = [
  ['discover', 'Discover', Compass],
  ['ask', 'Ask Echo', MessageSquare],
  ['library', 'Library', FolderOpen],
  ['timeline', 'Memory timeline', History],
  ['graph', 'Knowledge graph', Network],
  ['facts', 'Fact memory', Brain],
  ['lab', 'Learning Lab', FlaskConical],
] as const satisfies readonly (readonly [string, string, LucideIcon])[]
type Page = (typeof PAGES)[number][0]

const parseHash = (): Page | null => {
  const id = window.location.hash.replace(/^#\/?/, '')
  return PAGES.find((p) => p[0] === id)?.[0] ?? null
}

/** Hash routes (#/ask ...): back/forward and shared links work; unknown hashes fall back to #/discover. */
function useRoute() {
  const [route, setRoute] = useState(() => {
    const page = parseHash() ?? 'discover'
    return { page, hasVisitedAsk: page === 'ask' }
  })
  useEffect(() => {
    if (!parseHash()) window.location.replace('#/discover')
    const on = () => {
      const page = parseHash() ?? 'discover'
      setRoute((previous) => ({ page, hasVisitedAsk: previous.hasVisitedAsk || page === 'ask' }))
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

function NavList({ page, onNavigate }: { page: Page; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main navigation" className="space-y-6 px-3">
      {([['Workspace', PAGES.slice(0, 3)], ['Explore memory', PAGES.slice(3)]] as const).map(([group, items]) => (
        <div key={group}>
          <p className="mb-1.5 px-3 text-xs font-semibold text-muted">{group}</p>
          <ul className="space-y-1">
            {items.map(([id, label, Icon]) => {
              const on = page === id
              return (
                <li key={id}>
                  <a href={`#/${id}`} aria-current={on ? 'page' : undefined} onClick={onNavigate}
                    className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-semibold transition-colors ${focusRing} ${on ? 'border-accent/20 bg-info-bg text-info-fg' : 'border-transparent text-muted hover:bg-subtle hover:text-fg'}`}>
                    <Icon size={18} aria-hidden="true" className="shrink-0" />
                    {label}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function Brand() {
  return (
    <div className="flex items-center gap-3 px-5">
      <Mark size={32} />
      <div className="leading-tight">
        <p className="text-lg font-bold">Echo</p>
        <p className="text-xs text-muted">Organizational memory</p>
      </div>
    </div>
  )
}

function WorkspaceStatus({ status, error, admin, onChanged }: { status?: Status; error?: string; admin: boolean; onChanged: () => void }) {
  const [note, setNote] = useState<{ text: string; failed?: boolean }>()
  const [retrying, setRetrying] = useState(false)
  const retry = async () => {
    setRetrying(true)
    try {
      const r = await api.retryEmbeddings()
      setNote({ text: r.queued ? `Queued ${r.queued} for indexing.` : 'There are no embeddings waiting to be retried.' })
      onChanged()
    } catch (e) {
      setNote({ text: errorMessage(e), failed: true })
    } finally {
      setRetrying(false)
    }
  }
  if (!status) return error ? <Banner tone="error">{error}</Banner> : <Loading label="Loading workspace status…" />
  const entries = [
    ['Library', `${status.documents} documents · ${status.projects} projects`],
    ['Retrieval', status.retrieval_mode],
    ['Generation', status.generation.model ? `${status.generation.provider} · ${status.generation.model}` : 'Search only'],
    ['Last model call', status.generation.health?.last_call_ok == null ? 'none yet' : status.generation.health.last_call_ok ? 'ok' : `failed (${status.generation.health.last_error_kind ?? 'error'})`],
    ['Embeddings', status.embedding.model ? `${status.embedded} of ${status.chunks} passages indexed` : 'Off'],
    ['Discovery queue', `${status.pending.discovery} pending`],
    ['Knowledge graph', status.graph?.enabled ? `${status.graph.nodes} nodes · ${status.graph.edges} edges` : 'Off'],
    ['Fact memory', status.facts?.enabled ? `${status.facts.facts} facts` : 'Off'],
  ]
  return (
    <div className="space-y-4">
      {error && <Banner tone="warn">{error} Showing the last available status.</Banner>}
      <dl className="divide-y divide-line rounded-xl border border-line">
        {entries.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-2.5 text-sm">
            <dt className="text-muted">{label}</dt>
            <dd className="break-words font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {admin && status.embedding.model && status.embedded < status.chunks && status.pending.embeddings === 0 && (
        <Button onClick={retry} loading={retrying}>
          Retry embeddings
        </Button>
      )}
      {note && <Banner tone={note.failed ? 'error' : 'ok'}>{note.text}</Banner>}
    </div>
  )
}

export default function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const { page, hasVisitedAsk } = useRoute()
  const [excerpt, setExcerpt] = useState<Excerpt | null>(null)
  const [menu, setMenu] = useState(false)
  const [showStatus, setShowStatus] = useState(false)
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  const admin = session.role === 'admin'
  const { data: status, error: statusError, reload } = useLoad(api.status, [])
  const [, title, PageIcon] = PAGES.find(([id]) => id === page)!
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) reload()
    }
    const t = window.setInterval(refresh, 10_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', refresh)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    document.title = `${title} · Echo`
    if (first.current) first.current = false
    else {
      window.scrollTo({ top: 0 })
      main.current?.focus({ preventScroll: true })
    }
  }, [title])

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          main.current?.focus()
        }}
        className={`sr-only z-50 rounded-lg bg-surface px-4 py-2 font-semibold text-accent shadow-lg focus:not-sr-only focus:fixed focus:top-2 focus:left-2 ${focusRing}`}
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-8 overflow-y-auto border-r border-line bg-surface py-6 lg:flex">
        <Brand />
        <NavList page={page} />
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line px-4 pt-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold" title={session.user}>{session.user}</p>
            <p className="text-xs text-muted">{admin ? 'Administrator' : 'Viewer'}</p>
          </div>
          <Button size="sm" variant="ghost" aria-label="Log out" title="Log out" onClick={onLogout}>
            <LogOut size={17} aria-hidden="true" />
          </Button>
        </div>
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
          <div className="mx-auto flex min-h-16 max-w-[78rem] items-center gap-2 px-4 py-2 sm:gap-3 sm:px-6 lg:px-8">
            <Button variant="ghost" className="lg:hidden" aria-label="Open navigation menu" aria-haspopup="dialog" onClick={() => setMenu(true)}>
              <Menu size={20} aria-hidden="true" />
            </Button>
            <PageIcon size={20} aria-hidden="true" className="hidden shrink-0 text-accent sm:block" />
            <h1 className="min-w-0 text-base leading-tight font-bold tracking-tight sm:text-xl">{title}</h1>
            <Button variant="secondary" size="sm" className="ml-auto shrink-0" aria-haspopup="dialog"
              aria-label="Workspace status" onClick={() => setShowStatus(true)}>
              <Activity size={16} aria-hidden="true" />
              <span>{statusError ? 'Status unavailable' : status?.generation.model ? (status.generation.health?.last_call_ok === false ? 'AI configured, last call failed' : 'AI enabled') : status ? 'Search only' : 'Status'}</span>
            </Button>
          </div>
        </header>

        <main id="main" ref={main} tabIndex={-1} className="mx-auto max-w-[78rem] px-4 py-5 outline-none sm:px-6 sm:py-7 lg:px-8">
          <Suspense fallback={<Loading label={`Loading ${title}…`} />}>
            {page === 'discover' && <Home status={status} admin={admin} onOpen={setExcerpt} onChanged={reload} />}
            <div hidden={page !== 'ask'}>
              {hasVisitedAsk && <Ask status={status} onOpen={setExcerpt} />}
            </div>
            {page === 'library' && <Library status={status} admin={admin} onOpen={setExcerpt} onChanged={reload} />}
            {page === 'graph' && <Graph status={status} onOpen={setExcerpt} />}
            {page === 'facts' && <Facts status={status} onOpen={setExcerpt} />}
            {page === 'lab' && <LearningLab admin={admin} />}
            {page === 'timeline' && <Timeline status={status} onOpen={setExcerpt} />}
          </Suspense>
        </main>
      </div>

      {menu && (
        <Modal label="Navigation" side="left" onClose={() => setMenu(false)}>
          <div className="flex h-full flex-col gap-6 py-5">
            <div className="flex items-start justify-between pr-3">
              <Brand />
              <Button variant="ghost" size="sm" aria-label="Close navigation menu" onClick={() => setMenu(false)}>
                <X size={18} aria-hidden="true" />
              </Button>
            </div>
            <NavList page={page} onNavigate={() => setMenu(false)} />
            <div className="mt-auto space-y-2 border-t border-line px-5 pt-4">
              <p className="truncate text-sm font-semibold">{session.user} <Chip>{session.role}</Chip></p>
              <Button variant="ghost" onClick={onLogout}><LogOut size={17} aria-hidden="true" /> Log out</Button>
            </div>
          </div>
        </Modal>
      )}
      {showStatus && (
        <Modal label="Workspace status" onClose={() => setShowStatus(false)}>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Workspace status</h2>
              <Button size="sm" variant="ghost" aria-label="Close workspace status" onClick={() => setShowStatus(false)}>
                <X size={18} aria-hidden="true" />
              </Button>
            </div>
            <WorkspaceStatus status={status} error={statusError} admin={admin} onChanged={reload} />
          </div>
        </Modal>
      )}
      {excerpt && <SourceDrawer excerpt={excerpt} onClose={() => setExcerpt(null)} />}
    </div>
  )
}
