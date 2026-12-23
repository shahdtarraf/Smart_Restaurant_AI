import { useEffect, useSyncExternalStore } from 'react'
import { notificationsApi } from '../services/phase8Service'

/**
 * مصدر حالة واحد لعداد الإشعارات غير المقروءة (الجرس + القائمة الجانبية + مركز الإشعارات).
 * أي صفحة تغيّر حالة القراءة تستدعي `refreshUnreadCount()` فيتحدث الجميع معاً.
 */
let currentCount = 0
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export function setUnreadCount(next: number) {
  const safe = Math.max(0, Math.trunc(next))
  if (safe === currentCount) return
  currentCount = safe
  emit()
}

export function refreshUnreadCount(): Promise<void> {
  if (inFlight) return inFlight
  inFlight = notificationsApi
    .getUnreadCount()
    .then((res) => setUnreadCount(res.unreadCount))
    .catch(() => undefined)
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function useUnreadCount(enabled: boolean, refreshKey?: unknown): number {
  const count = useSyncExternalStore(
    subscribe,
    () => currentCount,
    () => 0,
  )

  useEffect(() => {
    if (!enabled) return
    void refreshUnreadCount()
  }, [enabled, refreshKey])

  return enabled ? count : 0
}
