import { useEffect, useState } from 'react'
import BillingSubnav from '../../components/BillingSubnav'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchOperationsFinancialReportApi } from '../../services/phase7Service'
import {
  formatCurrencyAmount,
  type OperationsFinancialReport,
} from '../../types/phase7'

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
            <h1>التقارير المالية والتشغيلية الحية (Phase 7)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              مؤشرات حقيقية محسوبة مباشرة من PostgreSQL للحجوزات وقائمة الانتظار والفواتير والمدفوعات.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            disabled={isLoading}
            onClick={() => void loadReport()}
          >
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
                  <span className="kpi-label">عدد الحجوزات اليوم</span>
                  <span className="kpi-value">{report.reservations.todayTotal}</span>
                  <span className="kpi-sub">
                    إجمالي الضيوف اليوم: {report.reservations.totalGuestsToday}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">الحجوزات القادمة</span>
                  <span className="kpi-value" style={{ color: '#0f766e' }}>
                    {report.reservations.upcomingCount}
                  </span>
                  <span className="kpi-sub">
                    مؤكدة: {report.reservations.confirmedCount} • جالسون: {report.reservations.seatedCount}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">الحجوزات الملغاة / عدم الحضور</span>
                  <span className="kpi-value" style={{ color: '#dc2626' }}>
                    {report.reservations.cancelledCount} / {report.reservations.noShowCount}
                  </span>
                  <span className="kpi-sub">
                    نسبة عدم الحضور: {report.reservations.noShowRatePct}%
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">قائمة الانتظار النشطة</span>
                  <span className="kpi-value" style={{ color: '#b45309' }}>
                    {report.waitlist.totalActiveCount}
                  </span>
                  <span className="kpi-sub">
                    متوسط الانتظار التقديري: ~{report.waitlist.averageEstimatedWaitMinutes} د • أُجلس اليوم: {report.waitlist.seatedTodayCount}
                  </span>
                </div>
              </div>

              <h2>المؤشرات المالية (الفواتير والمدفوعات)</h2>
              <div className="kpi-grid" style={{ marginBottom: '1.35rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">إجمالي الفواتير الصادرة</span>
                  <span className="kpi-value">
                    {report.billing.totalInvoicesCount}
                  </span>
                  <span className="kpi-sub">
                    مدفوعة: {report.billing.paidInvoicesCount} • جزئية: {report.billing.partiallyPaidInvoicesCount} • غير مدفوعة: {report.billing.unpaidInvoicesCount}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">إجمالي قيمة الفواتير</span>
                  <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                    {formatCurrencyAmount(
                      report.billing.totalBilledAmount,
                      report.billing.currencyCode,
                    )}
                  </span>
                  <span className="kpi-sub">
                    ملغاة (Void): {report.billing.voidedInvoicesCount} • مستردة: {report.billing.refundedInvoicesCount}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">صافي المدفوعات المحصلة</span>
                  <span
                    className="kpi-value"
                    style={{ fontSize: '1.3rem', color: '#166534' }}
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
                  <span className="kpi-label">المبالغ المستحقة المتبقية</span>
                  <span
                    className="kpi-value"
                    style={{ fontSize: '1.3rem', color: '#b45309' }}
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
                          {item.labelAr} ({item.paymentsCount} عملية)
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
