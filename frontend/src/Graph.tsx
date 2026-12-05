import { useEffect, useMemo, useState } from 'react'
import { api, type GraphEdge, type GraphNode, type Status } from './echoApi.ts'
import type { Excerpt } from './SourceDrawer.tsx'
import { SourceLinks } from './SourceLinks.tsx'
import { Alert, Chip, Field, Spinner, input, muted, panel, useLoad } from './ui.tsx'

const W = 760
const H = 520
const PALETTE = ['#4f46e5', '#059669', '#d97706', '#e11d48', '#0284c7', '#7c3aed', '#0d9488', '#ea580c']
const colorOf = (project: string | undefined) => {
  if (!project) return '#64748b'
  let h = 0
  for (const ch of project) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]
}

/** Circle start + fixed number of spring/repulsion steps; computed once per data set. */
function layout(nodes: GraphNode[], edges: GraphEdge[]): Map<string, { x: number; y: number }> {
  const n = nodes.length
  const p = nodes.map((_, i) => ({
    x: W / 2 + Math.cos((2 * Math.PI * i) / n) * 200,
    y: H / 2 + Math.sin((2 * Math.PI * i) / n) * 200,
  }))
  const idx = new Map(nodes.map((nd, i) => [nd.id, i]))
  const links = edges.flatMap((e) => {
    const a = idx.get(e.source)
    const b = idx.get(e.target)
    return a === undefined || b === undefined ? [] : [[a, b] as const]
  })
  // Fruchterman–Reingold: ideal edge length scales with the area per node, so spacing adapts to the node count.
  const kOpt = 0.75 * Math.sqrt((W * H) / Math.max(n, 1))
  const steps = 300
  for (let it = 0; it < steps; it++) {
    const temp = 40 * (1 - it / steps) + 0.5
    const f = p.map(() => ({ x: 0, y: 0 }))
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = p[i].x - p[j].x || 0.01
        const dy = p[i].y - p[j].y || 0.01
        const d = Math.max(Math.hypot(dx, dy), 1)
        const rep = (kOpt * kOpt) / d
        f[i].x += (dx / d) * rep
        f[i].y += (dy / d) * rep
        f[j].x -= (dx / d) * rep
        f[j].y -= (dy / d) * rep
      }
    for (const [a, b] of links) {
      const dx = p[b].x - p[a].x
      const dy = p[b].y - p[a].y
      const d = Math.max(Math.hypot(dx, dy), 1)
      const att = (d * d) / kOpt
      f[a].x += (dx / d) * att
      f[a].y += (dy / d) * att
      f[b].x -= (dx / d) * att
      f[b].y -= (dy / d) * att
    }
    for (let i = 0; i < n; i++) {
      f[i].x += (W / 2 - p[i].x) * 0.35 // gravity keeps separate clusters close together
      f[i].y += (H / 2 - p[i].y) * 0.35
      const m = Math.hypot(f[i].x, f[i].y) || 1
      p[i].x += (f[i].x / m) * Math.min(m, temp)
      p[i].y += (f[i].y / m) * Math.min(m, temp)
    }
  }
  // fit the result into the canvas (no hard walls during the simulation)
  const xs = p.map((q) => q.x)
  const ys = p.map((q) => q.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const s = Math.min((W - 120) / Math.max(x1 - x0, 1), (H - 60) / Math.max(y1 - y0, 1))
  return new Map(nodes.map((nd, i) => [nd.id, { x: 60 + (p[i].x - x0) * s, y: 30 + (p[i].y - y0) * s }]))
}

