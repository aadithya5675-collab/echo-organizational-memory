import { useState } from 'react'
import { api, errorMessage, type Learning, type Manifest, type Review } from './echoApi.ts'
import { Download } from 'lucide-react'
import { Banner, Button, Card, Chip, Loading, PageIntro, eyebrow, input, mono, muted, useLoad } from './ui.tsx'

const short = (h: string | undefined | null) => (h ? h.slice(0, 12) : '—')
const cell = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2 text-sm">
      <dt className={`${muted} min-w-36`}>{k}</dt>
      <dd className="min-w-0 font-mono text-[0.8125rem] break-all">{children}</dd>
    </div>
  )
}

function PolicySection({ data, admin, onChanged }: { data: Learning; admin: boolean; onChanged: () => void }) {
  const [pick, setPick] = useState(data.active_policy ?? data.policies[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const chosen = data.policies.find((p) => p.id === pick)
  const set = async (id: string | null, experiment = false) => {
    if (experiment && chosen && !window.confirm(
      `Policy "${chosen.id}" was ${chosen.status} by measurement${chosen.reason ? `: ${chosen.reason}` : ''}.

` +
        'Activating it changes the discovery judge for every scan and is recorded as an experiment. Continue?')) return
    setBusy(true)
    setErr('')
    try {
      await api.setPolicy(id, experiment)
      onChanged()
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="space-y-3" aria-label="Active judge policy">
      <h3 className="text-lg font-semibold">Active judge policy</h3>
      <p className="text-sm">
        Chosen: <Chip>{data.active_policy ?? 'none (no worked examples)'}</Chip>
        {data.experiment && <Chip tone="warning">experiment</Chip>}
      </p>
      <p className="text-sm">
        Effective (used by discovery): <Chip>{data.effective_policy ?? 'none'}</Chip>{' '}
        <span className={muted}>
          source: {data.override_source === 'env' ? 'ECHO_POLICY environment override' : data.override_source === 'file' ? 'admin choice' : 'none'}
        </span>
      </p>
      <p className="text-sm">
        Precision verifier (checks each candidate before a card is written):{' '}
        <Chip>{data.verifier?.enabled ? `on${data.verifier.set ? ` · examples ${data.verifier.set}` : ' · no examples'}` : 'off'}</Chip>
      </p>
      {data.override_source === 'env' && data.effective_policy !== data.active_policy && (
        <Banner tone="warn">The ECHO_POLICY environment variable overrides the choice made here.</Banner>
      )}
      {admin && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium ">Policy</span>
            <select className={input} value={pick} onChange={(e) => setPick(e.target.value)} disabled={data.policies.length === 0}>
              {data.policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id}
                </option>
              ))}
            </select>
          </label>
          {chosen?.status === 'promoted' ? (
            <Button variant="primary" loading={busy} disabled={pick === data.active_policy} onClick={() => set(pick)}>
              Activate
            </Button>
          ) : (
            <Button loading={busy} disabled={!pick || pick === data.active_policy} onClick={() => set(pick, true)}>
              Activate as experiment
            </Button>
          )}
          <Button disabled={busy || data.active_policy === null} onClick={() => set(null)}>
            Roll back to none
          </Button>
        </div>
      )}
      {err && <Banner tone="error">{err}</Banner>}
      {data.policies.length === 0 ? (
        <p className={`text-sm ${muted}`}>No policies available.</p>
      ) : (
        <ul className="space-y-2">
          {data.policies.map((p) => (
            <li key={p.id} className="rounded-lg border border-line p-3">
              <p className="text-sm font-semibold">
                {p.id} <Chip tone={p.status === 'promoted' ? 'success' : p.status === 'rejected' ? 'danger' : 'warning'}>{p.status}</Chip>{' '}
                {p.id === data.active_policy && <Chip tone="success">active</Chip>}
              </p>
              {p.reason && (
                <p className="mt-1 text-sm">
                  {p.reason}
                  {p.evidence && <span className={`font-mono text-xs ${muted}`}> ({p.evidence})</span>}
                </p>
              )}
              <dl className="mt-1 space-y-0.5">
                <Row k="Source file">{p.source.file}</Row>
                <Row k="Source rows">{p.source.rows}</Row>
                <Row k="Dataset id">{p.source.dataset_id || '—'}</Row>
                <Row k="Run id">{p.source.run_id || '—'}</Row>
                <Row k="Worked examples">{p.examples}</Row>
                <Row k="Examples SHA-256">
                  <span title={p.examples_sha256}>{short(p.examples_sha256)}</span>
                </Row>
                <Row k="Created">{p.created_at}</Row>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function RunSection({ m }: { m: Manifest }) {
  const q = m.platform_quality
  return (
    <Card className="space-y-3" aria-label="Adaption run">
      <h3 className="text-lg font-semibold">Adaption run</h3>
      {!m.dataset_id && !m.run_id ? (
        <p className={`text-sm ${muted}`}>No adaptation run recorded (adapt/manifest.json is absent or empty).</p>
      ) : (
        <dl className="space-y-0.5">
          {m.task && <Row k="Task">{m.task}</Row>}
          <Row k="Dataset id">{m.dataset_id ?? '—'}</Row>
          <Row k="Seed rows">{m.seed_rows ?? '—'} (ingested {m.ingested_rows ?? '—'})</Row>
          <Row k="Seed SHA-256">
            <span title={m.seed_sha256}>{short(m.seed_sha256)}</span>
          </Row>
          <Row k="Quotes">
            {m.quotes?.length
              ? m.quotes.map((x) => `${x.estimated_credits} credits (expand ${x.expand_similar_rows} rows)`).join(' · ')
              : '—'}
          </Row>
          <Row k="Run id">{m.run_id ?? 'not started'}</Row>
          {m.run_quote_credits !== undefined && <Row k="Run quote">{m.run_quote_credits} credits</Row>}
          <Row k="Original → adapted → accepted">
            {m.seed_rows ?? '—'} → {m.adapted_rows ?? 'not received yet'} → {m.accepted_rows ?? '—'}
            {m.rejected_rows !== undefined && ` (${m.rejected_rows} rejected)`}
          </Row>
          {m.adapted_sha256 && (
            <Row k="Adapted SHA-256">
              <span title={m.adapted_sha256}>{short(m.adapted_sha256)}</span>
            </Row>
          )}
          <Row k="Platform quality">
            {q ? (
              <>
                {q.status}
                {q.score_before !== undefined && q.score_after !== undefined && ` · ${q.score_before} → ${q.score_after}`}
                {q.improvement_percent !== undefined && ` (${q.improvement_percent}%)`}
              </>
            ) : (
              'not reported'
            )}
          </Row>
          {m.custom_eval && (
            <Row k="Custom eval">
              <pre className="overflow-x-auto text-xs whitespace-pre-wrap">{JSON.stringify(m.custom_eval, null, 2)}</pre>
            </Row>
          )}
        </dl>
      )}
      {m.events && m.events.length > 0 && (
        <div>
          <h4 className={eyebrow}>Event log</h4>
          <ul className="mt-1 space-y-0.5 text-sm">
            {m.events.map((e, i) => (
              <li key={i}>
                <span className={`text-xs ${muted}`}>{e.at}</span> <span className="font-medium">{e.event}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

function ResultsSection({ results }: { results: Learning['results'] }) {
  return (
    <Card className="space-y-3" aria-label="Measured results">
      <h3 className="text-lg font-semibold">Measured results</h3>
      {results.length === 0 && <p className={`text-sm ${muted}`}>No held-out comparison recorded yet</p>}
      {results.map((r, i) => {
        const table = Array.isArray(r.table) ? r.table : []
        const cols = table.length ? Object.keys(table[0]) : []
        return (
          <div key={i} className="space-y-2">
            {r.title && <h4 className="text-sm font-semibold">{String(r.title)}</h4>}
            {r.notes && <p className="text-sm whitespace-pre-wrap">{String(r.notes)}</p>}
            {cols.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-sm">
                  <thead className="bg-subtle text-xs text-muted uppercase">
                    <tr>
                      {cols.map((c) => (
                        <th key={c} scope="col" className="px-3 py-2 font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.map((row, j) => (
                      <tr key={j} className="border-t border-line">
                        {cols.map((c) => (
                          <td key={c} className={`px-3 py-2 ${typeof row[c] === 'number' ? mono : ''}`}>
                            {cell(row[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!r.title && !r.notes && cols.length === 0 && (
              <pre className="overflow-x-auto text-xs whitespace-pre-wrap">{JSON.stringify(r, null, 2)}</pre>
            )}
          </div>
        )
      })}
    </Card>
  )
}

function ReviewsSection({ admin }: { admin: boolean }) {
  const { data, error, loading, reload } = useLoad(api.reviews, [])
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const approve = async (id: string) => {
    setErr('')
    try {
      await api.approveReview(id)
      reload()
    } catch (e) {
      setErr(errorMessage(e))
    }
  }
  const download = async () => {
    setErr('')
    try {
      const r = await api.exportReviews()
      setNote(`${r.rows.length} rows. ${r.note}`)
      const blob = new Blob([r.rows.map((x) => JSON.stringify(x)).join('\n') + '\n'], { type: 'application/x-ndjson' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'echo-approved-reviews.jsonl'
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) {
      setErr(errorMessage(e))
    }
  }
  return (
    <Card className="space-y-3" aria-label="Reviewer corrections" aria-busy={loading}>
      <h3 className="text-lg font-semibold">Reviewer corrections</h3>
      <p className={`text-sm ${muted}`}>
        Corrections never change sources or retrain anything automatically; an operator approves and exports them.
      </p>
      {(error || err) && <Banner tone="error">{error || err}</Banner>}
      <div aria-live="polite">
        {loading && !data && <Loading label="Loading reviews…" />}
        {data && data.length === 0 && <p className={`text-sm ${muted}`}>No reviews yet.</p>}
      </div>
      <ul className="space-y-2">
        {data?.map((r: Review) => (
          <li key={r.id} className="rounded-lg border border-line p-3 text-sm">
            <p className="font-semibold">{r.card.insight?.headline || `Related record: ${r.card.old.title}`}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2">
              <Chip tone={r.verdict === 'correct' ? 'success' : 'danger'}>
                {r.verdict}
              </Chip>
              {r.corrected_relation && <Chip>corrected to {r.corrected_relation}</Chip>}
              <Chip tone={r.approved_by ? 'success' : 'warning'}>
                {r.approved_by ? `approved by ${r.approved_by}` : 'pending approval'}
              </Chip>
            </p>
            {r.reason && <p className="mt-1 whitespace-pre-wrap">{r.reason}</p>}
            <p className={`mt-1 text-xs ${muted}`}>
              reviewed by {r.reviewer} · {r.created_at}
            </p>
            {admin && !r.approved_by && (
              <Button size="sm" className="mt-2" onClick={() => approve(r.id)}>
                Approve
              </Button>
            )}
          </li>
        ))}
      </ul>
      {admin && (
        <div className="space-y-2">
          <Button onClick={download}>
            <Download size={16} aria-hidden="true" /> Download approved rows (JSONL)
          </Button>
          {note && (
            <p className={`text-sm ${muted}`} aria-live="polite">
              {note}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

const KPI_UNSET = 'not reported'

/** Held-out precision: the best row, NAMED (condition id + mode), so a baseline win is never read as the policy's. */
function heldoutPrecision(results: Learning['results']): string | null {
  // results arrive sorted by file name, so the last held-out entry is the newest run; earlier runs are superseded
  const latest = results.filter((r) => /held-?out/i.test(String(r.title ?? ''))).at(-1)
  const rows = (latest && Array.isArray(latest.table) ? latest.table : [])
    .flatMap((row) => {
      const k = Object.keys(row).find((x) => /precision/i.test(x))
      return k !== undefined && typeof row[k] === 'number' ? [{ p: row[k] as number, row }] : []
    })
  if (!rows.length) return null
  const best = rows.reduce((a, b) => (b.p > a.p ? b : a))
  const cond = String(best.row.condition ?? '').split(':')[0] || '?'
  return `best ${best.p} = condition ${cond}${best.row.mode ? `, ${String(best.row.mode)}` : ''} (of ${rows.length})`
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const unset = value === KPI_UNSET
  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
      <dt className={eyebrow}>{label}</dt>
      <dd className={`mt-1 font-mono text-sm [overflow-wrap:anywhere] ${unset ? muted : 'font-medium'}`}>{value}</dd>
      {hint && <dd className={`mt-0.5 text-xs ${muted}`}>{hint}</dd>}
    </div>
  )
}

function KpiRow({ data }: { data: Learning }) {
  const m = data.manifest
  const q = m.platform_quality
  const quality = q
    ? [q.status, q.score_before !== undefined && q.score_after !== undefined ? `${q.score_before} → ${q.score_after}` : '']
        .filter(Boolean)
        .join(' · ')
    : KPI_UNSET
  const precision = heldoutPrecision(data.results)
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Key figures">
      <Kpi label="Active policy" value={data.active_policy ?? 'none'} />
      <Kpi label="Adaption dataset / run" value={m.dataset_id || m.run_id ? `${short(m.dataset_id)} / ${short(m.run_id)}` : KPI_UNSET} />
      <Kpi label="Platform quality" value={quality} />
      <Kpi label="Held-out precision" value={precision ?? KPI_UNSET} hint={precision ? 'see Measured results for each condition' : undefined} />
    </dl>
  )
}

export default function LearningLab({ admin }: { admin: boolean }) {
  const { data, error, loading, reload } = useLoad(api.learning, [])
  const g = data?.generation
  return (
    <div className="space-y-6" aria-busy={loading}>
      <PageIntro>How the discovery judge is adapted and measured. Nothing here changes your sources.</PageIntro>
      {error && <Banner tone="error">{error}</Banner>}
      <div aria-live="polite">{loading && !data && <Loading label="Loading…" />}</div>
      {data && (
        <>
          <KpiRow data={data} />
          <PolicySection data={data} admin={admin} onChanged={reload} />
          <RunSection m={data.manifest} />
          <ResultsSection results={data.results} />
          <ReviewsSection admin={admin} />
          <p className={`font-mono text-xs ${muted}`}>
            Provider: {g?.provider ?? '—'}
            {g?.model ? ` · ${g.model}` : ''}
            {g?.reason ? ` (${g.reason})` : ''}
            {g?.usage &&
              ` · ${g.usage.calls} calls (${g.usage.failed} failed) · ${g.usage.prompt_tokens} prompt / ${g.usage.completion_tokens} completion tokens`}
          </p>
        </>
      )}
    </div>
  )
}
