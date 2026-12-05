/* oxlint-disable react/only-export-components -- shared style constants live beside the components */
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, Check, CircleHelp, Info, Loader2, OctagonAlert, X, type LucideIcon } from 'lucide-react'
import { errorMessage } from './echoApi.ts'

/** Shared focus ring: visible on every interactive element, keyboard only. */
export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background'
const ease = 'transition-colors duration-150 ease-out'

// ---- Button -------------------------------------------------------------------------------------------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'md' | 'sm'
const VARIANT: Record<Variant, string> = {
  primary:
    'bg-linear-to-r from-secondary-strong to-primary text-on-primary shadow-sm hover:brightness-110 active:brightness-95',
  secondary: 'border border-line-strong bg-surface text-fg hover:bg-subtle',
  ghost: 'text-fg hover:bg-subtle',
  danger: 'bg-danger text-white shadow-sm hover:brightness-110',
}
// 44px touch target below 1024px, denser on desktop
const SIZE: Record<Size, string> = {
  md: 'min-h-11 px-4 text-sm lg:min-h-9 lg:px-3.5',
  sm: 'min-h-11 px-3 text-xs lg:min-h-8 lg:px-2.5',
}
export const buttonClass = (variant: Variant = 'secondary', size: Size = 'md') =>
  `inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg font-semibold ${ease} disabled:cursor-not-allowed disabled:opacity-50 ${focusRing} ${SIZE[size]} ${VARIANT[variant]}`
export const btn = buttonClass()
export const btnPrimary = buttonClass('primary')
export const btnDanger = buttonClass('danger')
export const linkBtn = `cursor-pointer rounded text-accent underline-offset-2 hover:underline ${focusRing}`

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button
      type={type}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={`${buttonClass(variant, size)} ${className}`}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  )
}

// ---- Inputs / text ------------------------------------------------------------------------------------------
export const input = `w-full min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-fg placeholder:text-muted ${ease} hover:border-muted ${focusRing} disabled:opacity-60 lg:min-h-9`
export const muted = 'text-muted'
export const mono = 'font-mono text-[0.8125rem] tabular-nums'
export const eyebrow = 'text-xs font-semibold tracking-wide text-muted uppercase'
export const cardClass = 'rounded-xl border border-line bg-surface p-4 shadow-sm sm:p-5'
export const panel = cardClass

export function Card({ as: Tag = 'section', className = '', children, ...rest }: { as?: 'section' | 'div'; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={`${cardClass} ${className}`} {...rest}>
      {children}
    </Tag>
  )
}

