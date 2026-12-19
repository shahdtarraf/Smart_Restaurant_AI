import type { RealtimeChannel } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { supabaseBrowserClient } from '../lib/supabase'
import {
  ORDER_STATUS_LABELS_AR,
  type OrderRealtimeBroadcastEvent,
} from '../types/orders'

export type RealtimeConnectionState =
  | 'connected'
  | 'reconnecting'
  | 'polling_fallback'

export interface UseOrdersRealtimeResult {
  connectionState: RealtimeConnectionState
  lastEventAt: string | null
  lastEventSummary: string | null
}

/**
 * اشتراك Supabase Realtime Broadcast محصّن ضد:
 * - الأحداث المكررة (eventId Set محدود الحجم)
 * - الأحداث المتأخرة أو خارج الترتيب (مقارنة timestamp لكل orderId)
 * - انقطاع الاتصال وإعادة الاتصال التلقائي مع مزامنة مرجعية من الخادم (Backend Source of Truth)
 * - تنظيف القنوات والمؤقتات بالكامل عند مغادرة الصفحة
 */
export function useOrdersRealtime(params: {
  channelName: string
  enabled?: boolean
  onAuthoritativeRefresh: (event?: OrderRealtimeBroadcastEvent) => void
  fallbackPollMs?: number
}): UseOrdersRealtimeResult {
  const {
    channelName,
    enabled = true,
    onAuthoritativeRefresh,
    fallbackPollMs = 15_000,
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
  const latestTsByOrderRef = useRef<Map<string, number>>(new Map())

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
        if (!disposed) {
          refreshRef.current()
        }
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
        .on('broadcast', { event: 'order_changed' }, (msg) => {
          if (disposed) return
          const payload = msg.payload as
            | Partial<OrderRealtimeBroadcastEvent>
            | undefined
          if (!payload || !payload.eventId || !payload.orderId) return

          // 1. منع معالجة الأحداث المكررة
          if (seenEventIdsRef.current.has(payload.eventId)) return
          seenEventIdsRef.current.add(payload.eventId)
          if (seenEventIdsRef.current.size > 300) {
            const oldest = seenEventIdsRef.current.values().next().value
            if (oldest) seenEventIdsRef.current.delete(oldest)
          }

          // 2. تجاهل الأحداث المتأخرة (Out-of-order / stale) لنفس الطلب
          const eventMs = payload.timestamp
            ? Date.parse(payload.timestamp)
            : Date.now()
          const prevMs = latestTsByOrderRef.current.get(payload.orderId) ?? 0
          if (Number.isFinite(eventMs) && eventMs < prevMs) {
            return
          }
          if (Number.isFinite(eventMs)) {
            latestTsByOrderRef.current.set(payload.orderId, eventMs)
          }

          const typedEvent = payload as OrderRealtimeBroadcastEvent
          setLastEventAt(typedEvent.timestamp ?? new Date().toISOString())
          setLastEventSummary(
            `تحديث لحظي للطلب ${typedEvent.orderNumber} (${ORDER_STATUS_LABELS_AR[typedEvent.orderStatus] ?? typedEvent.orderStatus})`,
          )
          // 3. إعادة الجلب من الخادم باعتباره مصدر الحقيقة الوحيد
          refreshRef.current(typedEvent)
        })
        .subscribe((status) => {
          if (disposed) return
          if (status === 'SUBSCRIBED') {
            attempt = 0
            setConnectionState('connected')
            stopFallbackPolling()
            if (hadConnectedOnce) {
              // مزامنة فورية بعد إعادة الاتصال لتغطية أي أحداث فاتت أثناء الانقطاع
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

  return {
    connectionState,
    lastEventAt,
    lastEventSummary,
  }
}
