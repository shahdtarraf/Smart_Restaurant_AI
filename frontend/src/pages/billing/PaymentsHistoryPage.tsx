import { useEffect, useState } from 'react'
import BillingSubnav from '../../components/BillingSubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchPaymentsApi } from '../../services/phase7Service'
import {
  formatCurrencyAmount,
  PAYMENT_METHOD_LABELS_AR,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentTxStatus,
} from '../../types/phase7'
import {
  arabicCount,
  formatDateTime,
  formatFraction,
  formatRef,
} from '../../utils/format'

export default function PaymentsHistoryPage() {
  const { user } = useAuth()
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const [items, setItems] = useState<PaymentRecord[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [methodFilter, setMethodFilter] = useState<PaymentMethod | ''>('')
  const [statusFilter, setStatusFilter] = useState<PaymentTxStatus | ''>('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchPaymentsApi({
      paymentMethod: methodFilter || undefined,
      status: statusFilter || undefined,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      search: search.trim() || undefined,
      page,
      pageSize: 20,
    })
      .then((res) => {
        if (!cancelled) {
          setItems(res.items)
          setTotal(res.total)
          setTotalPages(res.totalPages)
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل سجل المدفوعات',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [methodFilter, statusFilter, fromDate, toDate, search, page])

  return (
    <div className="workspace-container" dir="rtl">
      <BillingSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{isStaff ? 'سجل المدفوعات والاسترجاعات المالية' : 'سجل مدفوعاتي'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isStaff
                ? 'دفتر حركات دفع واسترجاع مرتب من الأحدث إلى الأقدم ومرتبط بالفواتير والطلبات.'
                : 'جميع المدفوعات المسجلة على فواتيرك مرتبة من الأحدث إلى الأقدم.'}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="filter-toolbar">
          <input
            type="text"
            className="field-input"
            placeholder="بحث برقم الفاتورة أو الطلب أو المرجع…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <select
            className="field-select"
            value={methodFilter}
            onChange={(e) => {
              setMethodFilter(e.target.value as PaymentMethod | '')
              setPage(1)
            }}
          >
            <option value="">كل طرق الدفع</option>
            {(Object.keys(PAYMENT_METHOD_LABELS_AR) as PaymentMethod[]).map(
              (m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS_AR[m]}
                </option>
              ),
            )}
          </select>
          <select
            className="field-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as PaymentTxStatus | '')
              setPage(1)
            }}
          >
            <option value="">كل الحالات</option>
            <option value="succeeded">ناجحة</option>
            <option value="refunded">استرجاع مالي</option>
            <option value="failed">فاشلة</option>
            <option value="pending">قيد المعالجة</option>
          </select>
          <input
            type="date"
            className="field-input ltr-input"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value)
              setPage(1)
            }}
          />
          <input
            type="date"
            className="field-input ltr-input"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value)
              setPage(1)
            }}
          />
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل السجل المالي…</p>
        ) : items.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد حركات دفع مطابقة</h3>
          </div>
        ) : (
          <>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الفاتورة</th>
                    <th>الطلب</th>
                    <th>المبلغ</th>
                    <th>طريقة الدفع</th>
                    <th>الحالة</th>
                    <th>المرجع</th>
                    {isStaff && <th>المستلم</th>}
                    <th>التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id}>
                      <td className="nowrap">
                        <AppLink to={`/billing/${p.invoiceId}`}>
                          <strong>{formatRef(p.invoiceNumber)}</strong>
                        </AppLink>
                      </td>
                      <td className="nowrap">
                        <AppLink to={`/orders/${p.orderId}`}>
                          <span>{formatRef(p.orderNumber)}</span>
                        </AppLink>
                      </td>
                      <td
                        className="nowrap"
                        style={{
                          fontWeight: 700,
                          color: p.isRefund ? 'var(--danger)' : 'var(--success)',
                        }}
                      >
                        {p.isRefund ? '−' : ''}
                        {formatCurrencyAmount(p.amount)}
                      </td>
                      <td>{p.paymentMethodLabelAr}</td>
                      <td>
                        <span className={`p7-pill p7-status-${p.status}`}>
                          {p.statusLabelAr}
                        </span>
                      </td>
                      <td className="nowrap">
                        {p.reference && p.reference.trim() !== ''
                          ? formatRef(p.reference)
                          : '—'}
                      </td>
                      {isStaff && <td>{p.processedByName ?? '—'}</td>}
                      <td className="nowrap">
                        {formatDateTime(p.paidAt ?? p.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span>
                <strong>
                  {arabicCount(total, {
                    one: 'حركة',
                    two: 'حركتان',
                    few: 'حركات',
                    many: 'حركة',
                  })}
                </strong>{' '}
                — صفحة {formatFraction(page, totalPages)}
              </span>
              <div className="inline-controls">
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
          </>
        )}
      </section>
    </div>
  )
}
