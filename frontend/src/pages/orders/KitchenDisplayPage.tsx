import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { useToast } from '../../components/ui/Toast'
import {
  arabicCount,
  formatFraction,
  formatQty,
  formatRef,
  formatTime,
} from '../../utils/format'
import OrdersSubnav from '../../components/OrdersSubnav'
import { useOrdersRealtime } from '../../hooks/useOrdersRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { submitKitchenShortageReportApi } from '../../services/inventoryService'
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
  KDS_PRIORITY_LABELS_AR,
  KITCHEN_STATION_LABELS_AR,
  KITCHEN_STATIONS,
  type KdsItemIngredient,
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
  const toast = useToast()
  const inFlightRef = useRef(new Set<string>())

  // نافذة إبلاغ المطبخ عن نفاد مكون (UC-08 / AD-5)
  const [shortageTarget, setShortageTarget] = useState<{
    ingredient: KdsItemIngredient
    station: KitchenStation
  } | null>(null)
  const [shortageNotes, setShortageNotes] = useState('')
  const [disableLinkedItems, setDisableLinkedItems] = useState(true)
  const [submittingShortage, setSubmittingShortage] = useState(false)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useOrdersRealtime({
    channelName: 'kds-orders-feed',
    onAuthoritativeRefresh: triggerRefresh,
    fallbackPollMs: 12_000,
  })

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
              : 'تعذّر تحميل طلبات المطبخ',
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
    // الساعة أحادية الاتجاه: تبدأ من وقت إنشاء الطلب (مطابقة للخادم)
    const startMs = Date.parse(ord.placedAt)
    if (!Number.isFinite(startMs)) return ord.elapsedMinutes
    return Math.max(0, Math.round(((serverNowMs - startMs) / 60_000) * 10) / 10)
  }

  const runOrderAction = async (
    orderId: string,
    action: 'confirm' | 'start_prep' | 'ready' | 'serve',
  ) => {
    const key = `ord:${orderId}`
    if (inFlightRef.current.has(key)) return
    inFlightRef.current.add(key)
    setBusyKey(key)
    try {
      const updated =
        action === 'confirm'
          ? await confirmOrderApi(orderId)
          : action === 'start_prep'
            ? await startOrderPreparationApi(orderId)
            : action === 'ready'
              ? await markOrderReadyApi(orderId)
              : await serveOrderApi(orderId)
      toast.success(
        `الطلب ${updated.orderNumber}: ${updated.orderStatusLabelAr}`,
      )
      triggerRefresh()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تنفيذ إجراء المطبخ',
      )
    } finally {
      inFlightRef.current.delete(key)
      setBusyKey(null)
    }
  }

  const runItemAction = async (
    orderId: string,
    itemId: string,
    status: 'preparing' | 'ready',
  ) => {
    const key = `item:${itemId}`
    if (inFlightRef.current.has(key)) return
    inFlightRef.current.add(key)
    setBusyKey(key)
    try {
      await updateKdsItemStatusApi(orderId, itemId, status)
      toast.success(
        status === 'ready'
          ? 'تم تعليم الصنف كجاهز للتقديم'
          : 'تم بدء تحضير الصنف في المحطة',
      )
      triggerRefresh()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة الصنف',
      )
    } finally {
      inFlightRef.current.delete(key)
      setBusyKey(null)
    }
  }

  const handleSubmitShortage = async (e: FormEvent) => {
    e.preventDefault()
    if (!shortageTarget || submittingShortage) return
    setSubmittingShortage(true)
    try {
      const res = await submitKitchenShortageReportApi({
        ingredientId: shortageTarget.ingredient.ingredientId,
        urgency: 'out_of_stock',
        station: KITCHEN_STATION_LABELS_AR[shortageTarget.station],
        notes:
          shortageNotes.trim() ||
          `بلاغ فوري من المطبخ بنفاد المكون (${shortageTarget.ingredient.nameAr})`,
        disableLinkedItems,
      })
      const disabledNames = (res.disabledMenuItems ?? [])
        .map((d) => d.nameAr)
        .join('، ')
      toast.success(
        `تم إشعار مسؤول المخزون فوراً بنفاد "${shortageTarget.ingredient.nameAr}"${
          disabledNames
            ? ` — وتم إيقاف الأصناف المرتبطة تلقائياً: ${disabledNames}`
            : ''
        }.`,
      )
      setShortageTarget(null)
      setShortageNotes('')
      triggerRefresh()
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'تعذّر إرسال بلاغ نفاد المكون إلى المخزون',
      )
    } finally {
      setSubmittingShortage(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <OrdersSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>شاشة المطبخ الحية</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              ترتيب ذكي بالأولوية وزمن التحضير، عرض المكونات التفصيلية لكل طبق،
              إبلاغ فوري عن نفاد المكونات، والخصم الذري للمخزون عند بدء التحضير.
            </p>
          </div>
          <div className="inline-actions">
            <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
              <span className="kds-live-dot" />
              {realtime.connectionState === 'connected'
                ? 'متصل لحظياً'
                : realtime.connectionState === 'reconnecting'
                  ? 'إعادة الاتصال…'
                  : 'تحديث تلقائي كل 12 ثانية'}
            </span>
            <AppLink to="/inventory/stock" className="btn btn-sm btn-danger-outline">
              إبلاغ نقص مكون عام
            </AppLink>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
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

        {queue && (
          <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
            <div className="kpi-tile">
              <span className="kpi-label">طلبات جديدة (بانتظار البدء)</span>
              <span className="kpi-value">
                {queue.summary.pendingCount + queue.summary.confirmedCount}
              </span>
              <span className="kpi-sub">
                {arabicCount(queue.summary.pendingCount, {
                  one: 'طلب معلّق',
                  two: 'طلبان معلّقان',
                  few: 'طلبات معلّقة',
                  many: 'طلباً معلّقاً',
                })}{' '}
                •{' '}
                {arabicCount(queue.summary.confirmedCount, {
                  one: 'طلب مؤكد',
                  two: 'طلبان مؤكدان',
                  few: 'طلبات مؤكدة',
                  many: 'طلباً مؤكداً',
                })}
              </span>
            </div>

            <div className="kpi-tile kpi-tile--gold">
              <span className="kpi-label">قيد التحضير الآن</span>
              <span className="kpi-value">{queue.summary.preparingCount}</span>
              <span className="kpi-sub">محطات المطبخ النشطة</span>
            </div>

            <div className="kpi-tile kpi-tile--success">
              <span className="kpi-label">جاهزة للتسليم</span>
              <span className="kpi-value" style={{ color: 'var(--success)' }}>
                {queue.summary.readyCount}
              </span>
              <span className="kpi-sub">بانتظار تقديم الصالة</span>
            </div>

            <div
              className={`kpi-tile ${
                queue.summary.delayedCount > 0
                  ? 'kpi-tile--danger'
                  : 'kpi-tile--success'
              }`}
            >
              <span className="kpi-label">طلبات متأخرة (SLA)</span>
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

        <div className="op-tabs-bar" role="tablist" aria-label="أقسام طابور المطبخ">
          {(
            [
              ['all_active', 'الكل (النشطة)'],
              ['new_orders', 'طلبات جديدة'],
              ['preparing', 'قيد التحضير'],
              ['ready', 'جاهزة'],
              ['delayed', 'متأخرة (عاجل)'],
              ['completed_history', 'المكتملة مؤخراً'],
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
            <p>ستظهر الطلبات الجديدة والتحديثات هنا تلقائياً فور وصولها.</p>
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
                      <h2 className="kds-order-num nowrap">
                        {formatRef(ord.orderNumber)}
                      </h2>
                      <div className="field-hint">
                        {ord.orderTypeLabelAr}
                        {ord.tableLabel ? ` • ${ord.tableLabel}` : ''}
                      </div>
                      <div className="field-hint">
                        الإنشاء:{' '}
                        <span className="nowrap">{formatTime(ord.placedAt)}</span>
                      </div>
                    </div>

                    <div className="kds-timer-box">
                      <div
                        className={`order-status-pill sla-pill-${
                          isOrderDelayed ? 'delayed' : ord.slaStatus
                        }`}
                      >
                        <span
                          className="nowrap"
                          style={{ fontSize: '1.5rem', fontWeight: 800 }}
                        >
                          {formatFraction(
                            Math.floor(liveElapsed),
                            ord.estimatedPrepMinutes,
                          )}
                        </span>{' '}
                        دقيقة
                      </div>
                      {ord.priorityLevel && (
                        <span
                          className={`badge ${
                            ord.priorityLevel === 'critical'
                              ? 'badge-danger'
                              : ord.priorityLevel === 'high'
                                ? 'badge-warning'
                                : 'badge-neutral'
                          }`}
                        >
                          أولوية:{' '}
                          {ord.priorityLabelAr ??
                            KDS_PRIORITY_LABELS_AR[ord.priorityLevel]}
                        </span>
                      )}
                      {ord.actualPrepMinutes !== null &&
                        ord.actualPrepMinutes !== undefined && (
                          <span className="field-hint">
                            زمن التحضير الفعلي:{' '}
                            {arabicCount(ord.actualPrepMinutes, {
                              one: 'دقيقة',
                              two: 'دقيقتان',
                              few: 'دقائق',
                              many: 'دقيقة',
                            })}
                          </span>
                        )}
                      <span
                        className={`badge ${
                          ord.orderStatus === 'ready' ||
                          ord.orderStatus === 'served' ||
                          ord.orderStatus === 'completed'
                            ? 'badge-success'
                            : ord.orderStatus === 'preparing'
                              ? 'badge-info'
                              : ord.orderStatus === 'cancelled'
                                ? 'badge-danger'
                                : 'badge-warning'
                        }`}
                      >
                        {ord.orderStatusLabelAr}
                      </span>
                    </div>
                  </div>

                  <div className="inline-actions" style={{ gap: '0.35rem' }}>
                    {ord.stationsPresent.length === 1 &&
                      ord.stationsPresent.map((st) => (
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
                          <div className="kds-item-row-top">
                            <div
                              style={{
                                display: 'flex',
                                gap: '0.55rem',
                                alignItems: 'flex-start',
                              }}
                            >
                              <span className="kds-item-qty">
                                <span className="num">×{item.quantity}</span>
                              </span>
                              <div>
                                <strong>{item.menuItemNameAr}</strong>
                                <div className="field-hint">
                                  {ord.stationsPresent.length > 1
                                    ? `${item.stationLabelAr} • `
                                    : ''}
                                  {item.itemStatusLabelAr}
                                </div>
                                {item.specialInstructions && (
                                  <div
                                    className="field-hint"
                                    style={{
                                      color: 'var(--warning)',
                                      fontWeight: 700,
                                    }}
                                  >
                                    ملاحظة: {item.specialInstructions}
                                  </div>
                                )}
                              </div>
                            </div>

                            {ord.orderStatus === 'preparing' && !isDone && (
                              <div className="inline-actions" style={{ gap: '0.3rem' }}>
                                {item.itemStatus === 'pending' && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-secondary"
                                    disabled={itemBusy}
                                    onClick={() =>
                                      void runItemAction(
                                        ord.id,
                                        item.id,
                                        'preparing',
                                      )
                                    }
                                  >
                                    {itemBusy ? 'جارٍ…' : 'بدء'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-sm btn-success"
                                  disabled={itemBusy}
                                  onClick={() =>
                                    void runItemAction(ord.id, item.id, 'ready')
                                  }
                                >
                                  {itemBusy ? 'جارٍ…' : 'جاهز'}
                                </button>
                              </div>
                            )}
                          </div>

                          {item.ingredients && item.ingredients.length > 0 && (
                            <div className="kds-ingredients-chips">
                              {item.ingredients.map((ing) => (
                                <span
                                  key={ing.ingredientId}
                                  className={`kds-ing-chip kds-ing-chip--${ing.stockStatus}`}
                                >
                                  <span>
                                    {ing.nameAr}:{' '}
                                    {formatQty(ing.quantityRequired, ing.unit)}
                                    {item.quantity > 1 &&
                                      ing.perPortionQuantity !== undefined && (
                                        <span className="field-hint">
                                          {' '}
                                          (للحصة{' '}
                                          {formatQty(
                                            ing.perPortionQuantity,
                                            ing.unit,
                                          )}
                                          )
                                        </span>
                                      )}
                                  </span>
                                  {(item.itemStatus === 'pending' ||
                                    item.itemStatus === 'preparing') &&
                                    ['pending', 'confirmed', 'preparing'].includes(
                                      ord.orderStatus,
                                    ) && (
                                  <button
                                    type="button"
                                    title="إبلاغ فوري عن نفاد هذا المكون"
                                    style={{
                                      border: 'none',
                                      background: 'transparent',
                                      color: 'var(--danger)',
                                      fontWeight: 800,
                                      fontSize: '0.74rem',
                                      cursor: 'pointer',
                                      padding: '0 2px',
                                    }}
                                    onClick={() => {
                                      setShortageTarget({
                                        ingredient: ing,
                                        station: item.station,
                                      })
                                      setDisableLinkedItems(true)
                                      setShortageNotes(
                                        `نفاد مكون ${ing.nameAr} أثناء تحضير الطلب ${ord.orderNumber}`,
                                      )
                                    }}
                                  >
                                    [إبلاغ نفاد]
                                  </button>
                                  )}
                                </span>
                              ))}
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
                        className="btn btn-secondary"
                        disabled={isBusy}
                        onClick={() => void runOrderAction(ord.id, 'confirm')}
                      >
                        {isBusy ? 'جارٍ التنفيذ…' : 'قبول وتأكيد'}
                      </button>
                    )}

                    {(ord.orderStatus === 'pending' ||
                      ord.orderStatus === 'confirmed') && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={isBusy}
                        onClick={() =>
                          void runOrderAction(ord.id, 'start_prep')
                        }
                      >
                        {isBusy ? 'جارٍ التنفيذ…' : 'بدء التحضير'}
                      </button>
                    )}

                    {ord.orderStatus === 'preparing' && (
                      <button
                        type="button"
                        className="btn btn-success"
                        disabled={isBusy}
                        onClick={() => void runOrderAction(ord.id, 'ready')}
                      >
                        {isBusy
                          ? 'جارٍ التنفيذ…'
                          : ord.allItemsReady
                            ? 'تأكيد جاهزية الطلب بالكامل'
                            : 'وضع الطلب بحالة جاهز'}
                      </button>
                    )}

                    {ord.orderStatus === 'ready' && (
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={isBusy}
                        onClick={() => void runOrderAction(ord.id, 'serve')}
                      >
                        {isBusy ? 'جارٍ التنفيذ…' : 'تسليم للخدمة'}
                      </button>
                    )}

                    <AppLink
                      to={`/orders/${ord.id}`}
                      className="btn btn-secondary"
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

      {shortageTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setShortageTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginBottom: '0.35rem', color: 'var(--danger)' }}>
              إبلاغ فوري عن نفاد مكون: {shortageTarget.ingredient.nameAr}
            </h2>
            <p className="muted-text" style={{ fontSize: '0.88rem' }}>
              سيُرسل تنبيه عاجل فوراً إلى مسؤول المخزون ومدير المطعم، مع إمكانية
              إيقاف جميع الأصناف المرتبطة بهذا المكون تلقائياً من القائمة.
            </p>
            <form
              className="form-stack"
              onSubmit={(e) => void handleSubmitShortage(e)}
            >
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={disableLinkedItems}
                  onChange={(e) => setDisableLinkedItems(e.target.checked)}
                />
                <span>إيقاف الأصناف المرتبطة بهذا المكون تلقائياً من القائمة</span>
              </label>

              <div className="field-group">
                <label htmlFor="kds-shortage-notes">تفاصيل البلاغ *</label>
                <textarea
                  id="kds-shortage-notes"
                  rows={3}
                  required
                  minLength={5}
                  className="field-textarea"
                  value={shortageNotes}
                  onChange={(e) => setShortageNotes(e.target.value)}
                />
              </div>

              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-danger"
                  disabled={submittingShortage}
                >
                  {submittingShortage
                    ? 'جارٍ الإبلاغ وإيقاف الأصناف…'
                    : 'تأكيد نفاد المكون وإشعار المخزون'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShortageTarget(null)}
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