export default function Graph({ status, onOpen }: { status: Status | undefined; onOpen: (e: Excerpt) => void }) {
  const [project, setProject] = useState('')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const { data, error, loading, reload } = useLoad(() => api.graph(project || undefined, 150), [project])

  const empty = !!data?.enabled && data.nodes.length === 0
  useEffect(() => {
    if (!empty) return
    const t = window.setInterval(reload, 10_000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty])

  // entities with no relation among the shown ones add clutter, not information
  const nodes = useMemo(() => {
    const all = data?.nodes.slice(0, 150) ?? []
    const ids = new Set(all.map((x) => x.id))
    const es = (data?.edges ?? []).filter((e) => ids.has(e.source) && ids.has(e.target))
    // connected components; isolated entities and pairs are hidden (clusters of 3+ carry the structure)
    const parent = new Map(all.map((x) => [x.id, x.id]))
    const find = (a: string): string => (parent.get(a) === a ? a : find(parent.get(a)!))
    for (const e of es) parent.set(find(e.source), find(e.target))
    const size = new Map<string, number>()
    for (const x of all) size.set(find(x.id), (size.get(find(x.id)) ?? 0) + 1)
    return all.filter((x) => (size.get(find(x.id)) ?? 0) >= 3)
  }, [data])
  const pos = useMemo(() => layout(nodes, data?.edges ?? []), [nodes, data])
  const projects = useMemo(() => [...new Set(nodes.flatMap((n) => n.projects))].sort(), [nodes])
  const maxDeg = Math.max(1, ...nodes.map((n) => n.degree))
  const needle = q.trim().toLowerCase()
  const match = (n: GraphNode) => !needle || n.id.toLowerCase().includes(needle)
  const selected = nodes.find((n) => n.id === sel)
  const touching = (data?.edges ?? []).filter((e) => selected && (e.source === selected.id || e.target === selected.id))
  const g = status?.graph

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Knowledge graph</h2>
        <p className={`text-sm ${muted}`}>
          Entities and relations extracted by AI from the documents. Click an entity to see where it comes from.
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && !data.enabled && (
        <Alert tone="neutral">
          Knowledge graph is off on this deployment (local AI only){data.reason ? ` — ${data.reason}` : ''}
        </Alert>
      )}
      {empty && (
        <Alert tone="info">
          <span aria-live="polite" className="flex items-center gap-2">
            <Spinner /> Building the knowledge graph in the background ({g?.indexed_versions ?? 0} of {status?.versions ?? '?'}{' '}
            versions indexed). This page refreshes every 10 seconds.
          </span>
          {g?.last_error && <span className="mt-1 block text-xs">Last error: {g.last_error}</span>}
        </Alert>
      )}
      {loading && !data && (
        <p className={`flex items-center gap-2 text-sm ${muted}`}>
          <Spinner /> Loading graph…
        </p>
      )}
      {nodes.length > 0 && (
        <>
          <div className={`${panel} grid gap-3 sm:grid-cols-2`}>
            <Field label="Project">
              <select className={input} value={project} onChange={(e) => (setProject(e.target.value), setSel(null))}>
                <option value="">All projects</option>
                {status?.project_names.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Find entity">
              <input className={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name" />
            </Field>
          </div>
          <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
            <div className={`${panel} !p-2`}>
              <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="group" aria-label={`Knowledge graph, ${nodes.length} entities`}>
                {(data?.edges ?? []).map((e, i) => {
                  const a = pos.get(e.source)
                  const b = pos.get(e.target)
                  if (!a || !b) return null
                  const on = selected && (e.source === selected.id || e.target === selected.id)
                  return (
                    <line
                      key={i}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      className={on ? 'stroke-indigo-600 dark:stroke-indigo-300' : 'stroke-slate-300 dark:stroke-slate-700'}
                      strokeWidth={on ? 2 : 1}
                    />
                  )
                })}
                {nodes.map((n) => {
                  const p = pos.get(n.id)!
                  const r = 5 + (11 * n.degree) / maxDeg
                  const dim = !match(n)
                  return (
                    <g
                      key={n.id}
                      transform={`translate(${p.x} ${p.y})`}
                      opacity={dim ? 0.15 : 1}
                      tabIndex={0}
                      role="button"
                      aria-label={`${n.id}${n.type ? `, ${n.type}` : ''}, ${n.degree} connections`}
                      aria-pressed={sel === n.id}
                      className="cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-600"
                      onClick={() => setSel(n.id)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setSel(n.id))}
                      onMouseEnter={() => setHover(n.id)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={() => setHover(n.id)}
                      onBlur={() => setHover(null)}
                    >
                      <circle r={r} fill={colorOf(n.projects[0])} className={sel === n.id ? 'stroke-slate-900 dark:stroke-white' : 'stroke-white dark:stroke-slate-900'} strokeWidth={sel === n.id ? 3 : 1.5} />
                      {(needle ? !dim : n.degree >= maxDeg / 3 || hover === n.id) && (
                        <text y={-r - 3} textAnchor="middle" fontSize="10" className="pointer-events-none fill-slate-800 dark:fill-slate-100">
                          {n.id.slice(0, 28)}
                        </text>
                      )}
                    </g>
                  )
                })}
              </svg>
              <p className={`px-2 pb-1 text-xs ${muted}`} aria-live="polite">
                {hover ? `${hover}${nodes.find((n) => n.id === hover)?.type ? ` · ${nodes.find((n) => n.id === hover)?.type}` : ''}` : `${nodes.length} entities · ${data?.edges.length ?? 0} relations`}
              </p>
              <ul className="flex flex-wrap gap-3 px-2 pb-1 text-xs" aria-label="Legend: project colours">
                {projects.map((p) => (
                  <li key={p} className="flex items-center gap-1">
                    <span className="inline-block h-3 w-3 rounded-full" style={{ background: colorOf(p) }} aria-hidden="true" /> {p}
                  </li>
                ))}
              </ul>
            </div>
            <aside className={`${panel} text-sm`} aria-label="Entity details" aria-live="polite">
              {!selected && <p className={muted}>Select an entity to see its description, relations and sources.</p>}
              {selected && (
                <div className="space-y-3">
                  <div>
                    <h3 className="font-semibold break-words">{selected.id}</h3>
                    {selected.type && <Chip>{selected.type}</Chip>}
                  </div>
                  {selected.description && <p className="leading-relaxed">{selected.description}</p>}
                  <div className="flex flex-wrap gap-1">
                    {selected.projects.map((p) => (
                      <Chip key={p}>{p}</Chip>
                    ))}
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">Relations ({touching.length})</h4>
                    <ul className="mt-1 space-y-1">
                      {touching.map((e, i) => (
                        <li key={i}>
                          {e.source} → {e.target}
                          {e.description && <span className={muted}> — {e.description}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">Sources</h4>
                    <SourceLinks ids={selected.versions.slice(0, 10)} onOpen={onOpen} />
                  </div>
                </div>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  )
}
