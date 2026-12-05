import { api, type Change } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { Banner, Chip, Loading, citeBtn, muted, useLoad } from './ui.tsx'

const KIND: Record<Change['kind'], 'warning' | 'success' | 'danger' | 'neutral'> = {
  changed: 'warning',
  added: 'success',
  removed: 'danger',
  unchanged: 'neutral',
}

/** AI-compared difference between two versions of one document; badges open the cited excerpts. */
export function Changes({ docId, from, to, onOpen }: { docId: string; from?: string; to?: string; onOpen: (e: Excerpt) => void }) {
  const { data, error, loading } = useLoad(() => api.changes(docId, from, to), [docId, from, to])
  if (error) return <Banner tone="error">{error}</Banner>
  if (loading || !data) return <Loading label="Comparing versions… this can take up to 20 seconds the first time." />

  const badges = (ids: string[]) =>
    ids.map((id) => {
      const s = data.sources[id]
      const v = id.startsWith('A') ? data.from : data.to
      return s ? (
        <button
          key={id}
          type="button"
          aria-label={`Open excerpt ${id}`}
          onClick={() => onOpen({ label: id, title: v.title, project: v.project, date: v.occurred_at, loc: s.loc, text: s.text, status: v.status, version: v.n })}
          className={`mr-1 ${citeBtn}`}
        >
          [{id}]
        </button>
      ) : (
        <span key={id} className="mr-1 text-xs">
          [{id}]
        </span>
      )
    })

  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold">
        What changed between v{data.from.n} and v{data.to.n}
      </h4>
      <p className={`text-xs ${muted}`}>AI-compared — possible changes, check the cited sources.</p>
      {data.summary && <p className="text-sm">{data.summary}</p>}
      {data.changes.length === 0 ? (
        <p className={`text-sm ${muted}`}>{data.generated ? 'No differences reported.' : 'No AI comparison available.'}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="bg-subtle text-xs uppercase">
              <tr>
                <th scope="col" className="px-3 py-2">Aspect</th>
                <th scope="col" className="px-3 py-2">Before (v{data.from.n})</th>
                <th scope="col" className="px-3 py-2">After (v{data.to.n})</th>
              </tr>
            </thead>
            <tbody>
              {data.changes.map((c, i) => (
                <tr key={i} className="border-t border-line align-top">
                  <td className="px-3 py-2">
                    <span className="font-medium">{c.aspect}</span>
                    <br />
                    <Chip tone={KIND[c.kind]}>{c.kind}</Chip>
                  </td>
                  <td className="px-3 py-2">
                    {c.before ?? '—'} {badges(c.before_ids)}
                  </td>
                  <td className="px-3 py-2">
                    {c.after ?? '—'} {badges(c.after_ids)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
