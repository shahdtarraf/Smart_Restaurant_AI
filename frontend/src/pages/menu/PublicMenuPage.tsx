import { useEffect, useState, type FormEvent } from 'react'
import { Clock, Flame, Sparkles } from 'lucide-react'
import { StarRatingDisplay } from '../../components/ui/StarRating'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { navigateTo } from '../../router/navigation'
import { ApiError } from '../../services/api'
import { addToSharedCart, getSharedCartCount } from '../../services/cartStorage'
import {
  fetchPublicMenuApi,
  fetchPublicMenuItemApi,
} from '../../services/menuService'
import {
  recommendationsApi,
  reviewsApi,
  type CustomerRecommendationsResponse,
  type PublicMenuItemReviews,
  type RecommendedMenuItem,
} from '../../services/reviewsAndRecsService'
import type { PublicMenuCatalog, PublicMenuItem } from '../../types/menu'
import { formatCurrencyAmount } from '../../types/phase7'

export default function PublicMenuPage() {
  const { user } = useAuth()
  const toast = useToast()
  const canOrder =
    user?.role === 'customer' ||
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [catalog, setCatalog] = useState<PublicMenuCatalog | null>(null)
  const [recs, setRecs] = useState<CustomerRecommendationsResponse | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [selectedCategoryId, setSelectedCategoryId] = useState('')
  const [featuredOnly, setFeaturedOnly] = useState(false)
  const [maxPriceInput, setMaxPriceInput] = useState('')
  const [appliedMaxPrice, setAppliedMaxPrice] = useState<number | undefined>(
    undefined,
  )
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [cartToast, setCartToast] = useState<string | null>(null)
  const [cartCount, setCartCount] = useState(() => getSharedCartCount())

  // نافذة تفاصيل الصنف مع المكونات والتقييمات
  const [selectedItem, setSelectedItem] = useState<PublicMenuItem | null>(null)
  const [selectedItemReviews, setSelectedItemReviews] =
    useState<PublicMenuItemReviews | null>(null)
  const [isDetailLoading, setIsDetailLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const loadRecs = user
      ? recommendationsApi.getMyRecommendations(4)
      : recommendationsApi.getPublicPopular(4)
    void loadRecs
      .then((r) => {
        if (!cancelled) setRecs(r)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [user])

  useEffect(() => {
    let cancelled = false

    const loadCatalog = async () => {
      try {
        const res = await fetchPublicMenuApi({
          search: appliedSearch || undefined,
          categoryId: selectedCategoryId || undefined,
          featuredOnly: featuredOnly || undefined,
          maxPrice: appliedMaxPrice,
          page,
          pageSize: 9,
        })
        if (!cancelled) {
          setCatalog(res)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل قائمة الطعام حالياً',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadCatalog()
    return () => {
      cancelled = true
    }
  }, [appliedSearch, selectedCategoryId, featuredOnly, appliedMaxPrice, page])

  const hasActiveFilters = Boolean(
    appliedSearch || selectedCategoryId || featuredOnly || appliedMaxPrice,
  )

  const handleResetFilters = () => {
    setIsLoading(true)
    setSearchInput('')
    setAppliedSearch('')
    setMaxPriceInput('')
    setAppliedMaxPrice(undefined)
    setSelectedCategoryId('')
    setFeaturedOnly(false)
    setPage(1)
  }

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault()
    setIsLoading(true)
    setPage(1)
    const parsedMax = Number(maxPriceInput)
    setAppliedMaxPrice(
      maxPriceInput.trim() !== '' && Number.isFinite(parsedMax) && parsedMax > 0
        ? parsedMax
        : undefined,
    )
    setAppliedSearch(searchInput.trim())
  }

  const handleOpenDetail = async (itemId: string) => {
    setIsDetailLoading(true)
    setSelectedItemReviews(null)
    try {
      const [detail, rev] = await Promise.all([
        fetchPublicMenuItemApi(itemId),
        reviewsApi.getPublicItemReviews(itemId).catch(() => null),
      ])
      setSelectedItem(detail)
      setSelectedItemReviews(rev)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحميل تفاصيل الصنف',
      )
    } finally {
      setIsDetailLoading(false)
    }
  }

  const handleAddItemToCart = (
    item: {
      id: string
      nameAr: string
      price: number
      imageUrl: string | null
      prepTimeMinutes: number
    },
    recMeta?: RecommendedMenuItem,
  ) => {
    const next = addToSharedCart({
      menuItemId: item.id,
      nameAr: item.nameAr,
      unitPrice: item.price,
      imageUrl: item.imageUrl,
      prepTimeMinutes: item.prepTimeMinutes,
    })
    setCartCount(next.reduce((sum, x) => sum + x.quantity, 0))
    const msg = `تمت إضافة "${item.nameAr}" إلى السلة.`
    setCartToast(msg)
    toast.success(msg)

    if (user && recMeta) {
      void recommendationsApi
        .recordEvent({
          menuItemId: recMeta.menuItemId,
          eventType: 'added_to_cart',
          strategy: recMeta.strategy,
          score: recMeta.score,
          rankPosition: recMeta.rankPosition,
        })
        .catch(() => undefined)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <section className="page-hero">
        <div>
          <span className="hero-eyebrow">قائمة الطعام الحية</span>
          <h1>تذوّق أشهى الأطباق المُحضّرة طازجاً</h1>
          <p>
            تُعرض الأصناف المتوفرة فعلياً في المطبخ الآن مع المكونات التفصيلية،
            زمن التحضير، مسببات الحساسية، وتقييمات ضيوفنا.
          </p>
        </div>
        <div className="inline-actions">
          {canOrder ? (
            <AppLink to="/orders/new" className="btn btn-gold">
              سلة الطلب ({cartCount})
            </AppLink>
          ) : (
            <AppLink to="/login?redirect=%2Forders%2Fnew" className="btn btn-gold">
              سجّل الدخول للطلب الآن
            </AppLink>
          )}
          {user?.role === 'customer' && (
            <AppLink
              to="/reservations/new"
              className="btn btn-secondary"
              style={{
                background: 'rgba(255,255,255,0.12)',
                color: '#fff',
                borderColor: 'rgba(255,255,255,0.28)',
              }}
            >
              احجز طاولة
            </AppLink>
          )}
        </div>
      </section>

      {cartToast && (
        <div className="alert-banner alert-success" role="status">
          <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
            <span>{cartToast}</span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                navigateTo(canOrder ? '/orders/new' : '/login?redirect=%2Forders%2Fnew')
              }
            >
              {canOrder ? 'افتح السلة وإتمام الطلب' : 'سجّل الدخول لإكمال الطلب'}
            </button>
          </div>
        </div>
      )}

      {/* توصيات مخصصة للزبون أو الأكثر طلباً للزوار */}
      {recs && recs.items.length > 0 && (
        <section className="surface-card">
          <div className="surface-header" style={{ marginBottom: '0.85rem' }}>
            <div>
              <h2
                style={{
                  margin: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                }}
              >
                {recs.mode === 'personalized' ? (
                  <>
                    <Sparkles size={18} strokeWidth={2} color="var(--gold-500)" aria-hidden="true" />
                    مقترح خصيصاً لك
                  </>
                ) : (
                  <>
                    <Flame size={18} strokeWidth={2} color="var(--gold-500)" aria-hidden="true" />
                    الأكثر طلباً لدى ضيوفنا
                  </>
                )}
              </h2>
              <p className="muted-text" style={{ margin: 0, fontSize: '0.85rem' }}>
                {recs.mode === 'personalized'
                  ? 'اختيارات مخصّصة وفق تفضيلاتك وطلباتك السابقة مع ضمان توفر المكونات الآن.'
                  : 'أطباقنا المفضلة والمتوفرة فوراً في المطبخ.'}
              </p>
            </div>
            <span className="badge badge-gold">
              {recs.mode === 'personalized' ? 'توصية ذكية لك' : 'الأكثر طلباً'}
            </span>
          </div>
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
                  <span>• {item.prepTimeMinutes} د</span>
                </div>
                <div className="inline-actions" style={{ marginTop: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1 }}
                    onClick={() =>
                      handleAddItemToCart(
                        {
                          id: item.menuItemId,
                          nameAr: item.nameAr,
                          price: item.price,
                          imageUrl: item.imageUrl,
                          prepTimeMinutes: item.prepTimeMinutes,
                        },
                        item,
                      )
                    }
                  >
                    + أضف للسلة
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => void handleOpenDetail(item.menuItemId)}
                  >
                    التفاصيل
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h2 style={{ margin: 0 }}>تصفح جميع الأصناف المتاحة</h2>
            <p className="muted-text" style={{ margin: 0, fontSize: '0.86rem' }}>
              يمكنك البحث بالاسم أو التصفية حسب الفئة والسعر الأقصى.
            </p>
          </div>
          {catalog && (
            <span className="badge badge-brand">
              {catalog.total} صنف متاح
            </span>
          )}
        </div>

        <form className="filter-toolbar" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            className="field-input"
            placeholder="ابحث باسم الطبق بالعربية أو الإنجليزية…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <input
            type="number"
            min="1"
            step="0.5"
            className="field-input"
            style={{ maxWidth: '180px' }}
            placeholder="السعر الأقصى"
            value={maxPriceInput}
            onChange={(e) => setMaxPriceInput(e.target.value)}
          />
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={featuredOnly}
              onChange={(e) => {
                setIsLoading(true)
                setPage(1)
                setFeaturedOnly(e.target.checked)
              }}
            />
            <span>الأصناف المميزة فقط</span>
          </label>
          <button type="submit" className="btn btn-primary">
            بحث وتصفية
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleResetFilters}
            >
              إعادة ضبط الفلاتر
            </button>
          )}
        </form>

        {catalog && catalog.categories.length > 0 && (
          <div className="category-tabs" role="tablist" aria-label="فئات القائمة">
            <button
              type="button"
              className={`category-tab ${selectedCategoryId === '' ? 'active' : ''}`}
              onClick={() => {
                setIsLoading(true)
                setPage(1)
                setSelectedCategoryId('')
              }}
            >
              جميع الفئات
            </button>
            {catalog.categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`category-tab ${selectedCategoryId === cat.id ? 'active' : ''}`}
                onClick={() => {
                  setIsLoading(true)
                  setPage(1)
                  setSelectedCategoryId(cat.id)
                }}
              >
                {cat.nameAr} ({cat.availableItemsCount})
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل الأصناف المتاحة…</p>
        ) : !catalog || catalog.items.length === 0 ? (
          <div className="empty-state-box">
            <h3>
              {hasActiveFilters
                ? 'لا توجد أصناف مطابقة لمعايير البحث'
                : 'القائمة قيد الإعداد حالياً'}
            </h3>
            <p>
              {hasActiveFilters
                ? 'جرّب تعديل كلمات البحث أو إلغاء التصفية لعرض جميع الأطباق المتوفرة.'
                : 'لم تُنشر أصناف متاحة للطلب في قاعدة البيانات بعد؛ ستظهر الأطباق تلقائياً فور تفعيلها من إدارة القائمة.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleResetFilters}
              >
                عرض جميع الأصناف
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="menu-cards-grid">
              {catalog.items.map((item) => (
                <article key={item.id} className="dish-card">
                  <div className="dish-media">
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt={item.nameAr} loading="lazy" />
                    ) : (
                      <span className="dish-placeholder" aria-hidden="true">
                        {item.nameAr.slice(0, 2)}
                      </span>
                    )}
                    <div className="dish-badges-overlay">
                      <span className="badge badge-neutral">
                        {item.categoryNameAr}
                      </span>
                      {item.isFeatured && (
                        <span className="badge badge-gold">مميز</span>
                      )}
                    </div>
                  </div>

                  <div className="dish-body">
                    <div className="dish-title-row">
                      <div>
                        <h3 className="dish-title">{item.nameAr}</h3>
                        {item.nameEn && (
                          <div className="field-hint ltr-input">{item.nameEn}</div>
                        )}
                      </div>
                      <span className="dish-price">
                        {formatCurrencyAmount(item.price)}
                      </span>
                    </div>

                    {item.descriptionAr && (
                      <p className="dish-desc">{item.descriptionAr}</p>
                    )}

                    {(item.tags.length > 0 || item.allergens.length > 0) && (
                      <div className="tag-list">
                        {item.tags.map((t) => (
                          <span key={t} className="tag-chip">
                            {t}
                          </span>
                        ))}
                        {item.allergens.map((alg) => (
                          <span key={alg} className="allergen-chip">
                            حساسية: {alg}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="dish-meta-row">
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.28rem',
                        }}
                      >
                        <Clock size={14} strokeWidth={1.9} aria-hidden="true" />
                        {item.prepTimeMinutes} دقيقة
                      </span>
                      {item.calories !== null && item.calories > 0 && (
                        <span>• {item.calories} سعرة</span>
                      )}
                      <StarRatingDisplay
                        rating={item.averageRating}
                        count={item.ratingsCount}
                      />
                    </div>

                    <div className="inline-actions" style={{ marginTop: '0.4rem' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => handleAddItemToCart(item)}
                      >
                        + أضف إلى السلة
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={isDetailLoading}
                        onClick={() => void handleOpenDetail(item.id)}
                      >
                        التفاصيل
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {catalog.totalPages > 1 && (
              <div className="pagination-bar">
                <span>
                  صفحة <strong>{catalog.page}</strong> من{' '}
                  <strong>{catalog.totalPages}</strong> (إجمالي {catalog.total} صنف)
                </span>
                <div className="inline-controls">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={catalog.page <= 1}
                    onClick={() => {
                      setIsLoading(true)
                      setPage((p) => Math.max(1, p - 1))
                    }}
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={catalog.page >= catalog.totalPages}
                    onClick={() => {
                      setIsLoading(true)
                      setPage((p) => p + 1)
                    }}
                  >
                    التالي
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* نافذة تفاصيل الطبق الكاملة (المكونات + التقييمات + الإضافة للسلة) */}
      {selectedItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedItem(null)}
        >
          <div className="modal-panel stack-sm" onClick={(e) => e.stopPropagation()}>
            <div className="surface-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 style={{ margin: 0 }}>{selectedItem.nameAr}</h2>
                {selectedItem.nameEn && (
                  <div className="field-hint ltr-input">{selectedItem.nameEn}</div>
                )}
              </div>
              <span className="dish-price">
                {formatCurrencyAmount(selectedItem.price)}
              </span>
            </div>

            {selectedItem.imageUrl && (
              <img
                src={selectedItem.imageUrl}
                alt={selectedItem.nameAr}
                style={{
                  width: '100%',
                  maxHeight: '230px',
                  objectFit: 'cover',
                  borderRadius: 'var(--radius-md)',
                }}
              />
            )}

            <p style={{ margin: 0 }}>
              {selectedItem.descriptionAr || 'طبق محضّر طازجاً بعناية من مطبخنا.'}
            </p>

            <div className="inline-controls">
              <span className="badge badge-brand">
                الفئة: {selectedItem.categoryNameAr}
              </span>
              <span className="badge badge-neutral">
                التحضير: {selectedItem.prepTimeMinutes} دقيقة
              </span>
              {selectedItem.calories !== null && (
                <span className="badge badge-neutral">
                  {selectedItem.calories} سعرة حرارية
                </span>
              )}
              <StarRatingDisplay
                rating={selectedItem.averageRating}
                count={selectedItem.ratingsCount}
              />
            </div>

            {selectedItem.ingredients && selectedItem.ingredients.length > 0 && (
              <div className="detail-drawer-panel" style={{ marginTop: 0 }}>
                <h3 style={{ marginTop: 0, fontSize: '0.96rem' }}>
                  المكونات الأساسية للطبق
                </h3>
                <div className="tag-list">
                  {selectedItem.ingredients.map((ing) => (
                    <span key={ing.id} className="tag-chip">
                      {ing.nameAr}
                      {ing.isOptional ? ' (اختياري)' : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {selectedItem.allergens.length > 0 && (
              <div className="alert-banner alert-warning" style={{ marginBottom: 0 }}>
                <strong>تنبيه مسببات الحساسية:</strong>{' '}
                {selectedItem.allergens.join('، ')}
              </div>
            )}

            {selectedItemReviews && selectedItemReviews.reviews.length > 0 && (
              <div className="stack-sm">
                <h3 style={{ margin: 0, fontSize: '0.96rem' }}>
                  آراء الضيوف ({selectedItemReviews.ratingsCount})
                </h3>
                {selectedItemReviews.reviews.slice(0, 3).map((r) => (
                  <div key={r.id} className="inventory-alert-card">
                    <div>
                      <div className="inline-actions">
                        <strong>{r.reviewerFirstName}</strong>
                        <StarRatingDisplay rating={r.rating} />
                      </div>
                      {r.comment && (
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.86rem' }}>
                          {r.comment}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="form-actions" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  handleAddItemToCart(selectedItem)
                  setSelectedItem(null)
                }}
              >
                + أضف الطبق إلى السلة
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedItem(null)}
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
