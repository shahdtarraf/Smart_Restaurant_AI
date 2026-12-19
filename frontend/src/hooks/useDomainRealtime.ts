import type { RealtimeChannel } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { supabaseBrowserClient } from '../lib/supabase'
import type { RealtimeConnectionState } from './useOrdersRealtime'

export interface DomainRealtimeEvent {
  eventId: string
  domain:
    | 'tables'
    | 'reservations'
    | 'waitlist'
    | 'billing'
    | 'notifications'
    | 'staff'
    | 'automation'
  eventType: string
  entityId: string
  referenceCode?: string | null
  status?: string | null
  timestamp: string
}

const EVENT_LABELS_AR: Record<string, string> = {
  table_created: 'إضافة طاولة جديدة',
  table_updated: 'تحديث بيانات طاولة',
  table_status_changed: 'تغيير حالة طاولة',
  table_layout_updated: 'تحديث مخطط الصالة',
  reservation_created: 'إنشاء حجز جديد',
  reservation_confirmed: 'تأكيد حجز',
  reservation_updated: 'تحديث حجز',
  reservation_cancelled: 'إلغاء حجز',
  reservation_seated: 'تسجيل جلوس حجز',
  reservation_completed: 'إكمال حجز',
  reservation_no_show: 'تسجيل عدم حضور',
  waitlist_created: 'إضافة إلى قائمة الانتظار',
  waitlist_updated: 'تحديث قائمة الانتظار',
  waitlist_position_changed: 'تحديث ترتيب الدور',
  waitlist_notified: 'استدعاء زبون من الانتظار',
  waitlist_seated: 'إجلاس زبون من الانتظار',
  waitlist_cancelled: 'إلغاء دور انتظار',
  waitlist_no_show: 'عدم حضور في الانتظار',
  invoice_created: 'إصدار فاتورة جديدة',
  payment_recorded: 'تسجيل دفعة مالية',
  invoice_paid: 'سداد فاتورة بالكامل',
  payment_refunded: 'تسجيل استرجاع مالي',
  invoice_voided: 'إلغاء محاسبي لفاتورة',
  notification_created: 'وصول إشعار جديد',
  notification_read: 'تحديث حالة قراءة إشعار',
  notifications_all_read: 'تمييز جميع الإشعارات كمقروءة',
  shift_created: 'إضافة وردية جديدة',
  shift_updated: 'تحديث وردية',
  shift_cancelled: 'إلغاء وردية',
  schedule_published: 'نشر جدول ورديات',
  shift_swap_requested: 'طلب تبديل وردية جديد',
  shift_swap_updated: 'تحديث حالة طلب تبديل وردية',
  automation_executed: 'تنفيذ حدث أتمتة n8n',
}

/**
 * اشتراك Supabase Realtime Broadcast موحّد لوحدات المرحلة السابعة
 * مع منع تكرار الأحداث، ومنع الأحداث المتأخرة، وإعادة الاتصال التلقائي، والمزامنة المرجعية من الخادم.
 */
export function useDomainRealtime(params: {
  channelName: string
  enabled?: boolean
  onAuthoritativeRefresh: (event?: DomainRealtimeEvent) => void
  fallbackPollMs?: number
}): {
  connectionState: RealtimeConnectionState
  lastEventAt: string | null
  lastEventSummary: string | null
} {
  const {
    channelName,
    enabled = true,
    onAuthoritativeRefresh,
    fallbackPollMs = 20_000,
  } = params

  const [connectionState, setConnectionState] =
    useState<RealtimeConnectionState>(() =>
      supabaseBrowserClient ? 'reconnecting' : 'polling_fallback',
    )
  const [lastEventAt, setLastEventAt] = useState<string | null>(null)
  const [lastEventSummary, setLastEventSummary] = useState<string | null>(null)

  const refreshRef = useRef(onAuthoritativeRefresh)
  useEffect(() => {
    refreshRef.current = onAuthoritativeRefresh
  }, [onAuthoritativeRefresh])

  const seenEventIdsRef = useRef<Set<string>>(new Set())
  const latestTsByEntityRef = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    if (!enabled) return

    let disposed = false
    let activeChannel: RealtimeChannel | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null
    let attempt = 0
    let hadConnectedOnce = false

    const clearReconnectTimer = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    const startFallbackPolling = () => {
      if (fallbackPollTimer) return
      fallbackPollTimer = setInterval(() => {
        if (!disposed) refreshRef.current()
      }, fallbackPollMs)
    }

    const stopFallbackPolling = () => {
      if (fallbackPollTimer) {
        clearInterval(fallbackPollTimer)
        fallbackPollTimer = null
      }
    }

    const detachChannel = () => {
      if (activeChannel && supabaseBrowserClient) {
        const ch = activeChannel
        activeChannel = null
        void supabaseBrowserClient.removeChannel(ch).catch(() => undefined)
      }
    }

    if (!supabaseBrowserClient) {
      startFallbackPolling()
      return () => {
        disposed = true
        stopFallbackPolling()
      }
    }

    const subscribe = () => {
      if (disposed || !supabaseBrowserClient) return
      detachChannel()
      clearReconnectTimer()

      const ch = supabaseBrowserClient
        .channel(channelName, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'domain_changed' }, (msg) => {
          if (disposed) return
          const payload = msg.payload as Partial<DomainRealtimeEvent> | undefined
          if (!payload || !payload.eventId || !payload.entityId) return

          if (seenEventIdsRef.current.has(payload.eventId)) return
          seenEventIdsRef.current.add(payload.eventId)
          if (seenEventIdsRef.current.size > 300) {
            const oldest = seenEventIdsRef.current.values().next().value
            if (oldest) seenEventIdsRef.current.delete(oldest)
          }

          const eventMs = payload.timestamp
            ? Date.parse(payload.timestamp)
            : Date.now()
          const prevMs = latestTsByEntityRef.current.get(payload.entityId) ?? 0
          if (Number.isFinite(eventMs) && eventMs < prevMs) return
          if (Number.isFinite(eventMs)) {
            latestTsByEntityRef.current.set(payload.entityId, eventMs)
          }

          const typed = payload as DomainRealtimeEvent
          setLastEventAt(typed.timestamp ?? new Date().toISOString())
          const label = EVENT_LABELS_AR[typed.eventType] ?? typed.eventType
          setLastEventSummary(
            typed.referenceCode ? `${label} (${typed.referenceCode})` : label,
          )
          refreshRef.current(typed)
        })
        .subscribe((status) => {
          if (disposed) return
          if (status === 'SUBSCRIBED') {
            attempt = 0
            setConnectionState('connected')
            stopFallbackPolling()
            if (hadConnectedOnce) {
              refreshRef.current()
            }
            hadConnectedOnce = true
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            setConnectionState('reconnecting')
            startFallbackPolling()
            clearReconnectTimer()
            const backoffMs = Math.min(20_000, 2000 * 2 ** attempt)
            attempt = Math.min(attempt + 1, 5)
            reconnectTimer = setTimeout(() => {
              if (!disposed) subscribe()
            }, backoffMs)
          }
        })

      activeChannel = ch
    }

    const handleOnline = () => {
      if (!disposed) {
        setConnectionState('reconnecting')
        refreshRef.current()
        subscribe()
      }
    }

    window.addEventListener('online', handleOnline)
    subscribe()

    return () => {
      disposed = true
      window.removeEventListener('online', handleOnline)
      clearReconnectTimer()
      stopFallbackPolling()
      detachChannel()
    }
  }, [channelName, enabled, fallbackPollMs])

  return { connectionState, lastEventAt, lastEventSummary }
}
