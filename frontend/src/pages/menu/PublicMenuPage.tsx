import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchPublicMenuApi,
  fetchPublicMenuItemApi,
} from '../../services/menuService'
import type { PublicMenuCatalog, PublicMenuItem } from '../../types/menu'

export default function PublicMenuPage() {
  const { user } = useAuth()
  const canOrder =
    user?.role === 'customer' ||
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const [catalog, setCatalog] = useState<PublicMenuCatalog | null>(null)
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

  // نافذة تفاصيل الصنف للزبون
  const [selectedItem, setSelectedItem] = useState<PublicMenuItem | null>(null)
  const [isDetailLoading, setIsDetailLoading] = useState(false)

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
    try {
      const detail = await fetchPublicMenuItemApi(itemId)
      setSelectedItem(detail)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحميل تفاصيل الصنف',
      )
    } finally {
      setIsDetailLoading(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>قائمة الطعام والمشروبات</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              تُعرض هنا الأصناف المتاحة والنشطة حصراً مع زمن التحضير ومسببات الحساسية.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {catalog && (
              <span className="role-pill pill-brand">
                {catalog.total} صنف متاح
              </span>
            )}
            {canOrder && (
              <AppLink to="/orders/new" className="btn btn-sm btn-primary">
                اطلب الآن / افتح السلة
              </AppLink>
            )}
          </div>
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
          <label className="inline-controls" style={{ fontSize: '0.9rem' }}>
            <input
              type="checkbox"
              checked={featuredOnly}
              onChange={(e) => {
                setIsLoading(true)
                setPage(1)
                setFeaturedOnly(e.target.checked)
              }}
            />
            الأصناف المميزة فقط
          </label>
          <button type="submit" className="btn btn-primary">
            بحث وتصفية
          </button>
          {(appliedSearch || selectedCategoryId || featuredOnly || appliedMaxPrice) && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setIsLoading(true)
                setSearchInput('')
                setAppliedSearch('')
                setMaxPriceInput('')
                setAppliedMaxPrice(undefined)
                setSelectedCategoryId('')
                setFeaturedOnly(false)
                setPage(1)
              }}
            >
              إعادة ضبط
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
            <h3>لا توجد أصناف مطابقة حالياً</h3>
            <p>جرّب تعديل معايير البحث أو اختيار فئة طعام أخرى.</p>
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
                      <span className="role-pill pill-neutral">
                        {item.categoryNameAr}
                      </span>
                      {item.isFeatured && (
                        <span className="role-pill pill-brand">صنف مميز</span>
                      )}
                    </div>
                  </div>

                  <div className="dish-body">
                    <div className="dish-title-row">
                      <div>
                        <h2 className="dish-title">{item.nameAr}</h2>
                        {item.nameEn && (
                          <div className="field-hint ltr-input">{item.nameEn}</div>
                        )}
                      </div>
                      <span className="dish-price">
                        {item.price.toFixed(2)} ر.س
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
                            تنبيه حساسية: {alg}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="dish-meta-row">
                      <span>التحضير: {item.prepTimeMinutes} دقيقة</span>
                      {item.calories !== null && (
                        <span>• {item.calories} سعرة</span>
                      )}
                      {item.ratingsCount > 0 && (
                        <span>
                          • ★ {item.averageRating.toFixed(1)} ({item.ratingsCount})
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      disabled={isDetailLoading}
                      onClick={() => void handleOpenDetail(item.id)}
                    >
                      عرض تفاصيل الطبق
                    </button>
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
                    className="btn btn-sm btn-outline"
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
                    className="btn btn-sm btn-outline"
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

      {selectedItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedItem(null)}
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="surface-header">
              <div>
                <h2 style={{ margin: 0 }}>{selectedItem.nameAr}</h2>
                {selectedItem.nameEn && (
                  <div className="field-hint ltr-input">{selectedItem.nameEn}</div>
                )}
              </div>
              <span className="dish-price">
                {selectedItem.price.toFixed(2)} ر.س
              </span>
            </div>

            {selectedItem.imageUrl && (
              <img
                src={selectedItem.imageUrl}
                alt={selectedItem.nameAr}
                style={{
                  width: '100%',
                  maxHeight: '240px',
                  objectFit: 'cover',
                  borderRadius: '10px',
                  marginBottom: '1rem',
                }}
              />
            )}

            <p>{selectedItem.descriptionAr || 'لا يوجد وصف إضافي لهذا الطبق.'}</p>

            <div className="inline-controls" style={{ marginBottom: '0.85rem' }}>
              <span className="role-pill pill-brand">
                الفئة: {selectedItem.categoryNameAr}
              </span>
              <span className="role-pill pill-neutral">
                زمن التحضير: {selectedItem.prepTimeMinutes} دقيقة
              </span>
              {selectedItem.calories !== null && (
                <span className="role-pill pill-neutral">
                  {selectedItem.calories} سعرة حرارية
                </span>
              )}
            </div>

            {selectedItem.allergens.length > 0 && (
              <div className="alert-banner alert-warning">
                <strong>تنبيه مسببات الحساسية:</strong>{' '}
                {selectedItem.allergens.join('، ')}
              </div>
            )}

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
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
