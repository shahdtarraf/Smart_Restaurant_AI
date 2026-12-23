import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  ChefHat,
  Clock,
  RefreshCw,
  Star,
  Wallet,
} from 'lucide-react'
import { ProgressGauge, ResponsiveBarChart } from '../../components/ui/Charts'
import { StarRatingDisplay } from '../../components/ui/StarRating'
import { useToast } from '../../components/ui/Toast'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { analyticsApi } from '../../services/phase8Service'
import { reviewsApi, type ReviewsSummary } from '../../services/reviewsAndRecsService'
import { formatCurrencyAmount } from '../../types/phase7'
import type { AnalyticsOverview } from '../../types/phase8'
import {
  arabicCount,
  formatFraction,
  formatNumber,
  formatPercent,
  formatQty,
  formatRef,
} from '../../utils/format'

export default function ManagerDashboardPage() {
  const toast = useToast()
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null)
  const [reviewsSummary, setReviewsSummary] = useState<ReviewsSummary | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      analyticsApi.getOverview({ granularity: 'day' }),
      reviewsApi.getSummary().catch(() => null),
    ])
      .then(([ov, rev]) => {
        if (cancelled) return
        setOverview(ov)
        setReviewsSummary(rev)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل لوحة إدارة التشغيل',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [refreshTick])

  const handleRefresh = () => {
    setLoading(true)
    setRefreshTick((t) => t + 1)
  }

  const handleFollowUp = async (reviewId: string) => {
    if (busyReviewId) return
    setBusyReviewId(reviewId)
    try {
      await reviewsApi.markFollowedUp(
        reviewId,
        'تمت متابعة الزبون ومعالجة الملاحظة من لوحة مدير المطعم',
      )
      toast.success('تم توثيق متابعة التقييم السلبي بنجاح.')
      setRefreshTick((t) => t + 1)
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر توثيق المتابعة',
      )
    } finally {
      setBusyReviewId(null)
    }
  }

  const cur = overview?.period.currencyCode ?? 'SYP'
  const kitchen = overview?.kitchenWorkload

  return (
    <div className="workspace-container" dir="rtl">
      <section className="page-hero">
        <div>
          <span className="hero-eyebrow">لوحة القيادة التشغيلية — المدير</span>
          <h1>متابعة التشغيل اليومي والمطبخ والخدمة</h1>
          <p>
            مراقبة حية للطلبات الجارية، زمن التحضير، المخزون الحرج، الحجوزات
            وقائمة الانتظار، وتقييمات رضا الزبائن.
          </p>
        </div>
        <div className="inline-actions">
          <AppLink to="/kds" className="btn btn-gold">
            <ChefHat size={16} aria-hidden="true" />
            شاشة المطبخ
          </AppLink>
          <AppLink
            to="/staff"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            <CalendarClock size={16} aria-hidden="true" />
            جدولة الموظفين
          </AppLink>
          <button
            type="button"
            className={`btn btn-secondary ${loading ? 'is-loading' : ''}`}
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
            onClick={handleRefresh}
            disabled={loading}
          >
            <RefreshCw size={15} aria-hidden="true" />
            تحديث
          </button>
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
            جارٍ تحميل المؤشرات التشغيلية الحية…
          </p>
        </section>
      ) : (
        overview && (
          <>
            <div className="kpi-grid">
              <div className="kpi-card">
                <span
                  className={`kpi-icon ${(kitchen?.delayedCount ?? 0) > 0 ? 'kpi-icon--danger' : 'kpi-icon--success'}`}
                >
                  <ChefHat size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">الطلبات النشطة في المطبخ</span>
                <span className="kpi-value">{formatNumber(kitchen?.activeOrdersCount ?? 0)}</span>
                <span className="kpi-sub">
                  قيد التحضير: {formatNumber(kitchen?.preparingCount ?? 0)} • متأخرة:{' '}
                  {formatNumber(kitchen?.delayedCount ?? 0)}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-icon">
                  <Clock size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">متوسط زمن التحضير الفعلي</span>
                <span className="kpi-value">
                  {kitchen ? `${formatNumber(kitchen.avgActualPrepMinutes)} دقيقة` : '—'}
                </span>
                <span className="kpi-sub">
                  الالتزام بالموعد: {formatPercent(kitchen?.onTimeRatePct ?? 100, 0)}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-icon kpi-icon--gold">
                  <CalendarDays size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">الحجوزات وقائمة الانتظار</span>
                <span className="kpi-value">
                  {arabicCount(overview.reservations.summary.totalReservations, {
                    one: 'حجز',
                    two: 'حجزان',
                    few: 'حجوزات',
                    many: 'حجزاً',
                  })}
                </span>
                <span className="kpi-sub">
                  بالانتظار: {formatNumber(overview.reservations.waitlist.waitingCount)} • إشغال الطاولات:{' '}
                  {formatPercent(overview.reservations.summary.tableUtilizationPct, 0)}
                </span>
              </div>

              <div className="kpi-card">
                <span
                  className={`kpi-icon ${overview.inventory.summary.outOfStockCount + overview.inventory.summary.criticalStockCount > 0 ? 'kpi-icon--danger' : 'kpi-icon--warning'}`}
                >
                  <AlertTriangle size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">تنبيهات المخزون</span>
                <span className="kpi-value">
                  {formatNumber(
                    overview.inventory.summary.lowStockCount +
                      overview.inventory.summary.criticalStockCount +
                      overview.inventory.summary.outOfStockCount,
                  )}
                </span>
                <span className="kpi-sub">
                  نافد: {formatNumber(overview.inventory.summary.outOfStockCount)} • حرج:{' '}
                  {formatNumber(overview.inventory.summary.criticalStockCount)}
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-icon kpi-icon--info">
                  <Wallet size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">مبيعات الفترة</span>
                <span className="kpi-value">
                  {formatCurrencyAmount(overview.sales.totals.grossOrderSales, cur)}
                </span>
                <span className="kpi-sub">
                  {arabicCount(overview.sales.totals.nonCancelledOrdersCount, {
                    one: 'طلب فعّال',
                    two: 'طلبان فعّالان',
                    few: 'طلبات فعّالة',
                    many: 'طلباً فعّالاً',
                  })}
                </span>
              </div>

              <div className="kpi-card">
                <span
                  className={`kpi-icon ${(reviewsSummary?.pendingFollowupsCount ?? 0) > 0 ? 'kpi-icon--warning' : 'kpi-icon--success'}`}
                >
                  <Star size={19} aria-hidden="true" />
                </span>
                <span className="kpi-label">تقييمات الزبائن</span>
                <span className="kpi-value">
                  {reviewsSummary && reviewsSummary.totalReviews > 0
                    ? formatNumber(reviewsSummary.avgOverallRating, {
                        minFractionDigits: 1,
                        maxFractionDigits: 1,
                      })
                    : 'لا تقييمات'}
                </span>
                <span className="kpi-sub">
                  بانتظار المتابعة: {formatNumber(reviewsSummary?.pendingFollowupsCount ?? 0)}
                </span>
              </div>
            </div>

            <div className="grid-2">
              <section className="surface-card stack-md">
                <div className="surface-header" style={{ marginBottom: 0 }}>
                  <h2 style={{ margin: 0 }}>أداء المطبخ وعبء العمل</h2>
                  <AppLink to="/orders" className="btn btn-sm btn-secondary">
                    سجل الطلبات
                  </AppLink>
                </div>
                {kitchen && (
                  <div className="stack-sm">
                    <ProgressGauge
                      label="معدل الإنجاز ضمن SLA"
                      percent={kitchen.onTimeRatePct}
                      tone={kitchen.onTimeRatePct >= 85 ? 'success' : 'warning'}
                    />
                    <ProgressGauge
                      label={`حمل المطبخ الحالي (${formatFraction(kitchen.activeOrdersCount, kitchen.capacityLimit)})`}
                      percent={kitchen.utilizationPct}
                      tone={kitchen.utilizationPct >= 80 ? 'danger' : 'brand'}
                    />
                  </div>
                )}
                <ResponsiveBarChart
                  height={190}
                  data={(overview.sales.peakHours ?? []).map((h) => ({
                    label: `${String(h.hour).padStart(2, '0')}:00`,
                    value: h.ordersCount,
                  }))}
                  valueSuffix="طلب"
                  emptyText="لا توجد طلبات مسجلة لعرض توزيع ساعات العمل."
                />
              </section>

              <section className="surface-card stack-sm">
                <div className="surface-header" style={{ marginBottom: 0 }}>
                  <div>
                    <h2 style={{ margin: 0 }}>متابعة التقييمات السلبية ورضا الزبائن</h2>
                    <p className="muted-text" style={{ margin: 0, fontSize: '0.84rem' }}>
                      التنبيهات التلقائية الناتجة عن التقييمات المنخفضة وتحليل المشاعر
                    </p>
                  </div>
                </div>

                {!reviewsSummary || reviewsSummary.recentNegativeReviews.length === 0 ? (
                  <div className="alert-banner alert-success" style={{ marginBottom: 0 }}>
                    لا توجد تقييمات سلبية تتطلب متابعة حالياً. نسبة الرضا: {reviewsSummary?.satisfactionPct ?? 100}%.
                  </div>
                ) : (
                  <div className="stack-sm">
                    {reviewsSummary.recentNegativeReviews.map((rev) => (
                      <div key={rev.id} className="inventory-alert-card severity-critical">
                        <div style={{ flex: 1 }}>
                          <div className="inline-actions" style={{ marginBottom: '0.25rem' }}>
                            <strong>طلب {formatRef(rev.orderNumber)}</strong>
                            <span className="muted-text">• {rev.customerName}</span>
                            <StarRatingDisplay rating={rev.overallRating} />
                            <span className="badge badge-danger">
                              {rev.sentimentLabel === 'negative' ? 'مشاعر سلبية' : 'تقييم منخفض'}
                            </span>
                          </div>
                          {rev.comment && (
                            <p style={{ margin: '0.25rem 0', fontSize: '0.88rem' }}>
                              "{rev.comment}"
                            </p>
                          )}
                        </div>
                        {rev.followedUpAt ? (
                          <span className="badge badge-success">تمت المتابعة ✓</span>
                        ) : (
                          <button
                            type="button"
                            className={`btn btn-sm btn-primary ${busyReviewId === rev.id ? 'is-loading' : ''}`}
                            disabled={busyReviewId !== null}
                            onClick={() => void handleFollowUp(rev.id)}
                          >
                            توثيق المتابعة
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="grid-2">
              <section className="surface-card">
                <div className="surface-header">
                  <h2 style={{ margin: 0 }}>تنبيهات المخزون الحرجة</h2>
                  <AppLink to="/inventory" className="btn btn-sm btn-secondary">
                    إدارة المخزون
                  </AppLink>
                </div>
                {overview.inventory.lowStockWatchlist.length === 0 ? (
                  <p className="muted-text" style={{ margin: 0 }}>
                    لا توجد مواد منخفضة أو نافدة حالياً.
                  </p>
                ) : (
                  <div className="stack-sm">
                    {overview.inventory.lowStockWatchlist.slice(0, 5).map((item) => (
                      <div key={item.ingredientId} className="inventory-alert-card severity-warning">
                        <div>
                          <strong>{item.nameAr}</strong>
                          <div className="field-hint">
                            المتاح: {formatQty(item.availableQty, item.unit)} (الحد الأدنى:{' '}
                            {formatQty(item.minThreshold, item.unit)})
                          </div>
                        </div>
                        <span className={`status-badge status-${item.stockStatus}`}>
                          {item.stockStatus === 'out_of_stock'
                            ? 'نافد'
                            : item.stockStatus === 'critical'
                              ? 'حرج'
                              : 'منخفض'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="surface-card">
                <div className="surface-header">
                  <h2 style={{ margin: 0 }}>أقسام التشغيل السريعة</h2>
                </div>
                <div className="quick-nav-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))' }}>
                  <AppLink to="/tables" className="quick-nav-card">
                    <h3>خريطة الطاولات</h3>
                    <p>إشغال الصالة والتراس</p>
                  </AppLink>
                  <AppLink to="/reservations" className="quick-nav-card">
                    <h3>الحجوزات والانتظار</h3>
                    <p>تأكيد وجلوس الضيوف</p>
                  </AppLink>
                  <AppLink to="/billing" className="quick-nav-card">
                    <h3>الفواتير والتحصيل</h3>
                    <p>متابعة الحسابات</p>
                  </AppLink>
                  <AppLink to="/automation" className="quick-nav-card">
                    <h3>تدفقات الأتمتة</h3>
                    <p>مراقبة n8n والفحوصات</p>
                  </AppLink>
                </div>
              </section>
            </div>
          </>
        )
      )}
    </div>
  )
}
