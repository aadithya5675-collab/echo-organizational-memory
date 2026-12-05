import { useState, type FormEvent } from 'react'
import { api, errorMessage, saveSession, type Session } from './echoApi.ts'
import { Alert, Field, Spinner, btnPrimary, input, muted } from './ui.tsx'

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#4338ca" />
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
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-3">
          <Mark size={36} />
          <div>
            <h1 className="text-2xl font-bold">Echo</h1>
            <p className={`text-xs ${muted}`}>Remember the decision. Recover the context. Rediscover the lesson.</p>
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
        <div aria-live="polite">{err && <Alert tone="error">{err}</Alert>}</div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy && <Spinner />} Sign in
        </button>
      </form>
    </main>
  )
}
