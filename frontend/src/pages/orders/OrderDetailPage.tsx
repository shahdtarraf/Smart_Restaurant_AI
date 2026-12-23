import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import OrdersSubnav from '../../components/OrdersSubnav'
import { StarRatingDisplay, StarRatingInput } from '../../components/ui/StarRating'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { useOrdersRealtime } from '../../hooks/useOrdersRealtime'
import AppLink from '../../router/AppLink'
import { navigateTo } from '../../router/navigation'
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
import {
  billingExtrasApi,
  reviewsApi,
  type OrderReview,
} from '../../services/reviewsAndRecsService'
import { INVENTORY_TX_LABELS_AR } from '../../types/inventory'
import {
  type DiningTable,
  ORDER_STATUS_LABELS_AR,
  type OrderDetail,
  type OrderLifecycleStatus,
  SLA_STATUS_LABELS_AR,
} from '../../types/orders'
import {
  arabicCount,
  formatDateTime,
  formatFraction,
  formatMoney,
  formatNumber,
  formatQty,
  formatRef,
} from '../../utils/format'
import { TableLabel, minutesLabel } from './orderDisplay'

const LIFECYCLE_STEPS: OrderLifecycleStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'completed',
]

export default function OrderDetailPage({ orderId }: { orderId: string }) {
  const { user } = useAuth()
  const toast = useToast()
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
  // تقييم الطلب والأصناف (UC-14)
  const [existingReview, setExistingReview] = useState<OrderReview | null>(null)
  const [reviewSkipped, setReviewSkipped] = useState(false)
  const [serviceRating, setServiceRating] = useState(5)
  const [reviewComment, setReviewComment] = useState('')
  const [itemRatings, setItemRatings] = useState<Record<string, number>>({})
  const [isSubmittingReview, setIsSubmittingReview] = useState(false)
  const [isRequestingBill, setIsRequestingBill] = useState(false)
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
    if (!order || (order.orderStatus !== 'served' && order.orderStatus !== 'completed')) {
      return
    }
    let cancelled = false
    void reviewsApi
      .getOrderReview(order.id)
      .then((rev) => {
        if (!cancelled) {
          setExistingReview(rev)
          if (!rev) {
            const defaults: Record<string, number> = {}
            for (const it of order.items) {
              defaults[it.id] = 5
            }
            setItemRatings((prev) =>
              Object.keys(prev).length > 0 ? prev : defaults,
            )
          }
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [order])

  const handleRequestBill = async () => {
    if (!order || isRequestingBill) return
    setIsRequestingBill(true)
    try {
      const res = await billingExtrasApi.requestBill({ orderId: order.id })
      toast.success(res.messageAr)
      if (res.invoice) {
        setLinkedInvoice({ orderId: order.id, invoiceId: res.invoice.id })
        navigateTo(`/billing/${res.invoice.id}`)
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر إرسال طلب الحساب حالياً',
      )
    } finally {
      setIsRequestingBill(false)
    }
  }

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault()
    if (!order || isSubmittingReview) return
    setIsSubmittingReview(true)
    try {
      const created = await reviewsApi.submitOrderReview(order.id, {
        serviceRating,
        comment: reviewComment.trim() || null,
        itemRatings: order.items.map((it) => ({
          orderItemId: it.id,
          rating: itemRatings[it.id] ?? serviceRating,
        })),
      })
      setExistingReview(created)
      toast.success(
        'شكراً لمشاركتك! تم حفظ تقييمك وتحديث متوسط تقييم الأطباق.',
      )
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر حفظ التقييم حالياً',
      )
    } finally {
      setIsSubmittingReview(false)
    }
  }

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
    if (isActing) return
    setIsActing(true)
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
      toast.success(
        `تم تحديث حالة الطلب ${updated.orderNumber} إلى "${updated.orderStatusLabelAr}".`,
      )
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة الطلب',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleSavePendingEdit = async (e: FormEvent) => {
    e.preventDefault()
    if (!order || isActing) return
    setIsActing(true)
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
      toast.success('تم تحديث بيانات الطلب بنجاح.')
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر حفظ تعديلات الطلب',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleCancelOrder = async (e: FormEvent) => {
    e.preventDefault()
    if (isActing) return
    setIsActing(true)
    try {
      const updated = await cancelOrderApi(orderId, cancelReason.trim())
      setOrder(updated)
      setShowCancelForm(false)
      setCancelReason('')
      toast.success(
        isCustomer
          ? 'تم إلغاء طلبك بنجاح.'
          : 'تم إلغاء الطلب وتحرير حجز مكوناته المخزنية تلقائياً.',
      )
    } catch (err) {
      toast.error(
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
              {order ? `تفاصيل الطلب ${formatRef(order.orderNumber)}` : 'تفاصيل وتتبع الطلب'}
            </h1>
            {order && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                {order.orderTypeLabelAr}
                {order.tableLabel && (
                  <>
                    {' '}• <TableLabel label={order.tableLabel} />
                  </>
                )}{' '}
                • تاريخ الطلب:{' '}
                <span className="nowrap">{formatDateTime(order.placedAt)}</span>
              </p>
            )}
          </div>
          <div className="inline-actions">
            {!isCustomer && (
              <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
                <span className="kds-live-dot" />
                {realtime.connectionState === 'connected'
                  ? 'تتبع لحظي متصل'
                  : realtime.connectionState === 'reconnecting'
                    ? 'إعادة اتصال…'
                    : 'مزامنة تلقائية'}
              </span>
            )}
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
                  <span className="kpi-label">
                    {isCustomer ? 'حالة الطلب' : 'الحالة التشغيلية'}
                  </span>
                  <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                    {order.orderStatusLabelAr}
                  </span>
                  {!isCustomer && (
                    <span className="kpi-sub">
                      المخزون: {order.inventoryStateLabelAr}
                    </span>
                  )}
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">
                    {isCustomer ? 'وقت التحضير المقدر' : 'التوقيت المستهدف و SLA'}
                  </span>
                  <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                    {isCustomer
                      ? minutesLabel(order.estimatedPrepMinutes)
                      : `${formatFraction(Math.floor(order.elapsedMinutes), order.estimatedPrepMinutes)} دقيقة`}
                  </span>
                  {!isCustomer && (
                    <span className="kpi-sub">
                      {SLA_STATUS_LABELS_AR[order.slaStatus]}
                      {order.delayMinutes > 0
                        ? ` (تأخير +${formatNumber(order.delayMinutes)} د)`
                        : ''}
                    </span>
                  )}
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

              {!isCustomer && order.recipeWarnings.length > 0 && (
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
                      className="btn btn-secondary btn-sm"
                    >
                      إصدار فاتورة لهذا الطلب
                    </AppLink>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={isRequestingBill}
                      onClick={() => void handleRequestBill()}
                    >
                      {isRequestingBill ? 'جارٍ طلب الحساب…' : 'طلب الحساب / الفاتورة'}
                    </button>
                  )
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
                  {!isCustomer && (
                    <p className="muted-text" style={{ marginTop: 0 }}>
                      سيُحرر حجز مكونات المخزون تلقائياً ويعود للرصيد المتاح فور الإلغاء.
                    </p>
                  )}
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
                      className={`btn btn-danger btn-sm ${isActing ? 'is-loading' : ''}`}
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
          <h2>{isCustomer ? 'أصناف طلبك' : 'أصناف الطلب'}</h2>
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الصنف</th>
                  {!isCustomer && <th>المحطة</th>}
                  <th>الكمية</th>
                  {!isKitchen && (
                    <>
                      <th>سعر الوحدة</th>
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
                      {!isCustomer && (
                        <div className="field-hint nowrap">
                          {formatRef(item.menuItemSku)}
                        </div>
                      )}
                    </td>
                    {!isCustomer && <td>{item.stationLabelAr}</td>}
                    <td className="num">
                      <strong>{item.quantity}</strong>
                    </td>
                    {!isKitchen && (
                      <>
                        <td className="nowrap">{formatMoney(item.unitPrice)}</td>
                        <td className="nowrap">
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
                      {!isCustomer && item.preparedByName && (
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

      {/* قسم تقييم الطلب والأصناف (مُفعّل فقط بعد التسليم أو الإكمال) */}
      {order &&
        (order.orderStatus === 'served' || order.orderStatus === 'completed') && (
          <section className="surface-card" id="review">
            <div className="surface-header">
              <div>
                <h2 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Star size={18} aria-hidden="true" style={{ color: 'var(--gold-500)' }} />
                  تقييم الطلب والأصناف
                </h2>
                <p className="muted-text" style={{ margin: 0, fontSize: '0.86rem' }}>
                  قيّم كل طبق والخدمة العامة من 1 إلى 5 نجوم لتحسين جودة التجربة وتوصياتك.
                </p>
              </div>
              {existingReview && !isCustomer && (
                <span
                  className={`badge ${
                    existingReview.sentimentLabel === 'negative'
                      ? 'badge-danger'
                      : existingReview.sentimentLabel === 'positive'
                        ? 'badge-success'
                        : 'badge-neutral'
                  }`}
                >
                  تحليل المشاعر:{' '}
                  {existingReview.sentimentLabel === 'positive'
                    ? 'إيجابي'
                    : existingReview.sentimentLabel === 'negative'
                      ? 'سلبي (إشعار للإدارة)'
                      : 'محايد'}
                </span>
              )}
            </div>

            {existingReview ? (
              <div className="stack-sm">
                <div className="inline-actions">
                  <span>تقييم الخدمة العامة:</span>
                  <StarRatingDisplay rating={existingReview.serviceRating} />
                  <span>• التقييم الإجمالي:</span>
                  <StarRatingDisplay rating={existingReview.overallRating} />
                </div>
                {existingReview.comment && (
                  <p className="detail-drawer-panel" style={{ marginTop: 0 }}>
                    "{existingReview.comment}"
                  </p>
                )}
                {existingReview.itemReviews.length > 0 && (
                  <div className="grid-2">
                    {existingReview.itemReviews.map((ir) => (
                      <div key={ir.id} className="inventory-alert-card">
                        <strong>{ir.menuItemNameAr}</strong>
                        <StarRatingDisplay rating={ir.rating} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : isCustomer && !reviewSkipped ? (
              <form
                className="form-stack"
                onSubmit={(e) => void handleSubmitReview(e)}
              >
                <div className="inventory-alert-card">
                  <div>
                    <strong>التقييم العام للخدمة والتجربة</strong>
                    <div className="field-hint">من 1 (ضعيف) إلى 5 (ممتاز)</div>
                  </div>
                  <StarRatingInput
                    value={serviceRating}
                    onChange={setServiceRating}
                    ariaLabel="التقييم العام للخدمة"
                  />
                </div>

                <div className="stack-sm">
                  <strong style={{ fontSize: '0.92rem' }}>تقييم كل طبق:</strong>
                  {order.items.map((item) => (
                    <div key={item.id} className="inventory-alert-card">
                      <div>
                        <strong>{item.menuItemNameAr}</strong>
                        <div className="field-hint">الكمية: {item.quantity}</div>
                      </div>
                      <StarRatingInput
                        value={itemRatings[item.id] ?? 5}
                        onChange={(val) =>
                          setItemRatings((prev) => ({ ...prev, [item.id]: val }))
                        }
                        ariaLabel={`تقييم ${item.menuItemNameAr}`}
                      />
                    </div>
                  ))}
                </div>

                <div className="field-group">
                  <label htmlFor="order-review-comment">
                    ملاحظات إضافية (اختياري — بالعربية أو الإنجليزية)
                  </label>
                  <textarea
                    id="order-review-comment"
                    rows={3}
                    className="field-textarea"
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="أخبرنا بما أعجبك أو أي ملاحظة تود مشاركتها مع إدارة المطعم…"
                  />
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-gold"
                    disabled={isSubmittingReview}
                  >
                    {isSubmittingReview ? 'جارٍ إرسال التقييم…' : 'إرسال التقييم'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setReviewSkipped(true)}
                  >
                    تخطي التقييم الآن
                  </button>
                </div>
              </form>
            ) : reviewSkipped ? (
              <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                <span className="muted-text">
                  تم تخطي التقييم مؤقتاً؛ يمكنك العودة لتقييم طلبك في أي وقت.
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => setReviewSkipped(false)}
                >
                  فتح نموذج التقييم
                </button>
              </div>
            ) : (
              <p className="muted-text" style={{ margin: 0 }}>
                لم يُرسل الزبون تقييماً لهذا الطلب بعد.
              </p>
            )}
          </section>
        )}

      {order && !isCustomer && (
        <div className="inventory-split-grid">
          <section className="surface-card">
            <h2>
              السجل الزمني لأحداث الطلب (
              {arabicCount(order.auditEvents.length, {
                one: 'حدث',
                two: 'حدثان',
                few: 'أحداث',
                many: 'حدثاً',
              })}
              )
            </h2>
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
                      <div className="field-hint nowrap">
                        {formatDateTime(ev.createdAt)}
                        {ev.actorName ? ` • ${ev.actorName}` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {order.inventoryMovements.length > 0 && (
            <section className="surface-card">
              <h2>
                حركات المخزون المرتبطة بالطلب (
                {arabicCount(order.inventoryMovements.length, {
                  one: 'حركة',
                  two: 'حركتان',
                  few: 'حركات',
                  many: 'حركة',
                })}
                )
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
                        <td className="nowrap">
                          <span
                            className={
                              m.quantityDelta >= 0
                                ? 'delta-positive'
                                : 'delta-negative'
                            }
                          >
                            {m.quantityDelta > 0 ? '+' : ''}
                            {formatQty(m.quantityDelta, m.unit)}
                          </span>
                        </td>
                        <td className="nowrap">
                          {formatQty(m.onHandBefore)} ←{' '}
                          <strong>{formatQty(m.onHandAfter)}</strong>
                        </td>
                        <td className="nowrap">
                          {formatQty(m.reservedBefore)} ←{' '}
                          {formatQty(m.reservedAfter)}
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
