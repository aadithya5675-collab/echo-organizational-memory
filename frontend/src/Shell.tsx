import { useEffect, useRef, useState } from 'react'
import {
  Brain,
  Compass,
  Cpu,
  Database,
  FlaskConical,
  FolderOpen,
  History,
  LogOut,
  Menu,
  MessageSquare,
  Network,
  Sparkles,
  Layers,
  X,
  type LucideIcon,
} from 'lucide-react'
import { api, errorMessage, type Session, type Status } from './echoApi.ts'
import Ask from './Ask.tsx'
import Facts from './Facts.tsx'
import Graph from './Graph.tsx'
import Home from './Home.tsx'
import LearningLab from './LearningLab.tsx'
import Library from './Library.tsx'
import { Mark } from './Login.tsx'
import { SourceDrawer, type Excerpt } from './SourceDrawer.tsx'
import Timeline from './Timeline.tsx'
import { Button, Chip, Modal, focusRing, useLoad } from './ui.tsx'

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
function useRoute(): Page {
  const [page, setPage] = useState<Page>(() => parseHash() ?? 'discover')
  useEffect(() => {
    if (!parseHash()) window.location.replace('#/discover')
    const on = () => setPage(parseHash() ?? 'discover')
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return page
}

function NavList({ page, onNavigate }: { page: Page; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="px-3">
      <ul className="space-y-1">
        {PAGES.map(([id, label, Icon]) => {
          const on = page === id
          return (
            <li key={id}>
              <a
                href={`#/${id}`}
                aria-current={on ? 'page' : undefined}
                onClick={onNavigate}
                className={`relative flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors duration-150 ease-out ${focusRing} ${on ? 'bg-linear-to-r from-secondary-strong to-primary text-on-primary shadow-sm' : 'text-muted hover:bg-subtle hover:text-fg'}`}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
                {on && <span className="absolute inset-y-2 -left-3 w-1 rounded-r bg-primary" aria-hidden="true" />}
              </a>
            </li>
          )
        })}
      </ul>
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

function StatusPills({ status, admin, onChanged }: { status: Status | undefined; admin: boolean; onChanged: () => void }) {
  const [note, setNote] = useState('')
  if (!status) return null
  const aiOn = !!status.generation.model
  const ai = aiOn ? `${status.generation.provider} · ${status.generation.model}` : 'AI off — search only'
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
    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible" role="status" aria-label="Library status">
      <Chip className="shrink-0" icon={Database} title="Documents and projects in the library">
        <span className="whitespace-nowrap">{status.documents} docs · {status.projects} projects</span>
      </Chip>
      <Chip className="shrink-0" icon={Layers} title="Passages with an embedding / total passages">
        <span className="whitespace-nowrap"><span className="font-mono">{status.embedded}/{status.chunks}</span> passages embedded</span>
      </Chip>
      <Chip className="shrink-0" icon={Sparkles} title="Retrieval mode">
        <span className="whitespace-nowrap">{status.retrieval_mode}</span>
      </Chip>
      <Chip className="shrink-0" icon={Network} title="Knowledge graph">
        <span className="whitespace-nowrap">{status.graph?.enabled ? `graph: ${status.graph.nodes} nodes · ${status.graph.edges} edges` : 'graph off'}</span>
      </Chip>
      <Chip className="shrink-0" icon={Brain} title="Fact memory">
        <span className="whitespace-nowrap">{status.facts?.enabled ? `${status.facts.facts} facts` : 'facts off'}</span>
      </Chip>
      <Chip className="shrink-0" icon={Cpu} tone={aiOn ? 'info' : 'warning'} title={aiOn ? 'AI provider and model' : 'No AI model configured: answers are search results only'}>
        <span className="whitespace-nowrap">AI: {ai}</span>
      </Chip>
      {admin && status.embedded < status.chunks && status.pending.embeddings === 0 && (
        <Button size="sm" onClick={retry}>
          Retry embeddings
        </Button>
      )}
      {note && <span className="text-xs">{note}</span>}
    </div>
  )
}

export default function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const page = useRoute()
  const [excerpt, setExcerpt] = useState<Excerpt | null>(null)
  const [menu, setMenu] = useState(false)
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  const admin = session.role === 'admin'
  const { data: status, reload } = useLoad(api.status, [])
  const title = PAGES.find((p) => p[0] === page)![1]
  useEffect(() => {
    const t = window.setInterval(reload, 10_000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    document.title = `${title} · Echo`
    if (first.current) first.current = false
    else main.current?.focus({ preventScroll: true }) // announce the new page to keyboard and screen-reader users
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
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col gap-6 overflow-y-auto border-r border-line bg-surface py-5 lg:flex">
        <Brand />
        <NavList page={page} />
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
          <div className="mx-auto flex max-w-[75rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
            <Button variant="ghost" className="lg:hidden" aria-label="Open navigation menu" aria-haspopup="dialog" onClick={() => setMenu(true)}>
              <Menu size={20} aria-hidden="true" />
            </Button>
            <h1 className="text-lg font-bold lg:text-xl">{title}</h1>
            <div className="ml-auto flex items-center gap-2 text-sm">
              <span className="hidden sm:inline">{session.user}</span>
              <Chip tone="info">{session.role}</Chip>
              <Button variant="secondary" size="sm" onClick={onLogout}>
                <LogOut size={16} aria-hidden="true" /> Log out
              </Button>
            </div>
            <div className="w-full">
              <StatusPills status={status} admin={admin} onChanged={reload} />
            </div>
          </div>
        </header>

        <main id="main" ref={main} tabIndex={-1} className="mx-auto max-w-[75rem] px-4 py-6 outline-none sm:px-6">
          {page === 'discover' && <Home status={status} admin={admin} onOpen={setExcerpt} onChanged={reload} />}
          <div hidden={page !== 'ask'}>
            <Ask status={status} onOpen={setExcerpt} />
          </div>
          {page === 'library' && <Library status={status} admin={admin} onOpen={setExcerpt} onChanged={reload} />}
          {page === 'graph' && <Graph status={status} onOpen={setExcerpt} />}
          {page === 'facts' && <Facts status={status} onOpen={setExcerpt} />}
          {page === 'lab' && <LearningLab admin={admin} />}
          {page === 'timeline' && <Timeline status={status} onOpen={setExcerpt} />}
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
          </div>
        </Modal>
      )}
      {excerpt && <SourceDrawer excerpt={excerpt} onClose={() => setExcerpt(null)} />}
    </div>
  )
}
