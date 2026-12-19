import { useCallback, useEffect, useMemo, useState } from 'react'
import OrdersSubnav from '../../components/OrdersSubnav'
import { useOrdersRealtime } from '../../hooks/useOrdersRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  confirmOrderApi,
  fetchKdsQueueApi,
  markOrderReadyApi,
  serveOrderApi,
  startOrderPreparationApi,
  updateKdsItemStatusApi,
} from '../../services/ordersService'
import {
  INVENTORY_COMMITMENT_LABELS_AR,
  KITCHEN_STATION_LABELS_AR,
  KITCHEN_STATIONS,
  type KdsOrder,
  type KdsQueueResponse,
  type KitchenStation,
} from '../../types/orders'

type KdsTab =
  | 'all_active'
  | 'new_orders'
  | 'preparing'
  | 'ready'
  | 'delayed'
  | 'completed_history'

export default function KitchenDisplayPage() {
  const [activeTab, setActiveTab] = useState<KdsTab>('all_active')
  const [selectedStation, setSelectedStation] = useState<KitchenStation | ''>(
    '',
  )

  const [queue, setQueue] = useState<KdsQueueResponse | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [serverNowMs, setServerNowMs] = useState<number | null>(null)

  const [isLoading, setIsLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useOrdersRealtime({
    channelName: 'kds-orders-feed',
    onAuthoritativeRefresh: triggerRefresh,
    fallbackPollMs: 12_000,
  })

  // مؤقت خفيف لتحديث عدادات الانتظار على الشاشة كل 15 ثانية بالاعتماد على توقيت الخادم الموثوق
  useEffect(() => {
    const timer = setInterval(() => {
      setServerNowMs((prev) => (prev !== null ? prev + 15_000 : null))
    }, 15_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    let cancelled = false

    const loadQueue = async () => {
      try {
        const res = await fetchKdsQueueApi({
          station: selectedStation || undefined,
          includeRecentCompleted: activeTab === 'completed_history',
        })
        if (!cancelled) {
          const parsedServerMs = Date.parse(res.serverTimestamp)
          if (Number.isFinite(parsedServerMs)) {
            setServerNowMs(parsedServerMs)
          }
          setQueue(res)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل طابور شاشة المطبخ (KDS)',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadQueue()
    return () => {
      cancelled = true
    }
  }, [selectedStation, activeTab, refreshTick])

  const visibleOrders = useMemo(() => {
    if (!queue) return []
    return queue.orders.filter((ord) => {
      if (activeTab === 'new_orders') {
        return ord.orderStatus === 'pending' || ord.orderStatus === 'confirmed'
      }
      if (activeTab === 'preparing') {
        return ord.orderStatus === 'preparing'
      }
      if (activeTab === 'ready') {
        return ord.orderStatus === 'ready'
      }
      if (activeTab === 'delayed') {
        return (
          ord.slaStatus === 'delayed' &&
          ['pending', 'confirmed', 'preparing'].includes(ord.orderStatus)
        )
      }
      if (activeTab === 'completed_history') {
        return ord.orderStatus === 'served' || ord.orderStatus === 'completed'
      }
      return ['pending', 'confirmed', 'preparing', 'ready'].includes(
        ord.orderStatus,
      )
    })
  }, [queue, activeTab])

  const computeLiveElapsed = (ord: KdsOrder): number => {
    if (
      serverNowMs === null ||
      ord.orderStatus === 'ready' ||
      ord.orderStatus === 'served' ||
      ord.orderStatus === 'completed' ||
      ord.orderStatus === 'cancelled'
    ) {
      return ord.elapsedMinutes
    }
    const startMs = Date.parse(ord.prepStartedAt ?? ord.placedAt)
    if (!Number.isFinite(startMs)) return ord.elapsedMinutes
    return Math.max(0, Math.round(((serverNowMs - startMs) / 60_000) * 10) / 10)
  }

  const runOrderAction = async (
    orderId: string,
    action: 'confirm' | 'start_prep' | 'ready' | 'serve',
  ) => {
    setBusyKey(`ord:${orderId}`)
    setErrorMsg(null)
    setActionMsg(null)
    try {
      const updated =
        action === 'confirm'
          ? await confirmOrderApi(orderId)
          : action === 'start_prep'
            ? await startOrderPreparationApi(orderId)
            : action === 'ready'
              ? await markOrderReadyApi(orderId)
              : await serveOrderApi(orderId)
      setActionMsg(
        `الطلب ${updated.orderNumber}: ${updated.orderStatusLabelAr}${
          action === 'start_prep'
            ? ' — تم خصم مكونات الوصفة من المخزون ذرياً'
            : ''
        }`,
      )
      triggerRefresh()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تنفيذ إجراء المطبخ',
      )
    } finally {
      setBusyKey(null)
    }
  }

  const runItemAction = async (
    orderId: string,
    itemId: string,
    status: 'preparing' | 'ready',
  ) => {
    setBusyKey(`item:${itemId}`)
    setErrorMsg(null)
    setActionMsg(null)
    try {
      await updateKdsItemStatusApi(orderId, itemId, status)
      setActionMsg(
        status === 'ready'
          ? 'تم تعليم الصنف كجاهز للتقديم'
          : 'تم بدء تحضير الصنف في المحطة',
      )
      triggerRefresh()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة الصنف',
      )
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <OrdersSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>شاشة عرض المطبخ الحية (Kitchen Display System — KDS)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              إدارة طابور التحضير، توجيه المحطات، مراقبة التأخير (SLA) بتوقيت الخادم، وتفعيل الخصم الذري للمخزون عند بدء التحضير.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
              <span className="kds-live-dot" />
              {realtime.connectionState === 'connected'
                ? 'متصل لحظياً (Realtime)'
                : realtime.connectionState === 'reconnecting'
                  ? 'إعادة الاتصال… (مزامنة احتياطية)'
                  : 'تحديث تلقائي كل 12 ثانية'}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={triggerRefresh}
            >
              تحديث فوري
            </button>
          </div>
        </div>

        {realtime.lastEventSummary && (
          <div className="schema-notice-box" style={{ marginTop: 0, marginBottom: '0.85rem' }}>
            <strong>آخر حدث لحظي:</strong> {realtime.lastEventSummary}
          </div>
        )}

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}
        {actionMsg && (
          <div className="alert-banner alert-success" role="status">
            {actionMsg}
          </div>
        )}

        {queue && (
          <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
            <div className="kpi-card">
              <span className="kpi-label">طلبات جديدة (بانتظار البدء)</span>
              <span className="kpi-value">
                {queue.summary.pendingCount + queue.summary.confirmedCount}
              </span>
              <span className="kpi-sub">
                معلّقة: {queue.summary.pendingCount} • مؤكدة:{' '}
                {queue.summary.confirmedCount}
              </span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">قيد التحضير الآن</span>
              <span className="kpi-value" style={{ color: '#6d28d9' }}>
                {queue.summary.preparingCount}
              </span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">جاهزة للتسليم</span>
              <span className="kpi-value" style={{ color: 'var(--success)' }}>
                {queue.summary.readyCount}
              </span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">طلبات متأخرة (SLA Breach)</span>
              <span
                className="kpi-value"
                style={{
                  color:
                    queue.summary.delayedCount > 0
                      ? 'var(--danger)'
                      : 'var(--success)',
                }}
              >
                {queue.summary.delayedCount}
              </span>
              <span className="kpi-sub">
                تحذير عند {queue.slaConfig.warningThresholdPct}% من الوقت المستهدف
              </span>
            </div>
          </div>
        )}

        {/* تبويبات تصنيف الطلبات */}
        <div className="op-tabs-bar" role="tablist" aria-label="أقسام طابور المطبخ">
          {(
            [
              ['all_active', 'الكل (النشطة)'],
              ['new_orders', 'طلبات جديدة (New)'],
              ['preparing', 'قيد التحضير (Preparing)'],
              ['ready', 'جاهزة (Ready)'],
              ['delayed', 'متأخرة (Delayed)'],
              ['completed_history', 'المكتملة مؤخراً (History)'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={`op-tab-btn ${activeTab === key ? 'active' : ''}`}
              onClick={() => setActiveTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* شريط تصفية محطات المطبخ */}
        <div className="category-tabs" aria-label="تصفية حسب محطة التحضير">
          <button
            type="button"
            className={`category-tab ${selectedStation === '' ? 'active' : ''}`}
            onClick={() => setSelectedStation('')}
          >
            جميع المحطات
          </button>
          {KITCHEN_STATIONS.map((st) => (
            <button
              key={st}
              type="button"
              className={`category-tab ${selectedStation === st ? 'active' : ''}`}
              onClick={() => setSelectedStation(st)}
            >
              {KITCHEN_STATION_LABELS_AR[st]}
            </button>
          ))}
        </div>

        {isLoading && !queue ? (
          <p className="muted-text">جارٍ تحميل بطاقات المطبخ…</p>
        ) : visibleOrders.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد طلبات في هذا القسم حالياً</h3>
            <p style={{ marginBottom: 0 }}>
              ستظهر الطلبات الجديدة والتحديثات هنا تلقائياً فور وصولها.
            </p>
          </div>
        ) : (
          <div className="kds-tickets-grid">
            {visibleOrders.map((ord) => {
              const liveElapsed = computeLiveElapsed(ord)
              const isOrderDelayed =
                ord.slaStatus === 'delayed' ||
                (liveElapsed > ord.estimatedPrepMinutes &&
                  ['pending', 'confirmed', 'preparing'].includes(
                    ord.orderStatus,
                  ))
              const isBusy = busyKey === `ord:${ord.id}`

              return (
                <article
                  key={ord.id}
                  className={`kds-ticket ticket-${ord.orderStatus} ${
                    isOrderDelayed ? 'ticket-delayed' : ''
                  }`}
                >
                  <div className="kds-ticket-head">
                    <div>
                      <h2 className="kds-order-num">{ord.orderNumber}</h2>
                      <div className="field-hint">
                        {ord.orderTypeLabelAr}
                        {ord.tableLabel ? ` • ${ord.tableLabel}` : ''}
                      </div>
                      <div className="field-hint">
                        الإنشاء:{' '}
                        {new Date(ord.placedAt).toLocaleTimeString('ar-SY', {
                          timeStyle: 'short',
                        })}
                      </div>
                    </div>

                    <div className="kds-timer-box">
                      <div
                        className={`order-status-pill sla-pill-${
                          isOrderDelayed ? 'delayed' : ord.slaStatus
                        }`}
                      >
                        {liveElapsed} / {ord.estimatedPrepMinutes} د
                      </div>
                      <div
                        className="field-hint"
                        style={{ marginTop: '0.25rem' }}
                      >
                        {ord.orderStatusLabelAr}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {ord.stationsPresent.map((st) => (
                      <span key={st} className="tag-chip">
                        {KITCHEN_STATION_LABELS_AR[st]}
                      </span>
                    ))}
                    <span className="tag-chip">
                      {INVENTORY_COMMITMENT_LABELS_AR[ord.inventoryState]}
                    </span>
                  </div>

                  {ord.customerNotes && (
                    <div className="kds-note-banner">
                      ملاحظة الطلب: {ord.customerNotes}
                    </div>
                  )}

                  <div className="kds-items-list">
                    {ord.items.map((item) => {
                      const itemBusy = busyKey === `item:${item.id}`
                      const isDone =
                        item.itemStatus === 'ready' ||
                        item.itemStatus === 'served'
                      return (
                        <div
                          key={item.id}
                          className={`kds-item-row ${isDone ? 'item-done' : ''}`}
                        >
                          <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
                            <span className="kds-item-qty">
                              {item.quantity}×
                            </span>
                            <div>
                              <strong>{item.menuItemNameAr}</strong>
                              <div className="field-hint">
                                {item.stationLabelAr} • {item.itemStatusLabelAr}
                              </div>
                              {item.specialInstructions && (
                                <div
                                  className="field-hint"
                                  style={{ color: '#92400e', fontWeight: 700 }}
                                >
                                  ملاحظة: {item.specialInstructions}
                                </div>
                              )}
                            </div>
                          </div>

                          {ord.orderStatus === 'preparing' && !isDone && (
                            <div style={{ display: 'flex', gap: '0.25rem' }}>
                              {item.itemStatus === 'pending' && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  disabled={itemBusy}
                                  onClick={() =>
                                    void runItemAction(
                                      ord.id,
                                      item.id,
                                      'preparing',
                                    )
                                  }
                                >
                                  بدء
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={itemBusy}
                                onClick={() =>
                                  void runItemAction(ord.id, item.id, 'ready')
                                }
                              >
                                جاهز
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  <div className="kds-ticket-actions">
                    {ord.orderStatus === 'pending' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        disabled={isBusy}
                        onClick={() => void runOrderAction(ord.id, 'confirm')}
                      >
                        قبول وتأكيد
                      </button>
                    )}

                    {(ord.orderStatus === 'pending' ||
                      ord.orderStatus === 'confirmed') && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={isBusy}
                        onClick={() =>
                          void runOrderAction(ord.id, 'start_prep')
                        }
                      >
                        {isBusy ? 'جارٍ التنفيذ…' : 'بدء التحضير (خصم المخزون)'}
                      </button>
                    )}

                    {ord.orderStatus === 'preparing' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={isBusy}
                        onClick={() => void runOrderAction(ord.id, 'ready')}
                      >
                        {ord.allItemsReady
                          ? 'تأكيد جاهزية الطلب بالكامل ✓'
                          : 'وضع الطلب بحالة جاهز (Ready)'}
                      </button>
                    )}

                    {ord.orderStatus === 'ready' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={isBusy}
                        onClick={() => void runOrderAction(ord.id, 'serve')}
                      >
                        تسليم للخدمة (Served)
                      </button>
                    )}

                    <AppLink
                      to={`/orders/${ord.id}`}
                      className="btn btn-sm btn-outline"
                    >
                      التفاصيل
                    </AppLink>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
