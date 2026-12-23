import { useEffect, useState } from 'react'
import { BookOpen, CalendarDays, Plus, ShoppingCart, Star } from 'lucide-react'
import { StarRatingDisplay } from '../../components/ui/StarRating'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { addToSharedCart, getSharedCartCount } from '../../services/cartStorage'
import { fetchOrdersApi } from '../../services/ordersService'
import {
  fetchInvoicesApi,
  fetchReservationsApi,
} from '../../services/phase7Service'
import {
  recommendationsApi,
  reviewsApi,
  type CustomerRecommendationsResponse,
  type RecommendedMenuItem,
  type ReviewEligibleOrder,
} from '../../services/reviewsAndRecsService'
import type { OrderSummary } from '../../types/orders'
import {
  formatCurrencyAmount,
  type InvoiceSummary,
  type ReservationSummary,
} from '../../types/phase7'
import { arabicCount, formatNumber, formatRef } from '../../utils/format'

export default function CustomerPortalPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [recs, setRecs] = useState<CustomerRecommendationsResponse | null>(null)
  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [reservations, setReservations] = useState<ReservationSummary[]>([])
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([])
  const [eligibleReviews, setEligibleReviews] = useState<ReviewEligibleOrder[]>([])
  const [skippedReviewIds, setSkippedReviewIds] = useState<string[]>([])
  const [cartCount, setCartCount] = useState(() => getSharedCartCount())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      recommendationsApi.getMyRecommendations(6).catch(() => null),
      fetchOrdersApi({ page: 1, pageSize: 5 }).catch(() => null),
      fetchReservationsApi({ page: 1, pageSize: 4 }).catch(() => null),
      fetchInvoicesApi({ page: 1, pageSize: 4 }).catch(() => null),
      reviewsApi.listEligibleOrders().catch(() => []),
    ])
      .then(([r, o, resv, inv, rev]) => {
        if (cancelled) return
        setRecs(r)
        setOrders(o?.items ?? [])
        setReservations(resv?.items ?? [])
        setInvoices(inv?.items ?? [])
        setEligibleReviews(rev)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleAddRecommended = (item: RecommendedMenuItem) => {
    const next = addToSharedCart({
      menuItemId: item.menuItemId,
      nameAr: item.nameAr,
      unitPrice: item.price,
      imageUrl: item.imageUrl,
      prepTimeMinutes: item.prepTimeMinutes,
    })
    setCartCount(next.reduce((s, x) => s + x.quantity, 0))
    toast.success(`تمت إضافة "${item.nameAr}" إلى سلة طلبك`)
    void recommendationsApi
      .recordEvent({
        menuItemId: item.menuItemId,
        eventType: 'added_to_cart',
        strategy: item.strategy,
        score: item.score,
        rankPosition: item.rankPosition,
      })
      .catch(() => undefined)
  }

  const pendingToReview = eligibleReviews.filter(
    (o) => !o.isReviewed && !skippedReviewIds.includes(o.orderId),
  )

  return (
    <div className="workspace-container" dir="rtl">
      <section className="page-hero">
        <div>
          <span className="hero-eyebrow">بوابة الزبون الذكية</span>
          <h1>أهلاً بك، {user?.fullName ?? 'ضيفنا الكريم'}</h1>
          <p>
            اكتشف الأطباق المقترحة خصيصاً لذوقك، تتبع طلباتك لحظياً، واحجز
            طاولتك المفضلة بكل سهولة.
          </p>
        </div>
        <div className="inline-actions">
          <AppLink to="/orders/new" className="btn btn-gold">
            <ShoppingCart size={16} aria-hidden="true" />
            السلة وطلب جديد {cartCount > 0 ? `(${formatNumber(cartCount)})` : ''}
          </AppLink>
          <AppLink
            to="/reservations/new"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            <CalendarDays size={16} aria-hidden="true" />
            احجز طاولة الآن
          </AppLink>
          <AppLink
            to="/menu"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            <BookOpen size={16} aria-hidden="true" />
            تصفح القائمة
          </AppLink>
        </div>
      </section>

      {/* دعوة لتقييم الطلبات المسلّمة مع خيار التخطي */}
      {pendingToReview.length > 0 && (
        <section className="surface-card" style={{ borderRight: '4px solid var(--gold-500)' }}>
          <div className="surface-header" style={{ marginBottom: '0.65rem' }}>
            <div>
              <h2 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Star size={18} aria-hidden="true" style={{ color: 'var(--gold-500)' }} />
                شاركنا رأيك في طلباتك الأخيرة
              </h2>
              <p className="muted-text" style={{ margin: 0, fontSize: '0.86rem' }}>
                تقييمك يساعدنا على تحسين جودة الخدمة وتخصيص توصيات الطعام لك.
              </p>
            </div>
          </div>
          <div className="stack-sm">
            {pendingToReview.slice(0, 3).map((ord) => (
              <div key={ord.orderId} className="inventory-alert-card">
                <div>
                  <strong>طلب رقم {formatRef(ord.orderNumber)}</strong>
                  <div className="field-hint">
                    {ord.items.map((i) => i.nameAr).join('، ')}
                  </div>
                </div>
                <div className="inline-actions">
                  <AppLink
                    to={`/orders/${ord.orderId}`}
                    className="btn btn-sm btn-gold"
                  >
                    قيّم الطلب والأصناف
                  </AppLink>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      setSkippedReviewIds((prev) => [...prev, ord.orderId])
                    }
                  >
                    تخطي الآن
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* توصيات الطعام المخصصة للزبون */}
      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h2 style={{ margin: 0 }}>
              {recs?.mode === 'personalized'
                ? 'أطباق مقترحة خصيصاً لك'
                : 'الأطباق الأكثر طلباً لدى ضيوفنا'}
            </h2>
            <p className="muted-text" style={{ margin: 0, fontSize: '0.86rem' }}>
              {recs?.mode === 'personalized'
                ? `مخصّصة بناءً على ${arabicCount(recs.basedOnOrdersCount, { one: 'طلب سابق', two: 'طلبين سابقين', few: 'طلبات سابقة', many: 'طلباً سابقاً' })} وتقييماتك.`
                : 'توصيات للضيوف الجدد تعتمد على الأطباق الأكثر طلباً والمتوفرة الآن.'}
            </p>
          </div>
          <span className="badge badge-gold">
            {recs?.mode === 'personalized' ? 'توصية مخصّصة' : 'الأكثر طلباً'}
          </span>
        </div>

        {loading ? (
          <p className="muted-text">جارٍ تجهيز توصيات الطعام المناسبة لك…</p>
        ) : !recs || recs.items.length === 0 ? (
          <div className="empty-state-box">
            <h3>القائمة قيد التحديث حالياً</h3>
            <p>
              لا توجد أطباق متاحة للشراء في هذه اللحظة؛ يمكنك تصفح القائمة
              الكاملة للاطلاع على الفئات المتوفرة.
            </p>
            <AppLink to="/menu" className="btn btn-primary btn-sm">
              فتح قائمة الطعام
            </AppLink>
          </div>
        ) : (
          <div className="recs-strip-grid">
            {recs.items.map((item) => (
              <article key={item.menuItemId} className="rec-card">
                <div className="dish-title-row">
                  <div>
                    <h3 className="dish-title">{item.nameAr}</h3>
                    <div className="field-hint">{item.categoryNameAr}</div>
                  </div>
                  <span className="dish-price">
                    {formatCurrencyAmount(item.price)}
                  </span>
                </div>
                <p className="dish-desc" style={{ color: 'var(--forest-800)', fontWeight: 600 }}>
                  {item.reasonAr}
                </p>
                <div className="dish-meta-row" style={{ paddingTop: '0.2rem' }}>
                  <StarRatingDisplay
                    rating={item.averageRating}
                    count={item.ratingsCount}
                  />
                  <span>• {item.prepTimeMinutes} دقيقة</span>
                </div>
                <div className="inline-actions" style={{ marginTop: '0.45rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => handleAddRecommended(item)}
                  >
                    <Plus size={15} aria-hidden="true" />
                    أضف إلى السلة
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="grid-3">
        <section className="surface-card stack-sm">
          <div className="surface-header" style={{ marginBottom: 0 }}>
            <h3 style={{ margin: 0 }}>طلباتي الأخيرة</h3>
            <AppLink to="/orders" className="btn btn-sm btn-ghost">
              عرض الكل
            </AppLink>
          </div>
          {orders.length === 0 ? (
            <p className="muted-text" style={{ margin: 0 }}>
              لم تقم بإنشاء أي طلب بعد.
            </p>
          ) : (
            orders.slice(0, 4).map((o) => (
              <AppLink
                key={o.id}
                to={`/orders/${o.id}`}
                className="calendar-slot-card"
              >
                <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                  <strong className="nowrap">{formatRef(o.orderNumber)}</strong>
                  <span className={`order-status-pill order-status-${o.orderStatus}`}>
                    {o.orderStatusLabelAr}
                  </span>
                </div>
                <span className="field-hint">
                  {formatCurrencyAmount(o.totalAmount)} •{' '}
                  {arabicCount(o.itemsCount, {
                    one: 'صنف',
                    two: 'صنفان',
                    few: 'أصناف',
                    many: 'صنفاً',
                  })}
                </span>
              </AppLink>
            ))
          )}
        </section>

        <section className="surface-card stack-sm">
          <div className="surface-header" style={{ marginBottom: 0 }}>
            <h3 style={{ margin: 0 }}>حجوزات الطاولات</h3>
            <AppLink to="/reservations" className="btn btn-sm btn-ghost">
              عرض الكل
            </AppLink>
          </div>
          {reservations.length === 0 ? (
            <div className="stack-sm">
              <p className="muted-text" style={{ margin: 0 }}>
                لا توجد حجوزات قادمة مسجلة.
              </p>
              <AppLink to="/reservations/new" className="btn btn-sm btn-secondary">
                احجز طاولتك الآن
              </AppLink>
            </div>
          ) : (
            reservations.slice(0, 4).map((r) => (
              <AppLink
                key={r.id}
                to={`/reservations/${r.id}`}
                className="calendar-slot-card"
              >
                <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                  <strong>{r.localDate} ({r.localStartTime})</strong>
                  <span className={`p7-pill p7-status-${r.status}`}>
                    {r.statusLabelAr}
                  </span>
                </div>
                <span className="field-hint">
                  {arabicCount(r.partySize, {
                    one: 'ضيف',
                    two: 'ضيفان',
                    few: 'ضيوف',
                    many: 'ضيفاً',
                  })}{' '}
                  • {r.preferredZoneLabelAr}
                </span>
              </AppLink>
            ))
          )}
        </section>

        <section className="surface-card stack-sm">
          <div className="surface-header" style={{ marginBottom: 0 }}>
            <h3 style={{ margin: 0 }}>فواتيري الإلكترونية</h3>
            <AppLink to="/billing" className="btn btn-sm btn-ghost">
              عرض الكل
            </AppLink>
          </div>
          {invoices.length === 0 ? (
            <p className="muted-text" style={{ margin: 0 }}>
              ستظهر فواتيرك وإيصالات الدفع هنا فور إصدارها.
            </p>
          ) : (
            invoices.slice(0, 4).map((inv) => (
              <AppLink
                key={inv.id}
                to={`/billing/${inv.id}`}
                className="calendar-slot-card"
              >
                <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
                  <strong className="nowrap">{formatRef(inv.invoiceNumber)}</strong>
                  <span className={`p7-pill p7-status-${inv.paymentStatus}`}>
                    {inv.paymentStatusLabelAr}
                  </span>
                </div>
                <span className="field-hint">
                  {formatCurrencyAmount(inv.totalAmount, inv.currencyCode)}
                </span>
              </AppLink>
            ))
          )}
        </section>
      </div>
    </div>
  )
}
