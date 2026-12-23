import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Clock, FileText, Plus, Wallet } from 'lucide-react'
import BillingSubnav from '../../components/BillingSubnav'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchBillingSummaryApi,
  fetchInvoicesApi,
} from '../../services/phase7Service'
import {
  DERIVED_PAYMENT_STATUS_LABELS_AR,
  formatCurrencyAmount,
  type BillingSummaryKpis,
  type DerivedInvoicePaymentStatus,
  type InvoiceSummary,
} from '../../types/phase7'
import {
  arabicCount,
  formatDateTime,
  formatFraction,
  formatNumber,
  formatRef,
} from '../../utils/format'

const PAYMENT_STATUS_FILTERS: DerivedInvoicePaymentStatus[] = [
  'unpaid',
  'partially_paid',
  'paid',
  'voided',
  'refunded',
]

export default function InvoicesListPage() {
  const { user } = useAuth()
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [kpis, setKpis] = useState<BillingSummaryKpis | null>(null)
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    DerivedInvoicePaymentStatus | ''
  >('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useDomainRealtime({
    channelName: isStaff
      ? 'frontdesk-billing-feed'
      : `customer-billing:${user?.id ?? 'anon'}`,
    enabled: Boolean(user),
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetchInvoicesApi({
        paymentStatus: paymentStatusFilter || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        search: search.trim() || undefined,
        page,
        pageSize: 15,
      }),
      isStaff ? fetchBillingSummaryApi() : Promise.resolve(null),
    ])
      .then(([invRes, sumRes]) => {
        if (!cancelled) {
          setInvoices(invRes.items)
          setTotal(invRes.total)
          setTotalPages(invRes.totalPages)
          if (sumRes) setKpis(sumRes)
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل سجل الفواتير',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [paymentStatusFilter, fromDate, toDate, search, page, isStaff, refreshTick])

  return (
    <div className="workspace-container" dir="rtl">
      <BillingSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{isStaff ? 'سجل الفواتير المالية' : 'فواتيري ومدفوعاتي'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isStaff
                ? 'إدارة الفواتير والمدفوعات وتصدير الإيصالات العربية بصيغة PDF.'
                : 'اعرض فواتير طلباتك وحالة الدفع وحمّل الإيصال بصيغة PDF.'}
            </p>
          </div>
          <div className="inline-actions">
            {isStaff && (
              <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
                <span className="kds-live-dot" />
                {realtime.connectionState === 'connected' ? 'بث مالي حي' : 'مزامنة تلقائية'}
              </span>
            )}
            {isStaff && (
              <AppLink to="/billing/new" className="btn btn-sm btn-primary">
                <Plus size={16} aria-hidden="true" />
                إصدار فاتورة من طلب
              </AppLink>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isStaff && kpis && (
          <div className="kpi-grid" style={{ marginBottom: '1.1rem' }}>
            <div className="kpi-card">
              <span className="kpi-icon">
                <FileText size={19} aria-hidden="true" />
              </span>
              <span className="kpi-label">إجمالي الفواتير</span>
              <span className="kpi-value">{formatNumber(kpis.totalInvoicesCount)}</span>
              <span className="kpi-sub">
                مدفوعة: {formatNumber(kpis.paidInvoicesCount)} • جزئية: {formatNumber(kpis.partiallyPaidInvoicesCount)} • غير مدفوعة: {formatNumber(kpis.unpaidInvoicesCount)}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-icon kpi-icon--gold">
                <Wallet size={19} aria-hidden="true" />
              </span>
              <span className="kpi-label">إجمالي قيمة الفواتير</span>
              <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                {formatCurrencyAmount(kpis.totalBilledAmount, kpis.currencyCode)}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-icon kpi-icon--success">
                <CheckCircle2 size={19} aria-hidden="true" />
              </span>
              <span className="kpi-label">صافي التحصيل الفعلي</span>
              <span
                className="kpi-value"
                style={{ fontSize: '1.3rem', color: 'var(--success)' }}
              >
                {formatCurrencyAmount(kpis.netCollectedAmount, kpis.currencyCode)}
              </span>
              {kpis.totalRefundedAmount > 0 && (
                <span className="kpi-sub">
                  مستردات: {formatCurrencyAmount(kpis.totalRefundedAmount, kpis.currencyCode)}
                </span>
              )}
            </div>
            <div className="kpi-card">
              <span className="kpi-icon kpi-icon--warning">
                <Clock size={19} aria-hidden="true" />
              </span>
              <span className="kpi-label">المبالغ المستحقة المتبقية</span>
              <span
                className="kpi-value"
                style={{ fontSize: '1.3rem', color: 'var(--warning)' }}
              >
                {formatCurrencyAmount(
                  kpis.totalOutstandingBalance,
                  kpis.currencyCode,
                )}
              </span>
            </div>
          </div>
        )}

        <div className="filter-toolbar">
          <input
            type="text"
            className="field-input"
            placeholder="بحث برقم الفاتورة أو رقم الطلب أو الزبون…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <select
            className="field-select"
            value={paymentStatusFilter}
            onChange={(e) => {
              setPaymentStatusFilter(
                e.target.value as DerivedInvoicePaymentStatus | '',
              )
              setPage(1)
            }}
          >
            <option value="">كل حالات السداد</option>
            {PAYMENT_STATUS_FILTERS.map((st) => (
              <option key={st} value={st}>
                {DERIVED_PAYMENT_STATUS_LABELS_AR[st]}
              </option>
            ))}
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
          <p className="muted-text">جارٍ تحميل الفواتير…</p>
        ) : invoices.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد فواتير مطابقة</h3>
            <p>يمكنك إصدار فاتورة جديدة من أي طلب مؤهل.</p>
          </div>
        ) : (
          <>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>رقم الفاتورة</th>
                    <th>الطلب</th>
                    {isStaff && <th>الزبون</th>}
                    <th>الإجمالي</th>
                    <th>المدفوع</th>
                    <th>المتبقي</th>
                    <th>حالة السداد</th>
                    <th>تاريخ الإصدار</th>
                    <th>إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="nowrap">
                        <strong>{formatRef(inv.invoiceNumber)}</strong>
                      </td>
                      <td className="nowrap">
                        <AppLink to={`/orders/${inv.orderId}`}>
                          <span>{formatRef(inv.orderNumber)}</span>
                        </AppLink>
                        {inv.tableLabel && (
                          <div className="field-hint">{inv.tableLabel}</div>
                        )}
                      </td>
                      {isStaff && <td>{inv.customerName}</td>}
                      <td className="nowrap">
                        <strong>
                          {formatCurrencyAmount(inv.totalAmount, inv.currencyCode)}
                        </strong>
                      </td>
                      <td className="nowrap" style={{ color: 'var(--success)', fontWeight: 600 }}>
                        {formatCurrencyAmount(inv.netPaidAmount, inv.currencyCode)}
                      </td>
                      <td
                        className="nowrap"
                        style={{
                          color: inv.remainingBalance > 0 ? 'var(--warning)' : 'var(--text-muted)',
                          fontWeight: 700,
                        }}
                      >
                        {formatCurrencyAmount(
                          inv.remainingBalance,
                          inv.currencyCode,
                        )}
                      </td>
                      <td>
                        <span className={`p7-pill p7-status-${inv.paymentStatus}`}>
                          {inv.paymentStatusLabelAr}
                        </span>
                      </td>
                      <td className="nowrap">{formatDateTime(inv.issuedAt)}</td>
                      <td className="nowrap">
                        <AppLink
                          to={`/billing/${inv.id}`}
                          className="btn btn-sm btn-primary"
                        >
                          {isStaff ? 'عرض / دفع / PDF' : 'عرض الفاتورة'}
                        </AppLink>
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
                    one: 'فاتورة',
                    two: 'فاتورتان',
                    few: 'فواتير',
                    many: 'فاتورة',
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
