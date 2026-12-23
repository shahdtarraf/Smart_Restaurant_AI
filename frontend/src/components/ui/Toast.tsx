import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'

export type ToastKind = 'success' | 'error' | 'warning' | 'info'

interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

interface ToastApi {
  show: (kind: ToastKind, message: string, durationMs?: number) => void
  success: (message: string) => void
  error: (message: string) => void
  warning: (message: string) => void
  info: (message: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
} as const

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counter = useRef(0)

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const show = useCallback(
    (kind: ToastKind, message: string, durationMs?: number) => {
      const clean = message.trim()
      if (!clean) return
      counter.current += 1
      const id = counter.current
      setItems((prev) => {
        // منع تكرار نفس الرسالة المعروضة حالياً
        if (prev.some((t) => t.kind === kind && t.message === clean)) {
          return prev
        }
        return [...prev.slice(-3), { id, kind, message: clean }]
      })
      const ttl = durationMs ?? (kind === 'error' ? 7000 : 4500)
      window.setTimeout(() => dismiss(id), ttl)
    },
    [dismiss],
  )

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (m) => show('success', m),
      error: (m) => show('error', m),
      warning: (m) => show('warning', m),
      info: (m) => show('info', m),
    }),
    [show],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="toast-region"
        role="region"
        aria-label="الإشعارات المنبثقة"
        aria-live="polite"
      >
        {items.map((t) => {
          const Icon = ICONS[t.kind]
          return (
            <div key={t.id} className={`toast toast--${t.kind}`} role="status">
              <Icon size={20} aria-hidden="true" className="toast-icon" />
              <span className="toast-message">{t.message}</span>
              <button
                type="button"
                className="toast-close"
                aria-label="إغلاق الإشعار"
                onClick={() => dismiss(t.id)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

/** يعيد واجهة الإشعارات المنبثقة؛ آمنة خارج المزوّد (لا تفعل شيئاً). */
// oxlint-disable-next-line react/only-export-components
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext)
  if (ctx) return ctx
  const noop = () => undefined
  return { show: noop, success: noop, error: noop, warning: noop, info: noop }
}
