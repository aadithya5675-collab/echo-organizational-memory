import { useEffect, useState } from 'react'
import { api, type VersionDetail } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { linkBtn, muted } from './ui.tsx'

const cache = new Map<string, Promise<VersionDetail>>()
const load = (vid: string) => {
  let p = cache.get(vid)
  if (!p) {
    p = api.version(vid)
    p.catch(() => cache.delete(vid))
    cache.set(vid, p)
  }
  return p
}

const toExcerpt = (v: VersionDetail): Excerpt => ({
  title: v.title,
  project: v.project,
  date: v.occurred_at,
  loc: `v${v.n}`,
  text: v.chunk_list.map((c) => c.text).join('\n\n'),
  version: v.n,
  status: v.status,
})

/** Version ids as links that open the source document in the drawer. */
export function SourceLinks({ ids, onOpen }: { ids: string[]; onOpen: (e: Excerpt) => void }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {ids.map((id) => (
        <SourceLink key={id} vid={id} onOpen={onOpen} />
      ))}
    </ul>
  )
}

function SourceLink({ vid, onOpen }: { vid: string; onOpen: (e: Excerpt) => void }) {
  const [v, setV] = useState<VersionDetail | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    load(vid).then(
      (d) => live && setV(d),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [vid])
  if (failed) return <li className={muted}>source unavailable</li>
  if (!v) return <li className={muted}>loading source…</li>
  return (
    <li>
      <button type="button" className={linkBtn} onClick={() => onOpen(toExcerpt(v))}>
        {v.title} <span className={muted}>· {v.occurred_at ?? 'undated'}</span>
      </button>
    </li>
  )
}
