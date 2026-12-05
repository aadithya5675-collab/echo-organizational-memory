import { useId, useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { api, errorMessage, saveSession, type Session } from './echoApi.ts'
import { Banner, Button, Field, focusRing, input } from './ui.tsx'

export function Mark({ size = 28 }: { size?: number }) {
  const gradient = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${gradient})`} />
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
  const [visible, setVisible] = useState(false)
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
    <main className="grid min-h-dvh items-center px-4 py-6 sm:px-8">
      <div className="mx-auto grid w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-surface shadow-lg md:min-h-[28rem] md:grid-cols-[1.05fr_1fr]">
        <section aria-label="About Echo" className="echo-banner flex flex-col justify-between gap-5 p-6 sm:p-8 md:px-9 md:py-10">
          <div className="flex items-center gap-3">
            <Mark size={40} />
            <span className="text-xl font-bold tracking-tight">Echo</span>
          </div>
          <div>
            <h2 className="max-w-sm text-2xl leading-tight font-bold tracking-tight sm:text-4xl">Your team’s decisions and lessons</h2>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-banner-muted sm:mt-3">
              Search project records, trace what changed, and find earlier work that can help.
            </p>
          </div>
        </section>
        <div className="flex flex-col justify-center p-6 sm:p-8 md:p-10">
          <h1 className="mb-5 text-2xl font-bold tracking-tight sm:mb-6">Sign in to Echo</h1>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Username">
              <input className={input} value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" required autoFocus />
            </Field>
            <div>
              <label htmlFor="echo-password" className="mb-1 block text-sm font-medium">Password</label>
              <div className="relative">
                <input id="echo-password" type={visible ? 'text' : 'password'} className={`${input} pr-12`}
                  value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" required />
                <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-controls="echo-password"
                  className={`absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-muted hover:text-fg ${focusRing}`}
                  onClick={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>
            {err && <Banner tone="error">{err}</Banner>}
            <Button type="submit" variant="primary" className="w-full" loading={busy}>
              Sign in {!busy && <ArrowRight size={17} aria-hidden="true" />}
            </Button>
          </form>
        </div>
      </div>
    </main>
  )
}
