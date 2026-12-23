import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  ClipboardList,
  Hourglass,
  LayoutGrid,
  Plus,
  Receipt,
  Wallet,
} from 'lucide-react'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchCustomersApi } from '../../services/authService'
import { fetchOrdersApi } from '../../services/ordersService'
import {
  fetchBillingSummaryApi,
  fetchReservationSummaryKpisApi,
  fetchTablesApi,
  fetchWaitlistSummaryApi,
} from '../../services/phase7Service'
import { ACCOUNT_STATUS_LABELS_AR, type UserDetail } from '../../types/auth'
import {
  formatCurrencyAmount,
  type BillingSummaryKpis,
  type ReservationSummaryKpis,
  type TableSummary,
  type WaitlistSummary,
} from '../../types/phase7'
import { formatFraction, formatNumber } from '../../utils/format'

export default function ReceptionDashboardPage() {
  const [customers, setCustomers] = useState<UserDetail[]>([])
  const [search, setSearch] = useState('')
  const [activeOrdersCount, setActiveOrdersCount] = useState(0)
  const [tables, setTables] = useState<TableSummary[]>([])
  const [resSummary, setResSummary] = useState<ReservationSummaryKpis | null>(null)
  const [waitSummary, setWaitSummary] = useState<WaitlistSummary | null>(null)
  const [billSummary, setBillSummary] = useState<BillingSummaryKpis | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetchCustomersApi().catch(() => []),
      fetchOrdersApi({ page: 1, pageSize: 1, activeOnly: true }).catch(() => null),
      fetchTablesApi().catch(() => []),
      fetchReservationSummaryKpisApi().catch(() => null),
      fetchWaitlistSummaryApi().catch(() => null),
      fetchBillingSummaryApi().catch(() => null),
    ])
      .then(([cust, ord, tbl, resv, wait, bill]) => {
        if (cancelled) return
        setCustomers(cust)
        setActiveOrdersCount(ord?.total ?? 0)
        setTables(tbl)
        setResSummary(resv)
        setWaitSummary(wait)
        setBillSummary(bill)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بيانات الاستقبال والصالة',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return customers
    return customers.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q),
    )
  }, [customers, search])

  const availableTablesCount = tables.filter((t) => t.status === 'available').length

  return (
    <div className="workspace-container" dir="rtl">
      <section className="page-hero">
        <div>
          <span className="hero-eyebrow">عمليات الاستقبال والصالة</span>
          <h1>لوحة موظف الاستقبال ونقطة الخدمة</h1>
          <p>
            إدارة مباشرة لطلبات الصالة (POS)، استقبال حجوزات الطاولات، تنظيم
            قائمة الانتظار، وإصدار الفواتير وتحصيل المدفوعات.
          </p>
        </div>
        <div className="inline-actions">
          <AppLink to="/orders/new" className="btn btn-gold">
            <Plus size={16} aria-hidden="true" />
            طلب جديد
          </AppLink>
          <AppLink
            to="/reservations/new"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            <CalendarDays size={16} aria-hidden="true" />
            حجز طاولة
          </AppLink>
          <AppLink
            to="/billing/new"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            <Receipt size={16} aria-hidden="true" />
            إصدار فاتورة
          </AppLink>
        </div>
      </section>

      {error && (
        <div className="alert-banner alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-icon">
            <ClipboardList size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">الطلبات النشطة الآن</span>
          <span className="kpi-value">{formatNumber(activeOrdersCount)}</span>
          <span className="kpi-sub">متابعة التحضير والتقديم</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-icon kpi-icon--success">
            <LayoutGrid size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">الطاولات المتاحة</span>
          <span className="kpi-value">
            {formatFraction(availableTablesCount, tables.length)}
          </span>
          <span className="kpi-sub">صالة داخلية وتراس خارجي</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-icon kpi-icon--gold">
            <CalendarDays size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">حجوزات اليوم</span>
          <span className="kpi-value">{formatNumber(resSummary?.todayTotal ?? 0)}</span>
          <span className="kpi-sub">
            مؤكدة: {formatNumber(resSummary?.confirmedCount ?? 0)} • جالسون:{' '}
            {formatNumber(resSummary?.seatedCount ?? 0)}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-icon kpi-icon--warning">
            <Hourglass size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">قائمة الانتظار النشطة</span>
          <span className="kpi-value">{formatNumber(waitSummary?.totalActiveCount ?? 0)}</span>
          <span className="kpi-sub">
            بانتظار النداء: {formatNumber(waitSummary?.waitingCount ?? 0)} • تم الاستدعاء:{' '}
            {formatNumber(waitSummary?.notifiedCount ?? 0)}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-icon kpi-icon--info">
            <Wallet size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">فواتير مستحقة التحصيل</span>
          <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
            {billSummary
              ? formatCurrencyAmount(
                  billSummary.totalOutstandingBalance,
                  billSummary.currencyCode,
                )
              : '—'}
          </span>
          <span className="kpi-sub">
            فواتير غير مسددة:{' '}
            {formatNumber(
              (billSummary?.unpaidInvoicesCount ?? 0) +
                (billSummary?.partiallyPaidInvoicesCount ?? 0),
            )}
          </span>
        </div>
      </div>

      <div className="quick-nav-grid">
        <AppLink to="/tables" className="quick-nav-card">
          <h3>خريطة الطاولات التفاعلية</h3>
          <p>تحديث حالات الإشغال والتنظيف وتخصيص الطاولات للضيوف.</p>
        </AppLink>
        <AppLink to="/reservations/calendar" className="quick-nav-card">
          <h3>تقويم الحجوزات اليومي</h3>
          <p>تأكيد الحجوزات الهاتفية والمجدولة وتسجيل وصول الضيوف.</p>
        </AppLink>
        <AppLink to="/waitlist" className="quick-nav-card">
          <h3>قائمة الانتظار الذكية</h3>
          <p>استدعاء الضيوف بالترتيب وترقية الطاولات المحررة تلقائياً.</p>
        </AppLink>
        <AppLink to="/billing" className="quick-nav-card">
          <h3>الفواتير ونقطة التحصيل</h3>
          <p>تسجيل المدفوعات النقدية والبطاقة وطباعة فواتير PDF.</p>
        </AppLink>
      </div>

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h2 style={{ margin: 0 }}>
              دليل الزبائن المسجلين ({filteredCustomers.length})
            </h2>
            <p className="muted-text" style={{ margin: 0, fontSize: '0.84rem' }}>
              بحث سريع لربط الطلبات والحجوزات بحسابات الزبائن المسجلين
            </p>
          </div>
          <input
            type="search"
            className="field-input"
            style={{ maxWidth: '280px' }}
            placeholder="بحث بالاسم أو البريد أو الجوال…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <p className="muted-text">جارٍ تحميل دليل الزبائن…</p>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>البريد الإلكتروني</th>
                  <th>الهاتف</th>
                  <th>المنطقة المفضلة</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted-text">
                      لا يوجد زبائن مطابقون لمعايير البحث.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.fullName}</strong></td>
                      <td className="ltr-input">{c.email}</td>
                      <td className="ltr-input">{c.phone ?? '—'}</td>
                      <td>
                        {c.customerProfile?.defaultSeatingZone === 'outdoor'
                          ? 'خارجية / تراس'
                          : 'داخلية'}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            c.accountStatus === 'active'
                              ? 'badge-success'
                              : 'badge-danger'
                          }`}
                        >
                          {ACCOUNT_STATUS_LABELS_AR[c.accountStatus]}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
