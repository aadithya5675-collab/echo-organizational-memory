import { useState } from 'react'
import { api, errorMessage, type Learning, type Manifest, type Review } from './echoApi.ts'
import { Alert, Chip, Spinner, btn, btnPrimary, input, muted, panel, useLoad } from './ui.tsx'

const short = (h: string | undefined | null) => (h ? h.slice(0, 12) : '—')
const cell = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2 text-sm">
      <dt className={`${muted} min-w-36`}>{k}</dt>
      <dd className="min-w-0 break-all">{children}</dd>
    </div>
  )
}

function PolicySection({ data, admin, onChanged }: { data: Learning; admin: boolean; onChanged: () => void }) {
  const [pick, setPick] = useState(data.active_policy ?? data.policies[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = async (id: string | null) => {
    setBusy(true)
    setErr('')
    try {
      await api.setPolicy(id)
      onChanged()
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={`${panel} space-y-3`} aria-label="Active judge policy">
      <h3 className="text-base font-semibold">Active judge policy</h3>
      <p className="text-sm">
        Current: <Chip>{data.active_policy ?? 'none (no worked examples)'}</Chip>
      </p>
      {admin && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700 dark:text-slate-300">Policy</span>
            <select className={input} value={pick} onChange={(e) => setPick(e.target.value)} disabled={data.policies.length === 0}>
              {data.policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={btnPrimary} disabled={busy || !pick || pick === data.active_policy} onClick={() => set(pick)}>
            Activate
          </button>
          <button type="button" className={btn} disabled={busy || data.active_policy === null} onClick={() => set(null)}>
            Roll back to none
          </button>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
      {data.policies.length === 0 ? (
        <p className={`text-sm ${muted}`}>No policies available.</p>
      ) : (
        <ul className="space-y-2">
          {data.policies.map((p) => (
            <li key={p.id} className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
              <p className="text-sm font-semibold">
                {p.id} {p.id === data.active_policy && <Chip className="!bg-emerald-100 !text-emerald-900">active</Chip>}
              </p>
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
    </section>
  )
}

function RunSection({ m }: { m: Manifest }) {
  const q = m.platform_quality
  return (
    <section className={`${panel} space-y-3`} aria-label="Adaption run">
      <h3 className="text-base font-semibold">Adaption run</h3>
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
          <Row k="Adapted rows">{m.adapted_rows ?? 'not received yet'}</Row>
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
          <h4 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">Event log</h4>
          <ul className="mt-1 space-y-0.5 text-sm">
            {m.events.map((e, i) => (
              <li key={i}>
                <span className={`text-xs ${muted}`}>{e.at}</span> <span className="font-medium">{e.event}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function ResultsSection({ results }: { results: Learning['results'] }) {
  return (
    <section className={`${panel} space-y-3`} aria-label="Measured results">
      <h3 className="text-base font-semibold">Measured results</h3>
      {results.length === 0 && <p className={`text-sm ${muted}`}>No held-out comparison recorded yet</p>}
      {results.map((r, i) => {
        const table = Array.isArray(r.table) ? r.table : []
        const cols = table.length ? Object.keys(table[0]) : []
        return (
          <div key={i} className="space-y-2">
            {r.title && <h4 className="text-sm font-semibold">{String(r.title)}</h4>}
            {r.notes && <p className="text-sm whitespace-pre-wrap">{String(r.notes)}</p>}
            {cols.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-xs uppercase dark:bg-slate-800">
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
                      <tr key={j} className="border-t border-slate-200 dark:border-slate-800">
                        {cols.map((c) => (
                          <td key={c} className="px-3 py-2">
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
    </section>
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
    <section className={`${panel} space-y-3`} aria-label="Reviewer corrections" aria-busy={loading}>
      <h3 className="text-base font-semibold">Reviewer corrections</h3>
      <p className={`text-sm ${muted}`}>
        Corrections never change sources or retrain anything automatically; an operator approves and exports them.
      </p>
      {(error || err) && <Alert tone="error">{error || err}</Alert>}
      <div aria-live="polite">
        {loading && !data && (
          <p className={`flex items-center gap-2 text-sm ${muted}`}>
            <Spinner /> Loading reviews…
          </p>
        )}
        {data && data.length === 0 && <p className={`text-sm ${muted}`}>No reviews yet.</p>}
      </div>
      <ul className="space-y-2">
        {data?.map((r: Review) => (
          <li key={r.id} className="rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800">
            <p className="font-semibold">{r.card.insight?.headline || `Related record: ${r.card.old.title}`}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2">
              <Chip className={r.verdict === 'correct' ? '!bg-emerald-100 !text-emerald-900' : '!bg-red-100 !text-red-900'}>
                {r.verdict}
              </Chip>
              {r.corrected_relation && <Chip>corrected to {r.corrected_relation}</Chip>}
              <Chip className={r.approved_by ? '!bg-emerald-100 !text-emerald-900' : '!bg-amber-100 !text-amber-900'}>
                {r.approved_by ? `approved by ${r.approved_by}` : 'pending approval'}
              </Chip>
            </p>
            {r.reason && <p className="mt-1 whitespace-pre-wrap">{r.reason}</p>}
            <p className={`mt-1 text-xs ${muted}`}>
              reviewed by {r.reviewer} · {r.created_at}
            </p>
            {admin && !r.approved_by && (
              <button type="button" className={`${btn} mt-2`} onClick={() => approve(r.id)}>
                Approve
              </button>
            )}
          </li>
        ))}
      </ul>
      {admin && (
        <div className="space-y-2">
          <button type="button" className={btn} onClick={download}>
            Download approved rows (JSONL)
          </button>
          {note && (
            <p className={`text-sm ${muted}`} aria-live="polite">
              {note}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

export default function LearningLab({ admin }: { admin: boolean }) {
  const { data, error, loading, reload } = useLoad(api.learning, [])
  const g = data?.generation
  return (
    <div className="space-y-6" aria-busy={loading}>
      <div>
        <h2 className="text-xl font-semibold">Learning Lab</h2>
        <p className={`text-sm ${muted}`}>
          How the discovery judge is adapted and measured. Nothing here changes your sources.
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div aria-live="polite">
        {loading && !data && (
          <p className={`flex items-center gap-2 text-sm ${muted}`}>
            <Spinner /> Loading…
          </p>
        )}
      </div>
      {data && (
        <>
          <PolicySection data={data} admin={admin} onChanged={reload} />
          <RunSection m={data.manifest} />
          <ResultsSection results={data.results} />
          <ReviewsSection admin={admin} />
          <p className={`text-sm ${muted}`}>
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
