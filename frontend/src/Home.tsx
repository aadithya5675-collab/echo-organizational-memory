import { useState } from 'react'
import type { Status } from './echoApi.ts'
import { DiscoveryPanel } from './Discovery.tsx'
import { PasteForm } from './Ingest.tsx'
import type { Excerpt } from './SourceDrawer.tsx'
import { muted, panel } from './ui.tsx'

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
      <div>
        <h2 className="text-xl font-semibold">Rediscovered knowledge</h2>
        <p className={`text-sm ${muted}`}>
          When new work is added, Echo looks through older projects for records that faced the same problem, and shows
          what was tried and how it turned out.
        </p>
      </div>
      {admin && (
        <section className={panel} aria-label="New activity">
          <PasteForm
            status={status}
            admin={admin}
            onOpen={onOpen}
            onChanged={changed}
            heading="New activity"
            defaultKind="update"
          />
        </section>
      )}
      <DiscoveryPanel admin={admin} onOpen={onOpen} refreshKey={refresh} />
    </div>
  )
}
