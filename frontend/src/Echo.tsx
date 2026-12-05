import { lazy, Suspense, useEffect, useState } from 'react'
import { clearSession, getSession, setUnauthorizedHandler, type Session } from './echoApi.ts'
import Login from './Login.tsx'
import { Loading } from './ui.tsx'

const Shell = lazy(() => import('./Shell.tsx'))

export default function Echo() {
  const [session, setSession] = useState<Session | null>(getSession)
  useEffect(() => {
    setUnauthorizedHandler(() => setSession(null))
  }, [])
  if (!session) return <Login onLogin={setSession} />
  return (
    <Suspense fallback={<Loading label="Loading Echo…" />}>
      <Shell
        session={session}
        onLogout={() => {
          clearSession()
          setSession(null)
        }}
      />
    </Suspense>
  )
}
