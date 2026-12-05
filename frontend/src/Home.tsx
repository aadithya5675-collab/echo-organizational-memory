import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Plus, X } from 'lucide-react'
import type { Status } from './echoApi.ts'
import { DiscoveryPanel } from './Discovery.tsx'
import { PasteForm } from './Ingest.tsx'
import type { Excerpt } from './SourceDrawer.tsx'
import { Button, Card, buttonClass } from './ui.tsx'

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
  const [composing, setComposing] = useState(false)
  const composerHeading = useRef<HTMLHeadingElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (composing) composerHeading.current?.focus()
  }, [composing])
  const changed = () => {
    setRefresh((n) => n + 1)
    onChanged()
  }
  return (
    <div className="space-y-7 sm:space-y-8">
      <section aria-labelledby="discover-intro" className="echo-banner rounded-2xl px-5 py-7 shadow-sm sm:px-8 sm:py-9 lg:px-10">
        <h2 id="discover-intro" className="max-w-lg text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
          Find what worked before
        </h2>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-banner-muted sm:text-base">
          Echo compares new activity with records from earlier projects and shows the passages behind each match.
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5 sm:mt-6">
          {admin && (
            <Button ref={addButton} aria-expanded={composing} aria-controls="discovery-composer"
              className="!border-transparent !bg-white !text-slate-950 hover:!bg-violet-100"
              onClick={() => setComposing(!composing)}>
              <Plus size={17} aria-hidden="true" /> Add activity
            </Button>
          )}
          <a href="#/ask" className={`${buttonClass()} !border-white/30 !bg-white/10 !text-white hover:!bg-white/20`}>
            Ask the library <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </section>
      {admin && (
        <Card id="discovery-composer" aria-labelledby="new-activity-title" hidden={!composing}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="new-activity-title" ref={composerHeading} tabIndex={-1} className="text-lg font-semibold">New activity</h2>
            <Button size="sm" variant="ghost" onClick={() => { setComposing(false); addButton.current?.focus() }}>
              <X size={16} aria-hidden="true" /> Close
            </Button>
          </div>
          <PasteForm
            status={status}
            admin={admin}
            onOpen={onOpen}
            onChanged={changed}
            defaultKind="update"
          />
        </Card>
      )}
      <DiscoveryPanel admin={admin} onOpen={onOpen} refreshKey={refresh} heading="Recent discoveries" />
    </div>
  )
}
