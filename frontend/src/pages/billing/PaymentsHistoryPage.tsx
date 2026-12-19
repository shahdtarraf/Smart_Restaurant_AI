import { useEffect, useState } from 'react'
import BillingSubnav from '../../components/BillingSubnav'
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

export default function PaymentsHistoryPage() {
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
            <h1>سجل المدفوعات والاسترجاعات المالية</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              دفتر حركات دفع واسترجاع غير قابل للحذف الصامت ومرتبط مباشرة بالفواتير والطلبات.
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
                    <th>المستلم</th>
                    <th>التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <AppLink to={`/billing/${p.invoiceId}`}>
                          <strong className="ltr-input">{p.invoiceNumber}</strong>
                        </AppLink>
                      </td>
                      <td>
                        <AppLink to={`/orders/${p.orderId}`}>
                          <span className="ltr-input">{p.orderNumber}</span>
                        </AppLink>
                      </td>
                      <td
                        style={{
                          fontWeight: 700,
                          color: p.isRefund ? '#dc2626' : '#166534',
                        }}
                      >
                        {p.isRefund ? '-' : ''}
                        {formatCurrencyAmount(p.amount)}
                      </td>
                      <td>{p.paymentMethodLabelAr}</td>
                      <td>
                        <span className={`p7-pill p7-status-${p.status}`}>
                          {p.statusLabelAr}
                        </span>
                      </td>
                      <td className="ltr-input">{p.reference ?? `#${p.attemptNumber}`}</td>
                      <td>{p.processedByName ?? '—'}</td>
                      <td>
                        {new Date(p.paidAt ?? p.createdAt).toLocaleString(
                          'ar-SY',
                          { dateStyle: 'short', timeStyle: 'short' },
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span>
                إجمالي الحركات: <strong>{total}</strong> — صفحة {page} من {totalPages}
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