export function Spinner() {
  return (
    <Loader2 aria-hidden="true" size={16} className="shrink-0 animate-spin" />
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-md bg-subtle ${className}`} />
}

/** Spinner + label + skeleton placeholder for loading regions (announced via role=status). */
export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-2">
      <p className={`flex items-center gap-2 text-sm ${muted}`}>
        <Spinner /> {label}
      </p>
      <Skeleton className="h-14 w-full" />
    </div>
  )
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-info-bg text-info-fg">
        <Icon size={20} aria-hidden="true" />
      </span>
      <p className="font-semibold">{title}</p>
      {children && <div className={`mt-1 max-w-prose text-sm ${muted}`}>{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function PageIntro({ children }: { children: ReactNode }) {
  return <p className={`max-w-3xl text-sm ${muted}`}>{children}</p>
}

// ---- Banner / Badge -----------------------------------------------------------------------------------------
const BANNER = {
  info: ['border-info-fg/30 bg-info-bg text-info-fg', Info],
  warn: ['border-warning-fg/30 bg-warning-bg text-warning-fg', AlertTriangle],
  error: ['border-danger-fg/30 bg-danger-bg text-danger-fg', OctagonAlert],
  ok: ['border-success-fg/30 bg-success-bg text-success-fg', Check],
  neutral: ['border-line-strong bg-subtle text-fg', Info],
} as const
export function Banner({ tone = 'info', children }: { tone?: keyof typeof BANNER; children: ReactNode }) {
  const [cls, Icon] = BANNER[tone]
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm ${cls}`}>
      <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

const TONE = {
  neutral: 'bg-subtle text-fg border-line',
  info: 'bg-info-bg text-info-fg border-transparent',
  success: 'bg-success-bg text-success-fg border-transparent',
  warning: 'bg-warning-bg text-warning-fg border-transparent',
  danger: 'bg-danger-bg text-danger-fg border-transparent',
}
export function Chip({
  children,
  tone = 'neutral',
  icon: Icon,
  title,
  className = '',
}: {
  children: ReactNode
  tone?: keyof typeof TONE
  icon?: LucideIcon
  title?: string
  className?: string
}) {
  return (
    <span
      title={title}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[tone]} ${className}`}
    >
      {Icon && <Icon size={12} aria-hidden="true" className="shrink-0" />}
      <span className="min-w-0 break-words">{children}</span>
    </span>
  )
}

const OUTCOME: Record<string, [keyof typeof TONE, LucideIcon]> = {
  worked: ['success', Check],
  failed: ['danger', X],
  partial: ['warning', AlertTriangle],
  unclear: ['neutral', CircleHelp],
}
/** Outcome of an attempt: icon + word + colour, never colour alone. */
export function OutcomeBadge({ outcome }: { outcome: string }) {
  const [tone, icon] = OUTCOME[outcome] ?? OUTCOME.unclear
  return (
    <Chip tone={tone} icon={icon}>
      {outcome}
    </Chip>
  )
}

/** Clickable [A1]-style citation badge. */
export const citeBtn = `cursor-pointer rounded-md bg-info-bg px-1.5 py-0.5 font-mono text-xs font-medium text-info-fg ${ease} hover:brightness-95 ${focusRing}`

// ---- Field / Tabs / Modal -----------------------------------------------------------------------------------
export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
      {hint && <span className={`mt-1 block text-xs ${muted}`}>{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-danger-fg">{error}</span>}
    </label>
  )
}

/** Accessible tabs (arrow keys, Home/End). Panels are rendered by the caller with role="tabpanel". */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix,
}: {
  label: string
  tabs: readonly (readonly [T, string])[]
  value: T
  onChange: (v: T) => void
  idPrefix: string
}) {
  const move = (e: KeyboardEvent, i: number) => {
    const n = tabs.length
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault()
    onChange(tabs[to][0])
    document.getElementById(`${idPrefix}-tab-${tabs[to][0]}`)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map(([id, text], i) => (
        <button
          key={id}
          id={`${idPrefix}-tab-${id}`}
          role="tab"
          type="button"
          aria-selected={value === id}
          aria-controls={`${idPrefix}-panel`}
          tabIndex={value === id ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={(e) => move(e, i)}
          className={`-mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm font-semibold whitespace-nowrap ${ease} ${focusRing} lg:min-h-9 ${value === id ? 'border-primary text-accent' : 'border-transparent text-muted hover:text-fg'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Native <dialog>: focus trap, Escape, inert background and focus return come from the browser. */
export function Modal({
  label,
  onClose,
  side,
  children,
}: {
  label: string
  onClose: () => void
  side?: 'left' | 'right'
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  const pos = side
    ? `fixed inset-y-0 m-0 h-dvh max-h-none w-full ${side === 'left' ? 'left-0 right-auto max-w-72' : 'right-0 left-auto max-w-xl'}`
    : 'm-auto w-[min(92vw,30rem)] rounded-xl'
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={`${pos} bg-surface p-0 text-fg shadow-xl backdrop:bg-slate-950/50`}
    >
      {children}
    </dialog>
  )
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true, error: undefined }))
    fn().then(
      (data) => live && setState({ data, loading: false }),
      (e) => live && setState((s) => ({ ...s, loading: false, error: errorMessage(e) })),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps])
  return { ...state, reload: () => setTick((t) => t + 1) }
}

const DOTS = [
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-teal-500',
  'bg-orange-500',
]
export function projectDot(name: string): string {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return DOTS[h % DOTS.length]
}

export const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
