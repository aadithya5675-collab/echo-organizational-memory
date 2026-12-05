import { useEffect, useState } from 'react'
import { clearSession, getSession, setUnauthorizedHandler, type Session } from './echoApi.ts'
import Login from './Login.tsx'
import Shell from './Shell.tsx'

export default function Echo() {
  const [session, setSession] = useState<Session | null>(getSession)
  useEffect(() => {
    setUnauthorizedHandler(() => setSession(null))
  }, [])
  if (!session) return <Login onLogin={setSession} />
  return (
    <Shell
      session={session}
      onLogout={() => {
        clearSession()
        setSession(null)
      }}
    />
  )
}
