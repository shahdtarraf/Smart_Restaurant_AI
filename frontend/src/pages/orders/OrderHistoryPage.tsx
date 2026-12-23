import { useEffect, useState } from 'react'
import OrdersSubnav from '../../components/OrdersSubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchOrdersApi } from '../../services/ordersService'
import {
  INVENTORY_COMMITMENT_LABELS_AR,
  ORDER_TYPE_LABELS_AR,
  type OrderSummary,
  type OrderType,
} from '../../types/orders'
import {
  arabicCount,
  formatDateTime,
  formatFraction,
  formatMoney,
  formatNumber,
  formatRef,
} from '../../utils/format'
import { TableLabel, minutesLabel } from './orderDisplay'

export default function OrderHistoryPage() {
  const { user } = useAuth()
  const isKitchen = user?.role === 'kitchen_staff'
  const isCustomer = user?.role === 'customer'

  const [historyStatus, setHistoryStatus] = useState<'completed' | 'cancelled'>(
    'completed',
  )
  const [orderType, setOrderType] = useState<OrderType | ''>('')
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [page, setPage] = useState(1)

  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadHistory = async () => {
      setIsLoading(true)
      try {
        const res = await fetchOrdersApi({
          status: historyStatus,
          orderType: orderType || undefined,
          search: search.trim() || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          page,
          pageSize: 20,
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
              : 'تعذّر تحميل سجل الطلبات التاريخي',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadHistory()
    return () => {
      cancelled = true
    }
  }, [historyStatus, orderType, search, fromDate, toDate, page])

  const pageTotalAmount = orders.reduce((acc, o) => acc + o.totalAmount, 0)

  return (
    <div className="workspace-container" dir="rtl">
      <OrdersSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{isCustomer ? 'سجل طلباتي السابقة' : 'سجل الطلبات والأرشيف'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isCustomer
                ? 'استعرض طلباتك المكتملة والملغاة وتفاصيلها السابقة.'
                : 'أرشيف الطلبات المكتملة والملغاة مع كامل التفاصيل وحركات المخزون.'}
            </p>
          </div>
        </div>

        <div className="op-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={historyStatus === 'completed'}
            className={`op-tab-btn ${historyStatus === 'completed' ? 'active' : ''}`}
            onClick={() => {
              setHistoryStatus('completed')
              setPage(1)
            }}
          >
            الطلبات المكتملة
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={historyStatus === 'cancelled'}
            className={`op-tab-btn ${historyStatus === 'cancelled' ? 'active' : ''}`}
            onClick={() => {
              setHistoryStatus('cancelled')
              setPage(1)
            }}
          >
            الطلبات الملغاة
          </button>
        </div>

        <div className="filter-toolbar">
          <input
            type="search"
            className="field-input"
            placeholder="بحث برقم الطلب أو الزبون أو الطاولة…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />

          <select
            className="field-select"
            value={orderType}
            onChange={(e) => {
              setOrderType(e.target.value as OrderType | '')
              setPage(1)
            }}
          >
            <option value="">جميع الأنواع</option>
            <option value="dine_in">{ORDER_TYPE_LABELS_AR.dine_in}</option>
            <option value="takeaway">{ORDER_TYPE_LABELS_AR.takeaway}</option>
          </select>

          <input
            type="date"
            className="field-input ltr-input"
            title="من تاريخ"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value)
              setPage(1)
            }}
          />

          <input
            type="date"
            className="field-input ltr-input"
            title="إلى تاريخ"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value)
              setPage(1)
            }}
          />
        </div>

        <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
          <div className="kpi-card">
            <span className="kpi-label">عدد الطلبات المطابقة</span>
            <span className="kpi-value">{formatNumber(total)}</span>
          </div>
          {!isKitchen && (
            <div className="kpi-card">
              <span className="kpi-label">إجمالي قيمة الصفحة الحالية</span>
              <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                {formatMoney(pageTotalAmount)}
              </span>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل السجل التاريخي للطلبات…</p>
        ) : orders.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد طلبات في الأرشيف ضمن الفلاتر الحالية</h3>
            <p>جرّب تعديل التواريخ أو التبديل بين المكتملة والملغاة.</p>
          </div>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>رقم الطلب</th>
                  <th>التاريخ</th>
                  <th>النوع / الطاولة</th>
                  {!isKitchen && !isCustomer && <th>الزبون</th>}
                  {!isKitchen && <th>الإجمالي</th>}
                  {!isCustomer && <th>حالة المخزون</th>}
                  <th>{isCustomer ? 'الحالة / الملاحظات' : 'زمن التحضير / سبب الإلغاء'}</th>
                  <th>التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="nowrap">
                      <strong>{formatRef(ord.orderNumber)}</strong>
                    </td>
                    <td className="nowrap">{formatDateTime(ord.placedAt)}</td>
                    <td>
                      {ord.orderTypeLabelAr}
                      {ord.tableLabel && (
                        <>
                          {' '}• <TableLabel label={ord.tableLabel} />
                        </>
                      )}
                    </td>
                    {!isKitchen && !isCustomer && (
                      <td>{ord.customerName ?? 'زبون مباشر'}</td>
                    )}
                    {!isKitchen && (
                      <td className="nowrap">
                        <strong>{formatMoney(ord.totalAmount)}</strong>
                      </td>
                    )}
                    {!isCustomer && (
                      <td>
                        <span className="field-hint">
                          {INVENTORY_COMMITMENT_LABELS_AR[ord.inventoryState]}
                        </span>
                      </td>
                    )}
                    <td>
                      {ord.orderStatus === 'cancelled'
                        ? ord.cancellationReason ?? 'ملغي'
                        : isCustomer
                          ? 'مكتمل'
                          : ord.actualPrepMinutes !== null
                            ? `${minutesLabel(ord.actualPrepMinutes)} فعلياً`
                            : minutesLabel(ord.elapsedMinutes)}
                    </td>
                    <td className="nowrap">
                      <AppLink
                        to={`/orders/${ord.id}`}
                        className="btn btn-sm btn-outline"
                      >
                        التفاصيل
                      </AppLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pagination-bar">
          <span>
            صفحة {formatFraction(page, totalPages)} (
            {arabicCount(total, {
              one: 'طلب',
              two: 'طلبان',
              few: 'طلبات',
              many: 'طلباً',
            })}
            )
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
