import { useState, type FormEvent } from 'react'
import { api, errorMessage, saveSession, type Session } from './echoApi.ts'
import { Banner, Button, Card, Field, input, muted } from './ui.tsx'

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="echo-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#echo-mark)" />
      <g fill="none" stroke="#fff">
        <circle cx="16" cy="16" r="3" fill="#fff" stroke="none" />
        <circle cx="16" cy="16" r="7.5" strokeWidth="2" opacity=".85" />
        <circle cx="16" cy="16" r="12" strokeWidth="2" opacity=".5" />
      </g>
    </svg>
  )
}

export default function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const s = await api.login(user.trim(), pass)
      saveSession(s)
      onLogin(s)
    } catch (x) {
      setErr(errorMessage(x))
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm !p-6 sm:!p-8">
        <form onSubmit={submit} className="space-y-5">
          <div className="flex flex-col items-center gap-3 text-center">
            <Mark size={48} />
            <div>
              <h1 className="text-2xl font-bold">Echo</h1>
              <p className={`mt-1 text-sm ${muted}`}>Remember the decision. Recover the context. Rediscover the lesson.</p>
            </div>
          </div>
          <Field label="Username">
            <input className={input} value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" required autoFocus />
          </Field>
          <Field label="Password">
            <input
              type="password"
              className={input}
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
          <div aria-live="polite">{err && <Banner tone="error">{err}</Banner>}</div>
          <Button type="submit" variant="primary" className="w-full" loading={busy}>
            Sign in
          </Button>
        </form>
      </Card>
    </main>
  )
}
