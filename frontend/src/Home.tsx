import { useState } from 'react'
import { Radar } from 'lucide-react'
import type { Status } from './echoApi.ts'
import { DiscoveryPanel } from './Discovery.tsx'
import { PasteForm } from './Ingest.tsx'
import type { Excerpt } from './SourceDrawer.tsx'
import { Card, muted } from './ui.tsx'

export default function Home({
  status,
  admin,
  onOpen,
  onChanged,
}: {
  status: Status | undefined
  admin: boolean
  onOpen: (e: Excerpt) => void
  onChanged: () => void
}) {
  const [refresh, setRefresh] = useState(0)
  const changed = () => {
    setRefresh((n) => n + 1)
    onChanged()
  }
  return (
    <div className="space-y-6">
      <section className="flex items-start gap-4 rounded-xl border border-line bg-subtle p-4 sm:p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-info-bg text-info-fg">
          <Radar size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-semibold">Echo scans older projects whenever new work is added</h2>
          <p className={`mt-1 max-w-3xl text-sm ${muted}`}>
            When new work is added, Echo looks through older projects for records that faced the same problem, and shows
            what was tried and how it turned out.
          </p>
        </div>
      </section>
      {admin && (
        <Card aria-label="New activity">
          <PasteForm
            status={status}
            admin={admin}
            onOpen={onOpen}
            onChanged={changed}
            heading="New activity"
            defaultKind="update"
          />
        </Card>
      )}
      <h2 className="sr-only">Rediscovered knowledge</h2>
      <DiscoveryPanel admin={admin} onOpen={onOpen} refreshKey={refresh} />
    </div>
  )
}
