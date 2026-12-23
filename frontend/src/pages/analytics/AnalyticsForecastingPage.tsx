import { formatFraction, formatMoney as formatMoneyBase, formatNumber } from '../../utils/format'
import { useCallback, useEffect, useState } from 'react'
import {
  ProgressGauge,
  ResponsiveAreaChart,
  ResponsiveBarChart,
} from '../../components/ui/Charts'
import { ApiError } from '../../services/api'
import { analyticsApi } from '../../services/phase8Service'
import type {
  AnalyticsGranularity,
  AnalyticsOverview,
  DemandForecast,
  IngredientDemandForecast,
} from '../../types/phase8'

function formatMoney(n: number | null | undefined, cur: string): string {
  if (n === null || n === undefined) return 'غير متاح'
  return formatMoneyBase(n, cur)
}

export default function AnalyticsForecastingPage() {
  const [tab, setTab] = useState<
    'sales' | 'menu' | 'inventory' | 'operations' | 'forecast'
  >('sales')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('day')
  const [horizonDays, setHorizonDays] = useState(7)

  const [overview, setOverview] = useState<AnalyticsOverview | null>(null)
  const [demandForecast, setDemandForecast] = useState<DemandForecast | null>(
    null,
  )
  const [ingredientForecast, setIngredientForecast] =
    useState<IngredientDemandForecast | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadAnalytics = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const ov = await analyticsApi.getOverview({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        granularity,
      })
      setOverview(ov)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل لوحة التحليلات الفعلية',
      )
    } finally {
      setLoading(false)
    }
  }, [startDate, endDate, granularity])

  const loadForecasts = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [df, ingf] = await Promise.all([
        analyticsApi.getDemandForecast({ horizonDays, lookbackDays: 60 }),
        analyticsApi.getIngredientForecast({ horizonDays, lookbackDays: 60 }),
      ])
      setDemandForecast(df)
      setIngredientForecast(ingf)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل التوقعات الإحصائية',
      )
    } finally {
      setLoading(false)
    }
  }, [horizonDays])

  useEffect(() => {
    let cancelled = false
    if (tab === 'forecast') {
      void Promise.all([
        analyticsApi.getDemandForecast({ horizonDays, lookbackDays: 60 }),
        analyticsApi.getIngredientForecast({ horizonDays, lookbackDays: 60 }),
      ])
        .then(([df, ingf]) => {
          if (cancelled) return
          setDemandForecast(df)
          setIngredientForecast(ingf)
          setError(null)
        })
        .catch((err) => {
          if (!cancelled) {
            setError(
              err instanceof ApiError
                ? err.message
                : 'تعذّر تحميل التوقعات الإحصائية',
            )
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    } else {
      void analyticsApi
        .getOverview({
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          granularity,
        })
        .then((ov) => {
          if (cancelled) return
          setOverview(ov)
          setError(null)
        })
        .catch((err) => {
          if (!cancelled) {
            setError(
              err instanceof ApiError
                ? err.message
                : 'تعذّر تحميل لوحة التحليلات الفعلية',
            )
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }
    return () => {
      cancelled = true
    }
  }, [tab, startDate, endDate, granularity, horizonDays])

  const cur = overview?.period.currencyCode ?? demandForecast?.currencyCode ?? 'SYP'

  const applyPreset = (days: number) => {
    const today = new Date()
    const end = today.toISOString().slice(0, 10)
    const start = new Date(today.getTime() - (days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10)
    setStartDate(start)
    setEndDate(end)
  }

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>لوحة التحليلات المتقدمة والتنبؤ الإحصائي</h1>
          <p className="muted-text">
            مؤشرات مالية وتشغيلية حقيقية مستخرجة مباشرة من قاعدة البيانات مع فصل
            محاسبي دقيق ونماذج تنبؤ شفافة بدون أرقام مختلقة.
          </p>
        </div>
        <div className="inline-actions">
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => applyPreset(1)}
          >
            اليوم
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => applyPreset(7)}
          >
            آخر 7 أيام
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => applyPreset(30)}
          >
            آخر 30 يوماً
          </button>
        </div>
      </div>

      <div className="phase8-tabs">
        {(
          [
            ['sales', 'المبيعات والاتجاهات'],
            ['menu', 'أداء القائمة والهوامش (BOM)'],
            ['inventory', 'المخزون والاستهلاك والهدر'],
            ['operations', 'الحجوزات والفوترة والتدفق النقدي'],
            ['forecast', 'التنبؤ الإحصائي بالطلب والمكونات'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`phase8-tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab !== 'forecast' ? (
        <div className="card">
          <div className="filters-row">
            <label>
              من تاريخ
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label>
              إلى تاريخ
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
            <label>
              التجميع الزمني
              <select
                value={granularity}
                onChange={(e) =>
                  setGranularity(e.target.value as AnalyticsGranularity)
                }
              >
                <option value="day">يومي</option>
                <option value="week">أسبوعي</option>
                <option value="month">شهري</option>
              </select>
            </label>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void loadAnalytics()}
            >
              تحديث التحليلات
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="filters-row">
            <label>
              أفق التنبؤ (أيام قادمة)
              <select
                value={horizonDays}
                onChange={(e) => setHorizonDays(Number(e.target.value))}
              >
                <option value={7}>7 أيام قادمة</option>
                <option value={14}>14 يوماً قادماً</option>
                <option value={30}>30 يوماً قادماً</option>
              </select>
            </label>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void loadForecasts()}
            >
              تحديث التوقعات
            </button>
          </div>
        </div>
      )}

      {error && <div className="alert-error">{error}</div>}
      {overview && tab !== 'forecast' && (
        <div className="accounting-banner">{overview.accountingDisclaimerAr}</div>
      )}

      {loading ? (
        <div className="card">
          <p className="muted-text">جارٍ احتساب التحليلات من قاعدة البيانات…</p>
        </div>
      ) : null}

      {!loading && overview && tab === 'sales' && (
        <div className="stack-md">
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">إجمالي مبيعات الطلبات</span>
              <strong className="kpi-value">
                {formatMoney(overview.sales.totals.grossOrderSales, cur)}
              </strong>
              <small className="muted-text">
                التغير عن الفترة السابقة:{' '}
                {overview.sales.comparisonWithPreviousPeriod.grossOrderSales
                  .percentChange !== null
                  ? `${overview.sales.comparisonWithPreviousPeriod.grossOrderSales.percentChange}%`
                  : 'لا توجد بيانات سابقة للمقارنة'}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">عدد الطلبات غير الملغاة</span>
              <strong className="kpi-value">
                {overview.sales.totals.nonCancelledOrdersCount}
              </strong>
              <small className="muted-text">
                مكتمل: {overview.sales.totals.completedOrdersCount} | ملغى:{' '}
                {overview.sales.totals.cancelledOrdersCount}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">متوسط قيمة الطلب (AOV)</span>
              <strong className="kpi-value">
                {formatMoney(overview.sales.totals.averageOrderValue, cur)}
              </strong>
              <small className="muted-text">
                الفترة: {overview.period.startDate} → {overview.period.endDate}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">صافي المقبوضات النقدية</span>
              <strong className="kpi-value">
                {formatMoney(overview.billing.summary.netCollectedCashflow, cur)}
              </strong>
              <small className="muted-text">
                غير مسدد:{' '}
                {formatMoney(overview.billing.summary.outstandingBalance, cur)}
              </small>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h2 style={{ marginTop: 0 }}>اتجاه مبيعات الطلبات</h2>
              <ResponsiveAreaChart
                valueSuffix={cur}
                data={overview.sales.trends.map((t) => ({
                  label: t.bucket,
                  value: t.grossOrderSales,
                  hint: `${t.ordersCount} طلب`,
                }))}
              />
            </div>

            <div className="card">
              <h2 style={{ marginTop: 0 }}>ساعات الذروة التشغيلية (Peak Hours)</h2>
              <ResponsiveBarChart
                valueSuffix="طلب"
                data={(overview.sales.peakHours ?? []).map((h) => ({
                  label: `${String(h.hour).padStart(2, '0')}:00`,
                  value: h.ordersCount,
                  hint: formatMoney(h.grossSales, cur),
                }))}
                emptyText="لا توجد بيانات ساعات ذروة مسجلة في هذا النطاق."
              />
            </div>
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>المبيعات حسب الفئة</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الفئة</th>
                    <th>الوحدات المباعة</th>
                    <th>إجمالي المبيعات</th>
                    <th>الحصة %</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.sales.salesByCategory.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted-text">
                        لا توجد مبيعات مسجلة في هذه الفترة.
                      </td>
                    </tr>
                  ) : (
                    overview.sales.salesByCategory.map((c) => (
                      <tr key={c.categoryId}>
                        <td>{c.categoryNameAr}</td>
                        <td>{c.itemsSold}</td>
                        <td>{formatMoney(c.grossSales, cur)}</td>
                        <td>{c.sharePct}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!loading && overview && tab === 'menu' && (
        <div className="stack-md">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>
              أداء الأصناف وهامش المساهمة الإجمالي (BOM Gross Margin)
            </h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الصنف</th>
                    <th>الفئة</th>
                    <th>المباع</th>
                    <th>السعر</th>
                    <th>تكلفة الوصفة (BOM)</th>
                    <th>هامش المساهمة %</th>
                    <th>إجمالي المساهمة</th>
                    <th>التغير %</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.menuPerformance.allItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="muted-text">
                        لا توجد أصناف قائمة مسجلة.
                      </td>
                    </tr>
                  ) : (
                    overview.menuPerformance.allItems.map((item) => (
                      <tr key={item.menuItemId}>
                        <td>{item.nameAr}</td>
                        <td>{item.categoryNameAr}</td>
                        <td>{item.quantitySold}</td>
                        <td>{formatMoney(item.price, cur)}</td>
                        <td>
                          {item.hasRecipe
                            ? formatMoney(item.recipeCost, cur)
                            : 'بدون وصفة'}
                        </td>
                        <td>
                          {item.grossMarginPct !== null
                            ? `${item.grossMarginPct}%`
                            : '—'}
                        </td>
                        <td>{formatMoney(item.totalMenuContribution, cur)}</td>
                        <td>
                          {item.qtyDeltaPct !== null
                            ? `${item.qtyDeltaPct}%`
                            : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!loading && overview && tab === 'inventory' && (
        <div className="stack-md">
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">تقييم المخزون الحالي</span>
              <strong className="kpi-value">
                {formatMoney(overview.inventory.summary.totalCurrentValuation, cur)}
              </strong>
              <small className="muted-text">
                مغطى بالتكلفة: {overview.inventory.summary.ingredientsWithCostCount} /{' '}
                {overview.inventory.summary.activeIngredientsCount}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">تكلفة الاستهلاك للفترة</span>
              <strong className="kpi-value">
                {formatMoney(overview.inventory.summary.totalConsumedCost, cur)}
              </strong>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">تكلفة الهدر للفترة</span>
              <strong className="kpi-value">
                {formatMoney(overview.inventory.summary.totalWasteCost, cur)}
              </strong>
              <small className="muted-text">
                نسبة الهدر:{' '}
                {overview.inventory.summary.wasteToConsumptionRatioPct !== null
                  ? `${overview.inventory.summary.wasteToConsumptionRatioPct}%`
                  : '—'}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">مواد منخفضة / حرجة / نافدة</span>
              <strong className="kpi-value">
                {overview.inventory.summary.lowStockCount} /{' '}
                {overview.inventory.summary.criticalStockCount} /{' '}
                {overview.inventory.summary.outOfStockCount}
              </strong>
            </div>
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>استهلاك المكونات ومعدل الدوران</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>المكون</th>
                    <th>المستهلك</th>
                    <th>تكلفة الاستهلاك</th>
                    <th>الهدر</th>
                    <th>المتاح حالياً</th>
                    <th>معدل الدوران</th>
                    <th>الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.inventory.consumptionByIngredient.map((c) => (
                    <tr key={c.ingredientId}>
                      <td>{c.nameAr}</td>
                      <td>
                        {c.consumedQty} {c.unit}
                      </td>
                      <td>{formatMoney(c.consumedCostEstimate, cur)}</td>
                      <td>
                        {c.wasteQty} {c.unit}
                      </td>
                      <td>
                        {c.currentAvailableQty} {c.unit}
                      </td>
                      <td>{c.turnoverRatio ?? '—'}</td>
                      <td>{c.stockStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!loading && overview && tab === 'operations' && (
        <div className="stack-md">
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">إجمالي الفواتير المفوترة</span>
              <strong className="kpi-value">
                {formatMoney(overview.billing.summary.totalInvoicedAmount, cur)}
              </strong>
              <small className="muted-text">
                {overview.billing.summary.totalInvoicesCount} فاتورة
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">صافي النقد المقبوض</span>
              <strong className="kpi-value">
                {formatMoney(overview.billing.summary.netCollectedCashflow, cur)}
              </strong>
              <small className="muted-text">
                الاسترجاعات:{' '}
                {formatMoney(overview.billing.summary.totalRefundedAmount, cur)}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">الأرصدة غير المسددة</span>
              <strong className="kpi-value">
                {formatMoney(overview.billing.summary.outstandingBalance, cur)}
              </strong>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">إشغال الطاولات / الحجوزات</span>
              <strong className="kpi-value">
                {overview.reservations.summary.tableUtilizationPct}% (
                {overview.reservations.summary.totalReservations} حجز)
              </strong>
              <small className="muted-text">
                إلغاء: {overview.reservations.summary.cancellationRatePct}% | عدم
                حضور: {overview.reservations.summary.noShowRatePct}%
              </small>
            </div>
          </div>

          {(overview.customerSatisfaction || overview.kitchenWorkload) && (
            <div className="grid-2">
              {overview.customerSatisfaction && (
                <div className="card stack-sm">
                  <h2 style={{ marginTop: 0 }}>مؤشر رضا الزبائن وتحليل المشاعر</h2>
                  <ProgressGauge
                    label={`نسبة الرضا العام (${overview.customerSatisfaction.totalReviews} تقييم)`}
                    percent={overview.customerSatisfaction.satisfactionPct}
                    tone="gold"
                  />
                  <div className="inline-actions" style={{ justifyContent: 'space-between', fontSize: '0.88rem' }}>
                    <span>متوسط التقييم: <strong>{formatFraction(formatNumber(overview.customerSatisfaction.avgOverallRating,{maxFractionDigits:1}), 5)} ★</strong></span>
                    <span>متوسط الخدمة: <strong>{formatFraction(formatNumber(overview.customerSatisfaction.avgServiceRating,{maxFractionDigits:1}), 5)} ★</strong></span>
                    <span>تقييمات سلبية: <strong>{overview.customerSatisfaction.negativeCount}</strong></span>
                  </div>
                </div>
              )}
              {overview.kitchenWorkload && (
                <div className="card stack-sm">
                  <h2 style={{ marginTop: 0 }}>أداء المطبخ وعبء العمل اللحظي</h2>
                  <ProgressGauge
                    label="نسبة الإنجاز ضمن SLA"
                    percent={overview.kitchenWorkload.onTimeRatePct}
                    tone={overview.kitchenWorkload.onTimeRatePct >= 85 ? 'success' : 'warning'}
                  />
                  <ProgressGauge
                    label={`إشغال طاقة المطبخ (${overview.kitchenWorkload.activeOrdersCount}/${overview.kitchenWorkload.capacityLimit})`}
                    percent={overview.kitchenWorkload.utilizationPct}
                    tone={overview.kitchenWorkload.utilizationPct >= 80 ? 'danger' : 'brand'}
                  />
                </div>
              )}
            </div>
          )}

          <div className="card">
            <h2 style={{ marginTop: 0 }}>توزيع وسائل الدفع</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الوسيلة</th>
                    <th>عدد المدفوعات</th>
                    <th>المبلغ</th>
                    <th>النسبة %</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.billing.paymentMethods.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted-text">
                        لا توجد مدفوعات مسجلة في هذه الفترة.
                      </td>
                    </tr>
                  ) : (
                    overview.billing.paymentMethods.map((m) => (
                      <tr key={m.method}>
                        <td>{m.labelAr}</td>
                        <td>{m.paymentsCount}</td>
                        <td>{formatMoney(m.totalAmount, cur)}</td>
                        <td>{m.sharePct}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!loading && tab === 'forecast' && demandForecast && ingredientForecast && (
        <div className="stack-md">
          <div
            className={`sufficiency-banner sufficiency-${demandForecast.dataSufficiency}`}
          >
            <strong>
              مؤشر كفاية البيانات:{' '}
              {demandForecast.dataSufficiency === 'sufficient'
                ? 'كافية للتنبؤ الموسمي'
                : demandForecast.dataSufficiency === 'limited'
                  ? 'محدودة (تمهيد أسي بسيط)'
                  : 'غير كافية لإصدار توقعات'}
            </strong>
            <div>النموذج المستخدم: {demandForecast.modelLabelAr}</div>
            <div>{demandForecast.explanationAr}</div>
          </div>

          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">الأيام التاريخية المرصودة</span>
              <strong className="kpi-value">
                {demandForecast.historicalRange.daysWithOrders} يوم
              </strong>
              <small className="muted-text">
                المطلوب كحد أدنى: {demandForecast.minimumDaysRequired} أيام
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">
                توقع المبيعات ({demandForecast.horizonDays} أيام)
              </span>
              <strong className="kpi-value">
                {formatMoney(demandForecast.salesForecast.totalForecastValue, cur)}
              </strong>
              <small className="muted-text">
                {demandForecast.salesForecast.errorMetrics
                  ? `MAE: ${demandForecast.salesForecast.errorMetrics.mae} | WAPE: ${demandForecast.salesForecast.errorMetrics.wapePct ?? '—'}%`
                  : 'لا توجد أخطاء اختبار خلفي'}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">
                توقع عدد الطلبات ({demandForecast.horizonDays} أيام)
              </span>
              <strong className="kpi-value">
                {demandForecast.ordersForecast.totalForecastCount ?? 'غير متاح'}
              </strong>
            </div>
          </div>

          {demandForecast.forecastAvailable && (
            <div className="card">
              <h2 style={{ marginTop: 0 }}>توقعات المبيعات اليومية القادمة</h2>
              <ResponsiveBarChart
                valueSuffix={cur}
                barColor="#16382c"
                accentColor="#c69c4b"
                data={demandForecast.salesForecast.points.map((p) => ({
                  label: p.date,
                  value: p.forecastValue,
                  hint: p.dayLabelAr,
                }))}
              />
            </div>
          )}

          <div className="card stack-sm">
            <h2 style={{ marginTop: 0 }}>
              توقع احتياجات المكونات (مربوط بالوصفات BOM)
            </h2>
            <div className="accounting-banner">
              {ingredientForecast.approvalNoticeAr}
            </div>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>المكون</th>
                    <th>المتاح حالياً</th>
                    <th>الاستهلاك المتوقع</th>
                    <th>الكمية المقترحة للطلب</th>
                    <th>التكلفة التقديرية</th>
                    <th>مستوى الخطر</th>
                    <th>التفسير</th>
                  </tr>
                </thead>
                <tbody>
                  {ingredientForecast.recommendations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="muted-text">
                        لا توجد مكونات نشطة للتحليل.
                      </td>
                    </tr>
                  ) : (
                    ingredientForecast.recommendations.map((rec) => (
                      <tr key={rec.ingredientId}>
                        <td>{rec.nameAr}</td>
                        <td>
                          {rec.currentAvailableQty} {rec.unit}
                        </td>
                        <td>
                          {rec.projectedConsumptionQty !== null
                            ? `${rec.projectedConsumptionQty} ${rec.unit}`
                            : 'غير متاح'}
                        </td>
                        <td>
                          <strong>
                            {rec.recommendedOrderQty} {rec.unit}
                          </strong>
                        </td>
                        <td>{formatMoney(rec.estimatedOrderCost, cur)}</td>
                        <td>
                          <span
                            className={`priority-badge ${
                              rec.shortageRisk === 'critical'
                                ? 'priority-urgent'
                                : rec.shortageRisk === 'high'
                                  ? 'priority-high'
                                  : 'priority-normal'
                            }`}
                          >
                            {rec.shortageRisk}
                          </span>
                        </td>
                        <td style={{ fontSize: '0.82rem' }}>{rec.rationaleAr}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
