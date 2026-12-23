import { useEffect, useState } from 'react'
import { CalendarDays, Clock, FileText, Hourglass, RefreshCw, Wallet } from 'lucide-react'
import BillingSubnav from '../../components/BillingSubnav'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchOperationsFinancialReportApi } from '../../services/phase7Service'
import {
  formatCurrencyAmount,
  type OperationsFinancialReport,
} from '../../types/phase7'
import {
  arabicCount,
  formatFraction,
  formatNumber,
  formatPercent,
} from '../../utils/format'

export default function OperationsFinancialReportsPage() {
  const [report, setReport] = useState<OperationsFinancialReport | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const loadReport = async () => {
    setIsLoading(true)
    try {
      const data = await fetchOperationsFinancialReportApi()
      setReport(data)
      setErrorMsg(null)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل التقارير المالية والتشغيلية',
      )
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void fetchOperationsFinancialReportApi()
      .then((data) => {
        if (!cancelled) {
          setReport(data)
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل التقارير المالية والتشغيلية',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const maxMethodTotal =
    report?.billing.paymentMethodBreakdown.reduce(
      (m, x) => Math.max(m, x.totalAmount),
      1,
    ) ?? 1

  return (
    <div className="workspace-container" dir="rtl">
      <BillingSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>التقارير المالية والتشغيلية الحية</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              مؤشرات حقيقية محسوبة مباشرة من PostgreSQL للحجوزات وقائمة الانتظار والفواتير والمدفوعات.
            </p>
          </div>
          <button
            type="button"
            className={`btn btn-sm btn-outline ${isLoading ? 'is-loading' : ''}`}
            disabled={isLoading}
            onClick={() => void loadReport()}
          >
            <RefreshCw size={15} aria-hidden="true" />
            تحديث المؤشرات
          </button>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading && !report ? (
          <p className="muted-text">جارٍ تجميع المؤشرات من قاعدة البيانات…</p>
        ) : (
          report && (
            <>
              <h2>مؤشرات الحجوزات وقائمة الانتظار ({report.reservations.restaurantDate})</h2>
              <div className="kpi-grid" style={{ marginBottom: '1.35rem' }}>
                <div className="kpi-card">
                  <span className="kpi-icon">
                    <CalendarDays size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">عدد الحجوزات اليوم</span>
                  <span className="kpi-value">{formatNumber(report.reservations.todayTotal)}</span>
                  <span className="kpi-sub">
                    إجمالي الضيوف اليوم: {formatNumber(report.reservations.totalGuestsToday)}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-icon kpi-icon--success">
                    <Clock size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">الحجوزات القادمة</span>
                  <span className="kpi-value" style={{ color: 'var(--forest-700)' }}>
                    {formatNumber(report.reservations.upcomingCount)}
                  </span>
                  <span className="kpi-sub">
                    مؤكدة: {formatNumber(report.reservations.confirmedCount)} • جالسون: {formatNumber(report.reservations.seatedCount)}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-icon kpi-icon--danger">
                    <CalendarDays size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">الملغاة / عدم الحضور</span>
                  <span className="kpi-value" style={{ color: 'var(--danger)' }}>
                    {formatFraction(
                      report.reservations.cancelledCount,
                      report.reservations.noShowCount,
                    )}
                  </span>
                  <span className="kpi-sub">
                    نسبة عدم الحضور: {formatPercent(report.reservations.noShowRatePct)}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-icon kpi-icon--warning">
                    <Hourglass size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">قائمة الانتظار النشطة</span>
                  <span className="kpi-value" style={{ color: 'var(--warning)' }}>
                    {formatNumber(report.waitlist.totalActiveCount)}
                  </span>
                  <span className="kpi-sub">
                    متوسط الانتظار: ~{formatNumber(report.waitlist.averageEstimatedWaitMinutes)} د • أُجلس اليوم: {formatNumber(report.waitlist.seatedTodayCount)}
                  </span>
                </div>
              </div>

              <h2>المؤشرات المالية (الفواتير والمدفوعات)</h2>
              <div className="kpi-grid" style={{ marginBottom: '1.35rem' }}>
                <div className="kpi-card">
                  <span className="kpi-icon">
                    <FileText size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">إجمالي الفواتير الصادرة</span>
                  <span className="kpi-value">
                    {formatNumber(report.billing.totalInvoicesCount)}
                  </span>
                  <span className="kpi-sub">
                    مدفوعة: {formatNumber(report.billing.paidInvoicesCount)} • جزئية: {formatNumber(report.billing.partiallyPaidInvoicesCount)} • غير مدفوعة: {formatNumber(report.billing.unpaidInvoicesCount)}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-icon kpi-icon--gold">
                    <Wallet size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">إجمالي قيمة الفواتير</span>
                  <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                    {formatCurrencyAmount(
                      report.billing.totalBilledAmount,
                      report.billing.currencyCode,
                    )}
                  </span>
                  <span className="kpi-sub">
                    ملغاة: {formatNumber(report.billing.voidedInvoicesCount)} • مستردة: {formatNumber(report.billing.refundedInvoicesCount)}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-icon kpi-icon--success">
                    <Wallet size={19} aria-hidden="true" />
                  </span>
                  <span className="kpi-label">صافي المدفوعات المحصلة</span>
                  <span
                    className="kpi-value"
                    style={{ fontSize: '1.3rem', color: 'var(--success)' }}
                  >
                    {formatCurrencyAmount(
                      report.billing.netCollectedAmount,
                      report.billing.currencyCode,
                    )}
                  </span>
                  <span className="kpi-sub">
                    إجمالي التحصيل: {formatCurrencyAmount(report.billing.totalGrossCollectedAmount, report.billing.currencyCode)} • مستردات: {formatCurrencyAmount(report.billing.totalRefundedAmount, report.billing.currencyCode)}
                  </span>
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
                      report.billing.totalOutstandingBalance,
                      report.billing.currencyCode,
                    )}
                  </span>
                </div>
              </div>

              <h2>توزيع التحصيل حسب طريقة الدفع</h2>
              {report.billing.paymentMethodBreakdown.length === 0 ? (
                <p className="muted-text">لا توجد مدفوعات ناجحة مسجلة بعد.</p>
              ) : (
                <div className="alert-list-stack">
                  {report.billing.paymentMethodBreakdown.map((item) => (
                    <div key={item.method} className="report-bar-row">
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.92rem' }}>
                        <strong>
                          {item.labelAr} (
                          {arabicCount(item.paymentsCount, {
                            one: 'عملية',
                            two: 'عمليتان',
                            few: 'عمليات',
                            many: 'عملية',
                          })}
                          )
                        </strong>
                        <strong>
                          {formatCurrencyAmount(
                            item.totalAmount,
                            report.billing.currencyCode,
                          )}
                        </strong>
                      </div>
                      <div className="report-bar-track">
                        <div
                          className="report-bar-fill"
                          style={{
                            width: `${Math.max(4, Math.round((item.totalAmount / maxMethodTotal) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="form-actions" style={{ marginTop: '1.25rem' }}>
                <AppLink to="/tables" className="btn btn-sm btn-outline">
                  خريطة الطاولات
                </AppLink>
                <AppLink to="/reservations" className="btn btn-sm btn-outline">
                  لوحة الحجوزات
                </AppLink>
                <AppLink to="/waitlist" className="btn btn-sm btn-outline">
                  قائمة الانتظار
                </AppLink>
                <AppLink to="/billing" className="btn btn-sm btn-primary">
                  سجل الفواتير
                </AppLink>
              </div>
            </>
          )
        )}
      </section>
    </div>
  )
}
