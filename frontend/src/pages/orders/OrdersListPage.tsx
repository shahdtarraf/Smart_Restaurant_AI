import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../../components/ui/Toast'
import {
  arabicCount,
  formatDateTime,
  formatMoney,
  formatRef,
} from '../../utils/format'
import { TableLabel, minutesLabel, unitsLabel } from './orderDisplay'
import OrdersSubnav from '../../components/OrdersSubnav'
import { useAuth } from '../../context/useAuth'
import { useOrdersRealtime } from '../../hooks/useOrdersRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  confirmOrderApi,
  fetchOrdersApi,
  serveOrderApi,
  completeOrderApi,
} from '../../services/ordersService'
import {
  INVENTORY_COMMITMENT_LABELS_AR,
  ORDER_LIFECYCLE_STATUSES,
  ORDER_STATUS_LABELS_AR,
  ORDER_TYPE_LABELS_AR,
  type OrderLifecycleStatus,
  type OrderSummary,
  type OrderType,
  SLA_STATUS_LABELS_AR,
} from '../../types/orders'

export default function OrdersListPage() {
  const { user } = useAuth()
  const isCustomer = user?.role === 'customer'
  const isKitchen = user?.role === 'kitchen_staff'
  const canConfirm =
    user?.role === 'receptionist' ||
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

  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<OrderLifecycleStatus | ''>('')
  const [orderTypeFilter, setOrderTypeFilter] = useState<OrderType | ''>('')
  const [activeOnly, setActiveOnly] = useState(true)
  const [refreshTick, setRefreshTick] = useState(0)

  const [isLoading, setIsLoading] = useState(true)
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const toast = useToast()
  const inFlightRef = useRef(false)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useOrdersRealtime({
    channelName: 'kds-orders-feed',
    enabled: !isCustomer,
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    let cancelled = false

    const loadOrders = async () => {
      setIsLoading(true)
      try {
        const res = await fetchOrdersApi({
          search: search.trim() || undefined,
          status: statusFilter || undefined,
          orderType: orderTypeFilter || undefined,
          activeOnly: statusFilter ? undefined : activeOnly || undefined,
          page,
          pageSize: 15,
        })
        if (!cancelled) {
          setOrders(res.items)
          setTotal(res.total)
          setTotalPages(res.totalPages)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل قائمة الطلبات حالياً',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadOrders()
    return () => {
      cancelled = true
    }
  }, [search, statusFilter, orderTypeFilter, activeOnly, page, refreshTick])

  const runQuickAction = async (
    orderId: string,
    action: 'confirm' | 'serve' | 'complete',
  ) => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    setBusyOrderId(orderId)
    try {
      const updated =
        action === 'confirm'
          ? await confirmOrderApi(orderId)
          : action === 'serve'
            ? await serveOrderApi(orderId)
            : await completeOrderApi(orderId)
      toast.success(
        `تم تحديث حالة الطلب ${updated.orderNumber} إلى "${updated.orderStatusLabelAr}".`,
      )
      triggerRefresh()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تنفيذ الإجراء على الطلب',
      )
    } finally {
      inFlightRef.current = false
      setBusyOrderId(null)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <OrdersSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{isCustomer ? 'طلباتي ومتابعة التحضير' : 'إدارة طلبات المطعم'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isCustomer
                ? `${arabicCount(total, { one: 'طلب', two: 'طلبان', few: 'طلبات', many: 'طلباً' })} • تابع حالة طلباتك لحظة بلحظة.`
                : `${arabicCount(total, { one: 'طلب مطابق', two: 'طلبان مطابقان', few: 'طلبات مطابقة', many: 'طلباً مطابقاً' })} • متابعة فورية لدورة حياة الطلبات وحالة حجز وخصم المخزون.`}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {!isCustomer && (
              <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
                <span className="kds-live-dot" />
                {realtime.connectionState === 'connected'
                  ? 'مزامنة لحظية نشطة'
                  : realtime.connectionState === 'reconnecting'
                    ? 'إعادة اتصال…'
                    : 'تحديث تلقائي'}
              </span>
            )}
            {!isKitchen && (
              <AppLink to="/orders/new" className="btn btn-sm btn-primary">
                + طلب جديد (POS)
              </AppLink>
            )}
            <button
              type="button"
              className={`btn btn-sm btn-outline ${isLoading ? 'is-loading' : ''}`}
              disabled={isLoading}
              onClick={triggerRefresh}
            >
              تحديث
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="filter-toolbar">
          <input
            type="search"
            className="field-input"
            placeholder="بحث برقم الطلب أو اسم الزبون أو الطاولة…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />

          <select
            className="field-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as OrderLifecycleStatus | '')
              setPage(1)
            }}
          >
            <option value="">جميع الحالات</option>
            {ORDER_LIFECYCLE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {ORDER_STATUS_LABELS_AR[st]}
              </option>
            ))}
          </select>

          <select
            className="field-select"
            value={orderTypeFilter}
            onChange={(e) => {
              setOrderTypeFilter(e.target.value as OrderType | '')
              setPage(1)
            }}
          >
            <option value="">جميع الأنواع</option>
            <option value="dine_in">{ORDER_TYPE_LABELS_AR.dine_in}</option>
            <option value="takeaway">{ORDER_TYPE_LABELS_AR.takeaway}</option>
          </select>

          {!statusFilter && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontWeight: 600,
                fontSize: '0.88rem',
              }}
            >
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={(e) => {
                  setActiveOnly(e.target.checked)
                  setPage(1)
                }}
              />
              الطلبات النشطة فقط
            </label>
          )}
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل الطلبات…</p>
        ) : orders.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد طلبات مطابقة</h3>
            <p>جرّب توسيع معايير التصفية أو إنشاء طلب جديد.</p>
          </div>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>رقم الطلب</th>
                  <th>النوع / الطاولة</th>
                  {!isKitchen && <th>الزبون</th>}
                  <th>الأصناف</th>
                  {!isKitchen && <th>الإجمالي</th>}
                  <th>حالة الطلب</th>
                  {!isCustomer && <th>المخزون</th>}
                  <th>{isCustomer ? 'الوقت' : 'الوقت / SLA'}</th>
                  <th>الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td>
                      <AppLink to={`/orders/${ord.id}`}>
                        <strong className="nowrap">{formatRef(ord.orderNumber)}</strong>
                      </AppLink>
                      <div className="field-hint nowrap">
                        {formatDateTime(ord.placedAt)}
                      </div>
                    </td>
                    <td>
                      {ord.orderTypeLabelAr}
                      {ord.tableLabel && (
                        <div className="field-hint">
                          <TableLabel label={ord.tableLabel} />
                        </div>
                      )}
                    </td>
                    {!isKitchen && <td>{ord.customerName ?? 'زبون مباشر'}</td>}
                    <td>
                      {unitsLabel(ord.totalUnitsCount, ord.itemsCount)}
                    </td>
                    {!isKitchen && (
                      <td>
                        <strong className="nowrap">{formatMoney(ord.totalAmount)}</strong>
                      </td>
                    )}
                    <td>
                      <span
                        className={`order-status-pill order-status-${ord.orderStatus}`}
                      >
                        {ord.orderStatusLabelAr}
                      </span>
                    </td>
                    {!isCustomer && (
                      <td>
                        <span className="field-hint">
                          {INVENTORY_COMMITMENT_LABELS_AR[ord.inventoryState]}
                        </span>
                      </td>
                    )}
                    <td>
                      {isCustomer ? (
                        <span className="field-hint">
                          {minutesLabel(ord.elapsedMinutes)}
                        </span>
                      ) : (
                        <span
                          className={`order-status-pill sla-pill-${ord.slaStatus}`}
                        >
                          {SLA_STATUS_LABELS_AR[ord.slaStatus]} •{' '}
                          {minutesLabel(ord.elapsedMinutes)}
                        </span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <AppLink
                          to={`/orders/${ord.id}`}
                          className="btn btn-sm btn-outline"
                        >
                          التفاصيل
                        </AppLink>
                        {canConfirm && ord.orderStatus === 'pending' && (
                          <button
                            type="button"
                            className={`btn btn-sm btn-primary ${busyOrderId === ord.id ? 'is-loading' : ''}`}
                            disabled={busyOrderId !== null}
                            onClick={() => void runQuickAction(ord.id, 'confirm')}
                          >
                            تأكيد
                          </button>
                        )}
                        {canServe && ord.orderStatus === 'ready' && (
                          <button
                            type="button"
                            className={`btn btn-sm btn-primary ${busyOrderId === ord.id ? 'is-loading' : ''}`}
                            disabled={busyOrderId !== null}
                            onClick={() => void runQuickAction(ord.id, 'serve')}
                          >
                            تسليم
                          </button>
                        )}
                        {canComplete &&
                          (ord.orderStatus === 'served' ||
                            (ord.orderStatus === 'ready' &&
                              ord.orderType === 'takeaway')) && (
                            <button
                              type="button"
                              className={`btn btn-sm btn-outline ${busyOrderId === ord.id ? 'is-loading' : ''}`}
                              disabled={busyOrderId !== null}
                              onClick={() =>
                                void runQuickAction(ord.id, 'complete')
                              }
                            >
                              إكمال
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pagination-bar">
          <span>
            صفحة <span className="num">{page}</span> من <span className="num">{totalPages}</span> ({arabicCount(total, { one: 'طلب', two: 'طلبان', few: 'طلبات', many: 'طلباً' })})
          </span>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              السابق
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              التالي
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
