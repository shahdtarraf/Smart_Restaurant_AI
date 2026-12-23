import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ClipboardList,
  FileBarChart,
  Receipt,
  RefreshCw,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import {
  ProgressGauge,
  ResponsiveAreaChart,
  ResponsiveBarChart,
} from '../../components/ui/Charts'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { aiAssistantApi, analyticsApi } from '../../services/phase8Service'
import { formatCurrencyAmount } from '../../types/phase7'
import type { AiAssistantStatus, AnalyticsOverview } from '../../types/phase8'
import {
  arabicCount,
  formatFraction,
  formatNumber,
  formatPercent,
  formatQty,
} from '../../utils/format'

type DatePreset = 'today' | '7d' | '30d' | 'custom'

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function OwnerDashboardPage() {
  const [preset, setPreset] = useState<DatePreset>('30d')
  const [startDate, setStartDate] = useState(() =>
    toIsoDate(new Date(Date.now() - 29 * 86_400_000)),
  )
  const [endDate, setEndDate] = useState(() => toIsoDate(new Date()))
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null)
  const [aiStatus, setAiStatus] = useState<AiAssistantStatus | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const applyPreset = (next: DatePreset) => {
    setPreset(next)
    setLoading(true)
    const now = new Date()
    const end = toIsoDate(now)
    if (next === 'today') {
      setStartDate(end)
      setEndDate(end)
    } else if (next === '7d') {
      setStartDate(toIsoDate(new Date(now.getTime() - 6 * 86_400_000)))
      setEndDate(end)
    } else if (next === '30d') {
      setStartDate(toIsoDate(new Date(now.getTime() - 29 * 86_400_000)))
      setEndDate(end)
    }
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      analyticsApi.getOverview({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        granularity: 'day',
      }),
      aiAssistantApi.getStatus().catch(() => null),
    ])
      .then(([ov, ai]) => {
        if (cancelled) return
        setOverview(ov)
        setAiStatus(ai)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل المؤشرات التنفيذية للمالك',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [startDate, endDate, refreshTick])

  const handleRefresh = () => {
    setLoading(true)
    setRefreshTick((t) => t + 1)
  }

  const cur = overview?.period.currencyCode ?? 'SYP'
  const salesDelta =
    overview?.sales.comparisonWithPreviousPeriod.grossOrderSales.percentChange ??
    null
  const criticalInvCount =
    (overview?.inventory.summary.criticalStockCount ?? 0) +
    (overview?.inventory.summary.outOfStockCount ?? 0)

  return (
    <div className="workspace-container" dir="rtl">
      <section className="page-hero">
        <div>
          <span className="hero-eyebrow">لوحة القيادة التنفيذية — المالك</span>
          <h1>الملخص الاستراتيجي والأداء المالي للمطعم</h1>
          <p>
            رؤية موحدة وفورية للإيرادات، ربحية القائمة، أوقات الذروة، رضا
            الزبائن، حالة المخزون الحرج، وتوصيات الذكاء الاصطناعي.
          </p>
        </div>
        <div className="inline-actions">
          <AppLink to="/ai-assistant" className="btn btn-gold">
            <Sparkles size={16} aria-hidden="true" />
            استشارة المساعد الذكي
          </AppLink>
          <AppLink
            to="/reports"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            <FileBarChart size={16} aria-hidden="true" />
            التقارير والتصدير
          </AppLink>
        </div>
      </section>

      <section className="surface-card">
        <div className="surface-header" style={{ marginBottom: 0 }}>
          <div className="inline-actions">
            {(
              [
                ['today', 'اليوم'],
                ['7d', 'آخر 7 أيام'],
                ['30d', 'آخر 30 يوماً'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`btn btn-sm ${
                  preset === key ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() => applyPreset(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-actions">
            <input
              type="date"
              aria-label="من تاريخ"
              value={startDate}
              style={{ width: 'auto' }}
              onChange={(e) => {
                setPreset('custom')
                setStartDate(e.target.value)
              }}
            />
            <span className="muted-text">إلى</span>
            <input
              type="date"
              aria-label="إلى تاريخ"
              value={endDate}
              style={{ width: 'auto' }}
              onChange={(e) => {
                setPreset('custom')
                setEndDate(e.target.value)
              }}
            />
            <button
              type="button"
              className={`btn btn-sm btn-primary ${loading ? 'is-loading' : ''}`}
              disabled={loading}
              onClick={handleRefresh}
            >
              <RefreshCw size={14} aria-hidden="true" />
              تحديث
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="alert-banner alert-error" role="alert">
          {error}
        </div>
      )}

      {loading && !overview ? (
        <section className="surface-card">
          <p className="muted-text" style={{ margin: 0 }}>
            جارٍ تجميع المؤشرات المالية والتشغيلية المباشرة…
          </p>
        </section>
      ) : (
        overview && (
          <>
            <div className="kpi-grid">
              <div className="kpi-card">
                <span className="kpi-icon kpi-icon--gold">
                  <Wallet size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">
                  إجمالي المبيعات (
                  {arabicCount(overview.period.daysCount, {
                    one: 'يوم',
                    two: 'يومان',
                    few: 'أيام',
                    many: 'يوماً',
                  })}
                  )
                </span>
                <span className="kpi-value">
                  {formatCurrencyAmount(overview.sales.totals.grossOrderSales, cur)}
                </span>
                {salesDelta !== null ? (
                  <span
                    className={`kpi-trend ${salesDelta >= 0 ? 'kpi-trend--up' : 'kpi-trend--down'}`}
                  >
                    {salesDelta >= 0 ? (
                      <TrendingUp size={13} aria-hidden="true" />
                    ) : (
                      <TrendingDown size={13} aria-hidden="true" />
                    )}
                    {salesDelta >= 0 ? '+' : ''}
                    {formatNumber(salesDelta, { maxFractionDigits: 1 })}%
                  </span>
                ) : (
                  <span className="kpi-sub">لا توجد بيانات فترة سابقة للمقارنة</span>
                )}
              </div>

              <div className="kpi-card">
                <span className="kpi-icon">
                  <ClipboardList size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">الطلبات الفعّالة</span>
                <span className="kpi-value">
                  {formatNumber(overview.sales.totals.nonCancelledOrdersCount)}
                </span>
                <span className="kpi-sub">
                  مكتملة: {formatNumber(overview.sales.totals.completedOrdersCount)} • ملغاة:{' '}
                  {formatNumber(overview.sales.totals.cancelledOrdersCount)}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-icon kpi-icon--info">
                  <TrendingUp size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">متوسط قيمة الطلب</span>
                <span className="kpi-value">
                  {formatCurrencyAmount(overview.sales.totals.averageOrderValue, cur)}
                </span>
                <span className="kpi-sub">
                  صافي التحصيل: {formatCurrencyAmount(overview.billing.summary.netCollectedCashflow, cur)}
                </span>
              </div>

              <div className="kpi-card">
                <span
                  className={`kpi-icon ${overview.billing.summary.outstandingBalance > 0 ? 'kpi-icon--warning' : 'kpi-icon--success'}`}
                >
                  <Receipt size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">الفواتير غير المسددة</span>
                <span className="kpi-value">
                  {formatCurrencyAmount(overview.billing.summary.outstandingBalance, cur)}
                </span>
                <span className="kpi-sub">
                  فواتير مفتوحة:{' '}
                  {formatFraction(
                    overview.billing.summary.issuedOrOpenCount,
                    overview.billing.summary.totalInvoicesCount,
                  )}
                </span>
              </div>

              <div className="kpi-card">
                <span
                  className={`kpi-icon ${criticalInvCount > 0 ? 'kpi-icon--danger' : 'kpi-icon--success'}`}
                >
                  <AlertTriangle size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">تنبيهات المخزون الحرج</span>
                <span className="kpi-value">{formatNumber(criticalInvCount)}</span>
                <span className="kpi-sub">
                  منخفض: {formatNumber(overview.inventory.summary.lowStockCount)} • نافد:{' '}
                  {formatNumber(overview.inventory.summary.outOfStockCount)}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-icon kpi-icon--gold">
                  <Star size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">رضا الزبائن والتقييم</span>
                <span className="kpi-value">
                  {overview.customerSatisfaction && overview.customerSatisfaction.totalReviews > 0
                    ? `${formatNumber(overview.customerSatisfaction.avgOverallRating, { minFractionDigits: 1, maxFractionDigits: 1 })} (${formatPercent(overview.customerSatisfaction.satisfactionPct, 0)})`
                    : 'لا توجد تقييمات'}
                </span>
                <span className="kpi-sub">
                  {overview.customerSatisfaction
                    ? `${arabicCount(overview.customerSatisfaction.totalReviews, { one: 'تقييم', two: 'تقييمان', few: 'تقييمات', many: 'تقييماً' })} • متابعة معلقة: ${formatNumber(overview.customerSatisfaction.pendingFollowupsCount)}`
                    : 'مربوط بتقييمات الطلبات المسلّمة'}
                </span>
              </div>
            </div>

            <div className="grid-2">
              <section className="surface-card">
                <div className="surface-header">
                  <div>
                    <h2 style={{ margin: 0 }}>اتجاه الإيرادات اليومية</h2>
                    <p className="muted-text" style={{ margin: 0, fontSize: '0.84rem' }}>
                      توزيع مبيعات الطلبات المعتمدة عبر الفترة المحددة
                    </p>
                  </div>
                  <AppLink to="/analytics" className="btn btn-sm btn-secondary">
                    تحليلات تفصيلية
                  </AppLink>
                </div>
                <ResponsiveAreaChart
                  data={overview.sales.trends.map((t) => ({
                    label: t.bucket,
                    value: t.grossOrderSales,
                    hint: `${t.ordersCount} طلب`,
                  }))}
                  valueSuffix={cur}
                  emptyText="لا توجد مبيعات مسجلة في هذه الفترة الزمنية."
                />
              </section>

              <section className="surface-card">
                <div className="surface-header">
                  <div>
                    <h2 style={{ margin: 0 }}>ساعات الذروة التشغيلية</h2>
                    <p className="muted-text" style={{ margin: 0, fontSize: '0.84rem' }}>
                      حجم الطلبات حسب ساعات اليوم لتوجيه الجدولة والمطبخ
                    </p>
                  </div>
                  <AppLink to="/staff" className="btn btn-sm btn-secondary">
                    الجدولة الذكية
                  </AppLink>
                </div>
                <ResponsiveBarChart
                  data={(overview.sales.peakHours ?? []).map((h) => ({
                    label: `${String(h.hour).padStart(2, '0')}:00`,
                    value: h.ordersCount,
                    hint: formatCurrencyAmount(h.grossSales, cur),
                  }))}
                  valueSuffix="طلب"
                  emptyText="ستظهر ساعات الذروة فور تسجيل طلبات خلال الفترة."
                />
              </section>
            </div>

            <div className="grid-2">
              <section className="surface-card">
                <div className="surface-header">
                  <div>
                    <h2 style={{ margin: 0 }}>الأكثر مبيعاً وربحية القائمة (BOM)</h2>
                    <p className="muted-text" style={{ margin: 0, fontSize: '0.84rem' }}>
                      هامش الربح الإجمالي المحسوب من تكاليف الوصفات الفعلية
                    </p>
                  </div>
                  <AppLink to="/menu/manage" className="btn btn-sm btn-secondary">
                    إدارة القائمة
                  </AppLink>
                </div>
                <div className="data-table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>الصنف</th>
                        <th>المباع</th>
                        <th>الإيراد</th>
                        <th>هامش الربح %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.menuPerformance.topSellingItems.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="muted-text">
                            لا توجد مبيعات أصناف مسجلة في هذه الفترة بعد.
                          </td>
                        </tr>
                      ) : (
                        overview.menuPerformance.topSellingItems
                          .slice(0, 6)
                          .map((item) => (
                            <tr key={item.menuItemId}>
                              <td>
                                <strong>{item.nameAr}</strong>
                                <div className="field-hint">{item.categoryNameAr}</div>
                              </td>
                              <td>{item.quantitySold}</td>
                              <td>{formatCurrencyAmount(item.grossSales, cur)}</td>
                              <td>
                                {item.grossMarginPct !== null ? (
                                  <span
                                    className={`badge ${
                                      item.grossMarginPct >= 50
                                        ? 'badge-success'
                                        : item.grossMarginPct >= 25
                                          ? 'badge-gold'
                                          : 'badge-danger'
                                    }`}
                                  >
                                    {item.grossMarginPct}%
                                  </span>
                                ) : (
                                  <span className="muted-text">بدون وصفة</span>
                                )}
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="surface-card stack-md">
                <div className="surface-header" style={{ marginBottom: 0 }}>
                  <div>
                    <h2 style={{ margin: 0 }}>المخزون الحرج وتوصيات الذكاء</h2>
                    <p className="muted-text" style={{ margin: 0, fontSize: '0.84rem' }}>
                      مراقبة المواد تحت حد الطلب وموجز مساعد القرارات
                    </p>
                  </div>
                  <AppLink to="/inventory/alerts" className="btn btn-sm btn-secondary">
                    تنبيهات المخزون
                  </AppLink>
                </div>

                {overview.inventory.lowStockWatchlist.length === 0 ? (
                  <div className="alert-banner alert-success" style={{ marginBottom: 0 }}>
                    جميع المكونات النشطة ضمن الحدود الآمنة حالياً.
                  </div>
                ) : (
                  <div className="stack-sm">
                    {overview.inventory.lowStockWatchlist.slice(0, 4).map((w) => (
                      <div key={w.ingredientId} className="inventory-alert-card severity-warning">
                        <div>
                          <strong>{w.nameAr}</strong>
                          <div className="field-hint">
                            المتاح: {formatQty(w.availableQty, w.unit)} • الحد الأدنى:{' '}
                            {formatQty(w.minThreshold, w.unit)}
                          </div>
                        </div>
                        <span className={`status-badge status-${w.stockStatus}`}>
                          {w.stockStatus === 'out_of_stock'
                            ? 'نافد'
                            : w.stockStatus === 'critical'
                              ? 'حرج'
                              : 'منخفض'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className="surface-card--tinted"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    padding: '1.1rem 1.25rem',
                  }}
                >
                  <div className="surface-header" style={{ marginBottom: '0.5rem' }}>
                    <h3 style={{ margin: 0 }}>مساعد قرارات المالك (AI)</h3>
                    <span className="badge badge-gold">
                      {aiStatus?.configured ? aiStatus.model : 'يتطلب مفتاح Gemini'}
                    </span>
                  </div>
                  <p className="muted-text" style={{ fontSize: '0.85rem', marginBottom: '0.75rem' }}>
                    {aiStatus?.configured
                      ? `متاح اليوم: ${aiStatus.remainingToday} من ${aiStatus.dailyLimit} استشارة ذكية مدعومة ببيانات المطعم الحية.`
                      : 'المساعد الذكي جاهز للربط المباشر بقاعدة البيانات فور تفعيل مفتاح GEMINI_API_KEY.'}
                  </p>
                  <AppLink to="/ai-assistant" className="btn btn-sm btn-gold">
                    فتح المساعد الذكي
                  </AppLink>
                </div>
              </section>
            </div>

            <div className="grid-2">
              <section className="surface-card stack-sm">
                <div className="surface-header" style={{ marginBottom: 0 }}>
                  <h2 style={{ margin: 0 }}>صحة المطبخ والالتزام بـ SLA</h2>
                  <AppLink to="/kds" className="btn btn-sm btn-secondary">
                    شاشة KDS
                  </AppLink>
                </div>
                {overview.kitchenWorkload ? (
                  <div className="stack-sm">
                    <ProgressGauge
                      label="نسبة الالتزام بوقت التحضير (SLA On-Time)"
                      percent={overview.kitchenWorkload.onTimeRatePct}
                      tone={overview.kitchenWorkload.onTimeRatePct >= 85 ? 'success' : 'warning'}
                    />
                    <ProgressGauge
                      label={`إشغال طاقة المطبخ (${formatFraction(overview.kitchenWorkload.activeOrdersCount, overview.kitchenWorkload.capacityLimit)})`}
                      percent={overview.kitchenWorkload.utilizationPct}
                      tone={overview.kitchenWorkload.utilizationPct >= 80 ? 'danger' : 'brand'}
                    />
                    <div className="inline-actions" style={{ justifyContent: 'space-between', fontSize: '0.86rem' }}>
                      <span>متوسط التحضير الفعلي: <strong>{overview.kitchenWorkload.avgActualPrepMinutes} د</strong></span>
                      <span>طلبات متأخرة حالياً: <strong>{overview.kitchenWorkload.delayedCount}</strong></span>
                    </div>
                  </div>
                ) : (
                  <p className="muted-text">لا توجد بيانات أحمال مطبخ متاحة.</p>
                )}
              </section>

              <section className="surface-card stack-sm">
                <div className="surface-header" style={{ marginBottom: 0 }}>
                  <h2 style={{ margin: 0 }}>سجل تنفيذ الأتمتة (Workflows)</h2>
                  <AppLink to="/automation" className="btn btn-sm btn-secondary">
                    مركز الأتمتة
                  </AppLink>
                </div>
                {overview.workflowSummary && overview.workflowSummary.recentLogs.length > 0 ? (
                  <div className="data-table-wrapper">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>التدفق</th>
                          <th>الحالة</th>
                          <th>الزمن</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.workflowSummary.recentLogs.slice(0, 5).map((wf) => (
                          <tr key={wf.id}>
                            <td><code>{wf.workflowName}</code></td>
                            <td>
                              <span className={`badge ${wf.succeeded ? 'badge-success' : 'badge-danger'}`}>
                                {wf.succeeded ? 'نجح' : 'فشل'}
                              </span>
                            </td>
                            <td>{wf.latencyMs ? `${wf.latencyMs}ms` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="muted-text" style={{ margin: 0 }}>
                    إجمالي التنفيذات المسجلة: {overview.workflowSummary?.totalExecutions ?? 0} • نسبة النجاح: {overview.workflowSummary?.successRatePct ?? 100}%
                  </p>
                )}
              </section>
            </div>

            <section className="surface-card">
              <h2 style={{ marginBottom: '0.85rem' }}>الانتقال السريع إلى إدارات المنظومة</h2>
              <div className="quick-nav-grid">
                <AppLink to="/workspace/management" className="quick-nav-card">
                  <h3>لوحة مدير التشغيل</h3>
                  <p>متابعة الطلبات الحية، تقييمات الزبائن، والحجوزات اليومية.</p>
                </AppLink>
                <AppLink to="/admin/users" className="quick-nav-card">
                  <h3>إدارة المستخدمين والأدوار</h3>
                  <p>تعيين الأدوار الستة وحوكمة الحسابات والملفات الوظيفية.</p>
                </AppLink>
                <AppLink to="/billing" className="quick-nav-card">
                  <h3>الفواتير والتدفق النقدي</h3>
                  <p>مراجعة الفواتير المفتوحة والمدفوعات والاسترجاعات المالية.</p>
                </AppLink>
                <AppLink to="/analytics" className="quick-nav-card">
                  <h3>التنبؤ الإحصائي بالطلب</h3>
                  <p>توقعات المبيعات واحتياجات شراء المكونات للأيام القادمة.</p>
                </AppLink>
              </div>
            </section>
          </>
        )
      )}
    </div>
  )
}
