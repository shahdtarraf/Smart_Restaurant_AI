import { type FormEvent, useCallback, useEffect, useState } from 'react'
import OrdersSubnav from '../../components/OrdersSubnav'
import { useAuth } from '../../context/useAuth'
import { useOrdersRealtime } from '../../hooks/useOrdersRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  cancelOrderApi,
  completeOrderApi,
  confirmOrderApi,
  fetchOrderDetailApi,
  fetchOrderTablesApi,
  markOrderReadyApi,
  serveOrderApi,
  startOrderPreparationApi,
  updatePendingOrderApi,
} from '../../services/ordersService'
import { fetchInvoiceByOrderApi } from '../../services/phase7Service'
import { INVENTORY_TX_LABELS_AR } from '../../types/inventory'
import {
  type DiningTable,
  ORDER_STATUS_LABELS_AR,
  type OrderDetail,
  type OrderLifecycleStatus,
  SLA_STATUS_LABELS_AR,
} from '../../types/orders'

const LIFECYCLE_STEPS: OrderLifecycleStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'completed',
]

function formatMoney(val: number): string {
  return `${val.toLocaleString('ar-SY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ل.س`
}

export default function OrderDetailPage({ orderId }: { orderId: string }) {
  const { user } = useAuth()
  const isKitchen = user?.role === 'kitchen_staff'
  const isCustomer = user?.role === 'customer'
  const canConfirm =
    user?.role === 'receptionist' ||
    user?.role === 'kitchen_staff' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const canPrepareAndReady =
    user?.role === 'kitchen_staff' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const canServe =
    user?.role === 'receptionist' ||
    user?.role === 'kitchen_staff' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const canComplete =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const canCancel =
    user?.role === 'customer' ||
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [tables, setTables] = useState<DiningTable[]>([])
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isActing, setIsActing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // تعديل الطلب أثناء pending
  const [showEditForm, setShowEditForm] = useState(false)
  const [editNotes, setEditNotes] = useState('')
  const [editTableId, setEditTableId] = useState('')

  // إلغاء الطلب قبل التحضير
  const [showCancelForm, setShowCancelForm] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [linkedInvoice, setLinkedInvoice] = useState<{
    orderId: string
    invoiceId: string
  } | null>(null)
  const eligibleInvoiceOrderId =
    !isKitchen && order && order.orderStatus !== 'cancelled' ? order.id : null
  const linkedInvoiceId =
    eligibleInvoiceOrderId && linkedInvoice?.orderId === eligibleInvoiceOrderId
      ? linkedInvoice.invoiceId
      : null

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useOrdersRealtime({
    channelName: `order-tracking:${orderId}`,
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    let cancelled = false

    const loadDetail = async () => {
      try {
        const res = await fetchOrderDetailApi(orderId)
        if (!cancelled) {
          setOrder(res)
          setEditNotes(res.customerNotes ?? '')
          setEditTableId(res.tableId ?? '')
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل تفاصيل الطلب',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadDetail()
    return () => {
      cancelled = true
    }
  }, [orderId, refreshTick])

  useEffect(() => {
    if (!eligibleInvoiceOrderId) {
      return
    }
    let cancelled = false
    void fetchInvoiceByOrderApi(eligibleInvoiceOrderId)
      .then((inv) => {
        if (!cancelled) {
          setLinkedInvoice({
            orderId: eligibleInvoiceOrderId,
            invoiceId: inv.id,
          })
        }
      })
      .catch(() => {
        if (!cancelled) setLinkedInvoice(null)
      })
    return () => {
      cancelled = true
    }
  }, [eligibleInvoiceOrderId, refreshTick])

  useEffect(() => {
    if (!showEditForm || order?.orderType !== 'dine_in' || tables.length > 0) {
      return
    }
    void fetchOrderTablesApi()
      .then((t) => setTables(t))
      .catch(() => undefined)
  }, [showEditForm, order?.orderType, tables.length])

  const executeTransition = async (
    action: 'confirm' | 'start_prep' | 'ready' | 'serve' | 'complete',
  ) => {
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated =
        action === 'confirm'
          ? await confirmOrderApi(orderId)
          : action === 'start_prep'
            ? await startOrderPreparationApi(orderId)
            : action === 'ready'
              ? await markOrderReadyApi(orderId)
              : action === 'serve'
                ? await serveOrderApi(orderId)
                : await completeOrderApi(orderId)
      setOrder(updated)
      setSuccessMsg(
        `تم تحديث حالة الطلب ${updated.orderNumber} إلى "${updated.orderStatusLabelAr}".`,
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة الطلب',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleSavePendingEdit = async (e: FormEvent) => {
    e.preventDefault()
    if (!order) return
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await updatePendingOrderApi(orderId, {
        customerNotes: editNotes.trim() || null,
        tableId:
          order.orderType === 'dine_in' && editTableId
            ? editTableId
            : undefined,
      })
      setOrder(updated)
      setShowEditForm(false)
      setSuccessMsg('تم تحديث بيانات الطلب قبل التحضير بنجاح.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ تعديلات الطلب',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleCancelOrder = async (e: FormEvent) => {
    e.preventDefault()
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await cancelOrderApi(orderId, cancelReason.trim())
      setOrder(updated)
      setShowCancelForm(false)
      setCancelReason('')
      setSuccessMsg(
        'تم إلغاء الطلب وتحرير حجز مكوناته المخزنية تلقائياً بنجاح.',
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إلغاء الطلب',
      )
    } finally {
      setIsActing(false)
    }
  }

  const activeStepIdx = order
    ? LIFECYCLE_STEPS.indexOf(order.orderStatus)
    : -1

  return (
    <div className="workspace-container" dir="rtl">
      <OrdersSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>
              {order ? `تفاصيل الطلب: ${order.orderNumber}` : 'تفاصيل وتتبع الطلب'}
            </h1>
            {order && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                {order.orderTypeLabelAr}
                {order.tableLabel ? ` • ${order.tableLabel}` : ''} • تاريخ الإنشاء:{' '}
                {new Date(order.placedAt).toLocaleString('ar-SY', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
              <span className="kds-live-dot" />
              {realtime.connectionState === 'connected'
                ? 'تتبع لحظي متصل'
                : realtime.connectionState === 'reconnecting'
                  ? 'إعادة اتصال…'
                  : 'مزامنة تلقائية'}
            </span>
            <AppLink to="/orders" className="btn btn-sm btn-outline">
              العودة إلى قائمة الطلبات
            </AppLink>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="alert-banner alert-success" role="status">
            {successMsg}
          </div>
        )}

        {isLoading && !order ? (
          <p className="muted-text">جارٍ تحميل بيانات الطلب…</p>
        ) : (
          order && (
            <>
              {order.orderStatus === 'cancelled' ? (
                <div className="alert-banner alert-error">
                  <strong>هذا الطلب ملغي</strong>
                  {order.cancellationReason
                    ? ` — السبب: ${order.cancellationReason}`
                    : ''}
                </div>
              ) : (
                <div className="order-stepper" aria-label="مراحل دورة حياة الطلب">
                  {LIFECYCLE_STEPS.map((st, idx) => (
                    <div
                      key={st}
                      className={`order-step-item ${
                        idx === activeStepIdx
                          ? 'current'
                          : idx < activeStepIdx
                            ? 'done'
                            : ''
                      }`}
                    >
                      {ORDER_STATUS_LABELS_AR[st]}
                    </div>
                  ))}
                </div>
              )}

              <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">الحالة التشغيلية</span>
                  <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                    {order.orderStatusLabelAr}
                  </span>
                  <span className="kpi-sub">
                    المخزون: {order.inventoryStateLabelAr}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">التوقيت المستهدف و SLA</span>
                  <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                    {order.elapsedMinutes} / {order.estimatedPrepMinutes} دقيقة
                  </span>
                  <span className="kpi-sub">
                    {SLA_STATUS_LABELS_AR[order.slaStatus]}
                    {order.delayMinutes > 0
                      ? ` (تأخير +${order.delayMinutes} د)`
                      : ''}
                  </span>
                </div>

                {!isKitchen && (
                  <>
                    <div className="kpi-card">
                      <span className="kpi-label">الإجمالي النهائي</span>
                      <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                        {formatMoney(order.totalAmount)}
                      </span>
                      <span className="kpi-sub">
                        فرعي: {formatMoney(order.subtotal)}
                        {order.discountAmount > 0
                          ? ` • خصم: ${formatMoney(order.discountAmount)}`
                          : ''}
                        {order.taxAmount > 0
                          ? ` • ضريبة: ${formatMoney(order.taxAmount)}`
                          : ''}
                      </span>
                    </div>

                    <div className="kpi-card">
                      <span className="kpi-label">الزبون وحالة السداد</span>
                      <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                        {order.customerName ?? 'زبون مباشر'}
                      </span>
                      <span className="kpi-sub">
                        السداد: {order.paymentStatusLabelAr}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {order.customerNotes && (
                <div className="kds-note-banner" style={{ marginBottom: '1rem' }}>
                  <strong>ملاحظات الطلب:</strong> {order.customerNotes}
                </div>
              )}

              {order.recipeWarnings.length > 0 && (
                <div className="alert-banner alert-warning">
                  {order.recipeWarnings.join(' — ')}
                </div>
              )}

              {/* إجراءات دورة الحياة بحسب الصلاحيات */}
              <div
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                  marginBottom: '1rem',
                }}
              >
                {canConfirm && order.orderStatus === 'pending' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isActing}
                    onClick={() => void executeTransition('confirm')}
                  >
                    تأكيد الطلب وإرساله للمطبخ
                  </button>
                )}

                {canPrepareAndReady &&
                  (order.orderStatus === 'pending' ||
                    order.orderStatus === 'confirmed') && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isActing}
                      onClick={() => void executeTransition('start_prep')}
                    >
                      بدء التحضير (خصم المخزون الذري)
                    </button>
                  )}

                {canPrepareAndReady && order.orderStatus === 'preparing' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isActing}
                    onClick={() => void executeTransition('ready')}
                  >
                    اعتماد الطلب كجاهز للتقديم
                  </button>
                )}

                {canServe && order.orderStatus === 'ready' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isActing}
                    onClick={() => void executeTransition('serve')}
                  >
                    تسجيل تسليم الطلب (Served)
                  </button>
                )}

                {canComplete &&
                  (order.orderStatus === 'served' ||
                    (order.orderStatus === 'ready' &&
                      order.orderType === 'takeaway')) && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isActing}
                      onClick={() => void executeTransition('complete')}
                    >
                      إكمال وإغلاق الطلب
                    </button>
                  )}

                {!isKitchen && order.orderStatus !== 'cancelled' && (
                  linkedInvoiceId ? (
                    <AppLink
                      to={`/billing/${linkedInvoiceId}`}
                      className="btn btn-primary btn-sm"
                    >
                      عرض الفاتورة والدفع / PDF
                    </AppLink>
                  ) : !isCustomer ? (
                    <AppLink
                      to={`/billing/new?orderId=${order.id}`}
                      className="btn btn-outline btn-sm"
                    >
                      إصدار فاتورة لهذا الطلب
                    </AppLink>
                  ) : null
                )}

                {!isKitchen && order.orderStatus === 'pending' && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={isActing}
                    onClick={() => setShowEditForm((v) => !v)}
                  >
                    {showEditForm ? 'إغلاق التعديل' : 'تعديل الملاحظات / الطاولة'}
                  </button>
                )}

                {canCancel &&
                  (order.orderStatus === 'pending' ||
                    order.orderStatus === 'confirmed') && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={isActing}
                      onClick={() => setShowCancelForm((v) => !v)}
                    >
                      {showCancelForm ? 'تراجع عن الإلغاء' : 'إلغاء الطلب'}
                    </button>
                  )}
              </div>

              {showEditForm && order.orderStatus === 'pending' && (
                <form
                  className="detail-drawer-panel"
                  style={{ marginBottom: '1rem', marginTop: 0 }}
                  onSubmit={(e) => void handleSavePendingEdit(e)}
                >
                  <h3 style={{ marginTop: 0 }}>تعديل الطلب قبل التأكيد</h3>
                  {order.orderType === 'dine_in' && tables.length > 0 && (
                    <div className="field-group" style={{ marginBottom: '0.7rem' }}>
                      <label htmlFor="edit-ord-table">الطاولة</label>
                      <select
                        id="edit-ord-table"
                        className="field-select"
                        value={editTableId}
                        onChange={(e) => setEditTableId(e.target.value)}
                      >
                        {tables.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label} (سعة {t.capacity})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="field-group">
                    <label htmlFor="edit-ord-notes">ملاحظات الطلب</label>
                    <textarea
                      id="edit-ord-notes"
                      rows={2}
                      className="field-textarea"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                    />
                  </div>
                  <div className="form-actions" style={{ marginTop: '0.75rem' }}>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={isActing}
                    >
                      حفظ التعديلات
                    </button>
                  </div>
                </form>
              )}

              {showCancelForm && (
                <form
                  className="detail-drawer-panel"
                  style={{ marginBottom: '1rem', marginTop: 0 }}
                  onSubmit={(e) => void handleCancelOrder(e)}
                >
                  <h3 style={{ marginTop: 0 }}>تأكيد إلغاء الطلب</h3>
                  <p className="muted-text" style={{ marginTop: 0 }}>
                    سيُحرر حجز مكونات المخزون تلقائياً ويعود للرصيد المتاح فور الإلغاء.
                  </p>
                  <div className="field-group">
                    <label htmlFor="cancel-ord-reason">سبب الإلغاء *</label>
                    <input
                      id="cancel-ord-reason"
                      type="text"
                      required
                      minLength={3}
                      className="field-input"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="اذكر سبب الإلغاء…"
                    />
                  </div>
                  <div className="form-actions" style={{ marginTop: '0.75rem' }}>
                    <button
                      type="submit"
                      className="btn btn-danger-outline btn-sm"
                      disabled={isActing}
                    >
                      تأكيد الإلغاء النهائي
                    </button>
                  </div>
                </form>
              )}
            </>
          )
        )}
      </section>

      {order && (
        <section className="surface-card">
          <h2>أصناف الطلب (لقطة الأسعار والأسماء وقت الإنشاء)</h2>
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الصنف</th>
                  <th>المحطة</th>
                  <th>الكمية</th>
                  {!isKitchen && (
                    <>
                      <th>سعر الوحدة (Snapshot)</th>
                      <th>الإجمالي</th>
                    </>
                  )}
                  <th>حالة التحضير</th>
                  <th>ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.menuItemNameAr}</strong>
                      <div className="field-hint">{item.menuItemSku}</div>
                    </td>
                    <td>{item.stationLabelAr}</td>
                    <td>
                      <strong>{item.quantity}</strong>
                    </td>
                    {!isKitchen && (
                      <>
                        <td>{formatMoney(item.unitPrice)}</td>
                        <td>
                          <strong>{formatMoney(item.lineTotal)}</strong>
                        </td>
                      </>
                    )}
                    <td>
                      <span
                        className={`order-status-pill order-status-${item.itemStatus}`}
                      >
                        {item.itemStatusLabelAr}
                      </span>
                      {item.preparedByName && (
                        <div className="field-hint">
                          الطاهي: {item.preparedByName}
                        </div>
                      )}
                    </td>
                    <td>{item.specialInstructions ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {order && (
        <div className="inventory-split-grid">
          <section className="surface-card">
            <h2>السجل الزمني لأحداث الطلب ({order.auditEvents.length})</h2>
            {order.auditEvents.length === 0 ? (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                لا توجد أحداث مسجلة بعد.
              </p>
            ) : (
              <div className="alert-list-stack">
                {order.auditEvents.map((ev) => (
                  <div key={ev.id} className="inventory-alert-card">
                    <div>
                      <strong>{ev.titleAr}</strong>
                      <div className="field-hint">{ev.messageAr}</div>
                      <div className="field-hint">
                        {new Date(ev.createdAt).toLocaleString('ar-SY', {
                          dateStyle: 'short',
                          timeStyle: 'medium',
                        })}
                        {ev.actorName ? ` • ${ev.actorName}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {!isCustomer && order.inventoryMovements.length > 0 && (
            <section className="surface-card">
              <h2>
                حركات المخزون المرتبطة بالطلب ({order.inventoryMovements.length})
              </h2>
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>المكون</th>
                      <th>النوع</th>
                      <th>الكمية</th>
                      <th>الفعلي قبل ← بعد</th>
                      <th>المحجوز</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.inventoryMovements.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong>{m.ingredientNameAr}</strong>
                        </td>
                        <td>{INVENTORY_TX_LABELS_AR[m.transactionType]}</td>
                        <td>
                          <span
                            className={
                              m.quantityDelta >= 0
                                ? 'delta-positive'
                                : 'delta-negative'
                            }
                          >
                            {m.quantityDelta > 0
                              ? `+${m.quantityDelta}`
                              : m.quantityDelta}{' '}
                            {m.unit}
                          </span>
                        </td>
                        <td>
                          {m.onHandBefore} ← <strong>{m.onHandAfter}</strong>
                        </td>
                        <td>
                          {m.reservedBefore} ← {m.reservedAfter}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
