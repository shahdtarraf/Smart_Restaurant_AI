import { useEffect, useRef } from 'react'
import { AlertTriangle, HelpCircle } from 'lucide-react'

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  danger = false,
  isSubmitting = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  isSubmitting?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, isSubmitting, onCancel])

  if (!open) return null
  const Icon = danger ? AlertTriangle : HelpCircle
  return (
    <div
      className="modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onCancel()
      }}
    >
      <div className="modal-card" style={{ maxWidth: '430px' }}>
        <span
          className={`confirm-dialog-icon ${danger ? 'confirm-dialog-icon--danger' : ''}`}
        >
          <Icon size={22} aria-hidden="true" />
        </span>
        <h3 style={{ marginBottom: '0.4rem' }}>{title}</h3>
        <p className="muted-text" style={{ marginBottom: 0 }}>
          {message}
        </p>
        <div className="modal-footer">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'} ${isSubmitting ? 'is-loading' : ''}`}
            onClick={onConfirm}
            disabled={isSubmitting}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
