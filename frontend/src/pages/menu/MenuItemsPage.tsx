import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { formatMoney } from '../../utils/format'
import MenuAdminSubnav from '../../components/MenuAdminSubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  createMenuItemApi,
  deleteMenuItemApi,
  fetchMenuCategoriesApi,
  fetchStaffMenuItemsApi,
  removeMenuItemImageApi,
  toggleMenuItemAvailabilityApi,
  updateMenuItemApi,
  uploadMenuItemImageApi,
} from '../../services/menuService'
import type {
  MenuCategory,
  PaginatedResult,
  StaffMenuItem,
} from '../../types/menu'

function splitTags(raw: string): string[] {
  return raw
    .split(/[،,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

export default function MenuItemsPage() {
  const { user } = useAuth()
  const canManage = user?.role === 'manager' || user?.role === 'owner'
  const canViewRecipes =
    canManage || user?.role === 'kitchen_staff'

  const [categories, setCategories] = useState<MenuCategory[]>([])
  const [pageData, setPageData] = useState<PaginatedResult<StaffMenuItem> | null>(
    null,
  )
  const [searchFilter, setSearchFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [availabilityFilter, setAvailabilityFilter] = useState<
    'all' | 'true' | 'false'
  >('all')
  const [featuredFilter, setFeaturedFilter] = useState<'all' | 'true'>('all')
  const [page, setPage] = useState(1)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // نموذج إضافة / تعديل الصنف
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState('')
  const [sku, setSku] = useState('')
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [descriptionAr, setDescriptionAr] = useState('')
  const [price, setPrice] = useState('')
  const [prepTimeMinutes, setPrepTimeMinutes] = useState('15')
  const [calories, setCalories] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [isAvailable, setIsAvailable] = useState(true)
  const [isFeatured, setIsFeatured] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null)

  // نافذة تفاصيل الصنف
  const [detailItem, setDetailItem] = useState<StaffMenuItem | null>(null)

  const triggerReload = () => {
    setIsLoading(true)
    setRefreshTick((t) => t + 1)
  }

  useEffect(() => {
    let cancelled = false

    const loadAll = async () => {
      try {
        const [cats, itemsRes] = await Promise.all([
          fetchMenuCategoriesApi(),
          fetchStaffMenuItemsApi({
            search: searchFilter.trim() || undefined,
            categoryId: categoryFilter || undefined,
            isAvailable:
              availabilityFilter === 'all'
                ? undefined
                : availabilityFilter === 'true',
            isFeatured: featuredFilter === 'true' ? true : undefined,
            page,
            pageSize: 10,
          }),
        ])
        if (!cancelled) {
          setCategories(cats)
          setPageData(itemsRes)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل أصناف القائمة',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadAll()
    return () => {
      cancelled = true
    }
  }, [
    searchFilter,
    categoryFilter,
    availabilityFilter,
    featuredFilter,
    page,
    refreshTick,
  ])

  const resetForm = () => {
    setEditingId(null)
    setCategoryId(categories[0]?.id ?? '')
    setSku('')
    setNameAr('')
    setNameEn('')
    setDescriptionAr('')
    setPrice('')
    setPrepTimeMinutes('15')
    setCalories('')
    setImageUrl('')
    setTagsText('')
    setIsAvailable(true)
    setIsFeatured(false)
    setShowForm(false)
  }

  const openCreateForm = () => {
    resetForm()
    setCategoryId(categories[0]?.id ?? '')
    setShowForm(true)
    setFeedback(null)
    setErrorMsg(null)
  }

  const openEditForm = (item: StaffMenuItem) => {
    setEditingId(item.id)
    setCategoryId(item.categoryId)
    setSku(item.sku)
    setNameAr(item.nameAr)
    setNameEn(item.nameEn ?? '')
    setDescriptionAr(item.descriptionAr ?? '')
    setPrice(String(item.price))
    setPrepTimeMinutes(String(item.prepTimeMinutes))
    setCalories(item.calories !== null ? String(item.calories) : '')
    setImageUrl(item.imageUrl ?? '')
    setTagsText(item.tags.join('، '))
    setIsAvailable(item.isAvailable)
    setIsFeatured(item.isFeatured)
    setShowForm(true)
    setFeedback(null)
    setErrorMsg(null)
  }

  const handleSaveItem = async (event: FormEvent) => {
    event.preventDefault()
    setFeedback(null)
    setErrorMsg(null)

    if (!categoryId) {
      setErrorMsg('يرجى اختيار فئة الصنف أولاً')
      return
    }
    const numericPrice = Number(price)
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setErrorMsg('يرجى إدخال سعر بيع صالح (0 أو أكبر)')
      return
    }
    const numericPrep = Number.parseInt(prepTimeMinutes, 10)
    if (Number.isNaN(numericPrep) || numericPrep < 1 || numericPrep > 240) {
      setErrorMsg('زمن التحضير يجب أن يكون بين 1 و 240 دقيقة')
      return
    }
    const parsedCalories =
      calories.trim() === '' ? null : Number.parseInt(calories, 10)
    if (
      parsedCalories !== null &&
      (Number.isNaN(parsedCalories) || parsedCalories < 0)
    ) {
      setErrorMsg('السعرات الحرارية يجب أن تكون رقماً صحيحاً غير سالب')
      return
    }

    setIsSubmitting(true)
    try {
      const payload = {
        categoryId,
        ...(sku.trim() ? { sku: sku.trim().toUpperCase() } : {}),
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim() || null,
        descriptionAr: descriptionAr.trim() || null,
        price: numericPrice,
        prepTimeMinutes: numericPrep,
        calories: parsedCalories,
        imageUrl: imageUrl.trim() || null,
        tags: splitTags(tagsText),
        isAvailable,
        isFeatured,
      }

      if (editingId) {
        const updated = await updateMenuItemApi(editingId, payload)
        setFeedback(`تم تحديث الصنف "${updated.nameAr}" بنجاح`)
      } else {
        const created = await createMenuItemApi(payload)
        setFeedback(`تم إنشاء الصنف "${created.nameAr}" برمز (${created.sku})`)
      }
      resetForm()
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ بيانات الصنف',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleToggleAvailability = async (item: StaffMenuItem) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      const updated = await toggleMenuItemAvailabilityApi(item.id, {
        isAvailable: !item.isAvailable,
        reason: item.isAvailable ? 'أرشفة / إيقاف إداري من لوحة القائمة' : null,
      })
      setPageData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((x) => (x.id === updated.id ? updated : x)),
            }
          : prev,
      )
      setFeedback(
        `تم ${updated.isAvailable ? 'إعادة تفعيل' : 'أرشفة وإيقاف'} الصنف "${updated.nameAr}"`,
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحديث توافر الصنف',
      )
    }
  }

  const handleImageFileSelect = async (
    item: StaffMenuItem,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setFeedback(null)
    setErrorMsg(null)
    setUploadingItemId(item.id)
    try {
      const updated = await uploadMenuItemImageApi(item.id, file)
      setPageData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((x) => (x.id === updated.id ? updated : x)),
            }
          : prev,
      )
      setFeedback(`تم رفع وتحديث صورة الصنف "${updated.nameAr}" بنجاح`)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر رفع صورة الصنف',
      )
    } finally {
      setUploadingItemId(null)
    }
  }

  const handleRemoveImage = async (item: StaffMenuItem) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      const updated = await removeMenuItemImageApi(item.id)
      setPageData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((x) => (x.id === updated.id ? updated : x)),
            }
          : prev,
      )
      setFeedback(`تمت إزالة صورة الصنف "${updated.nameAr}"`)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إزالة صورة الصنف',
      )
    }
  }

  const handleDeleteItem = async (item: StaffMenuItem) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      await deleteMenuItemApi(item.id)
      setFeedback(`تم حذف الصنف "${item.nameAr}" نهائياً`)
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حذف الصنف المحدد',
      )
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <MenuAdminSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>سجل أصناف الطعام والمشروبات</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {canManage
                ? 'إدارة كاملة للأصناف، الأسعار، الصور السحابية، حالة التوفر، والانتقال إلى محرر الوصفات (BOM).'
                : 'عرض تشغيلي لأصناف القائمة وحالة توافرها وزمن تحضيرها.'}
            </p>
          </div>
          {canManage && !showForm && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={openCreateForm}
            >
              + إضافة صنف جديد
            </button>
          )}
        </div>

        {feedback && (
          <div className="alert-banner alert-success" role="status">
            {feedback}
          </div>
        )}
        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {canManage && showForm && (
          <form
            className="form-stack"
            style={{
              padding: '1.15rem',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              marginBottom: '1.25rem',
              background: '#f8fafc',
            }}
            onSubmit={(e) => void handleSaveItem(e)}
          >
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              {editingId ? 'تعديل بيانات الصنف' : 'إضافة صنف جديد للقائمة'}
            </h2>

            {categories.length === 0 && (
              <div className="alert-banner alert-warning">
                لا توجد فئات قائمة بعد؛ يرجى{' '}
                <AppLink to="/menu/categories">إنشاء فئة طعام أولاً</AppLink>.
              </div>
            )}

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="itm-cat">الفئة *</label>
                <select
                  id="itm-cat"
                  className="field-select"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                >
                  <option value="">— اختر الفئة —</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameAr} {!c.isActive ? '(معطلة)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="itm-name-ar">اسم الصنف بالعربية *</label>
                <input
                  id="itm-name-ar"
                  type="text"
                  className="field-input"
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="itm-name-en">الاسم بالإنجليزية (اختياري)</label>
                <input
                  id="itm-name-en"
                  type="text"
                  className="field-input ltr-input"
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="itm-price">سعر البيع (ل.س) *</label>
                <input
                  id="itm-price"
                  type="number"
                  min="0"
                  step="0.01"
                  className="field-input ltr-input"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="itm-prep">زمن التحضير (بالدقائق 1-240) *</label>
                <input
                  id="itm-prep"
                  type="number"
                  min="1"
                  max="240"
                  className="field-input ltr-input"
                  value={prepTimeMinutes}
                  onChange={(e) => setPrepTimeMinutes(e.target.value)}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="itm-sku">رمز الصنف SKU (اختياري)</label>
                <input
                  id="itm-sku"
                  type="text"
                  className="field-input ltr-input"
                  placeholder="يُولّد تلقائياً إن تُرك فارغاً"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="itm-cal">السعرات الحرارية (اختياري)</label>
                <input
                  id="itm-cal"
                  type="number"
                  min="0"
                  className="field-input ltr-input"
                  value={calories}
                  onChange={(e) => setCalories(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="itm-tags">وسوم التصنيف (مفصولة بفاصلة)</label>
                <input
                  id="itm-tags"
                  type="text"
                  className="field-input"
                  placeholder="مثال: مشوي، حار، صحي"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="itm-img">رابط الصورة HTTPS (أو ارفع ملفاً من الجدول)</label>
                <input
                  id="itm-img"
                  type="url"
                  className="field-input ltr-input"
                  placeholder="https://..."
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="itm-desc">الوصف التفصيلي بالعربية</label>
              <textarea
                id="itm-desc"
                rows={2}
                className="field-textarea"
                value={descriptionAr}
                onChange={(e) => setDescriptionAr(e.target.value)}
              />
            </div>

            <div className="inline-controls">
              <label className="inline-controls">
                <input
                  type="checkbox"
                  checked={isAvailable}
                  onChange={(e) => setIsAvailable(e.target.checked)}
                />
                متاح للطلب حالياً
              </label>

              <label className="inline-controls" style={{ marginRight: '1rem' }}>
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                />
                صنف مميز / موصى به
              </label>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSubmitting || categories.length === 0}
              >
                {isSubmitting
                  ? 'جارٍ الحفظ…'
                  : editingId
                    ? 'حفظ تعديلات الصنف'
                    : 'إنشاء الصنف'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={resetForm}
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        <div className="filter-toolbar">
          <input
            type="search"
            className="field-input"
            placeholder="بحث بالاسم أو رمز SKU…"
            value={searchFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setSearchFilter(e.target.value)
            }}
          />

          <select
            aria-label="تصفية حسب الفئة"
            className="field-select"
            value={categoryFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setCategoryFilter(e.target.value)
            }}
          >
            <option value="">كل الفئات</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameAr}
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب التوفر"
            className="field-select"
            value={availabilityFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setAvailabilityFilter(e.target.value as 'all' | 'true' | 'false')
            }}
          >
            <option value="all">كل حالات التوفر</option>
            <option value="true">متاح فقط</option>
            <option value="false">مؤرشف / متوقف فقط</option>
          </select>

          <select
            aria-label="تصفية الأصناف المميزة"
            className="field-select"
            value={featuredFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setFeaturedFilter(e.target.value as 'all' | 'true')
            }}
          >
            <option value="all">المميزة والعادية</option>
            <option value="true">المميزة فقط</option>
          </select>
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل أصناف القائمة…</p>
        ) : !pageData || pageData.items.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد أصناف مطابقة</h3>
            <p>أضف أصنافاً جديدة أو عدّل مرشحات البحث أعلاه.</p>
          </div>
        ) : (
          <>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الصنف / SKU</th>
                    <th>الفئة</th>
                    <th>السعر والزمن</th>
                    {canManage && <th>التكلفة وهامش الربح (BOM)</th>}
                    <th>الحالة</th>
                    <th>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {pageData.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="inline-controls">
                          <strong>{item.nameAr}</strong>
                          {item.isFeatured && (
                            <span className="role-pill pill-brand">مميز</span>
                          )}
                        </div>
                        <div className="field-hint ltr-input">
                          <code>{item.sku}</code>
                          {item.nameEn ? ` • ${item.nameEn}` : ''}
                        </div>
                      </td>
                      <td>
                        {item.categoryNameAr}
                        {!item.categoryIsActive && (
                          <div className="field-hint">(الفئة معطلة)</div>
                        )}
                      </td>
                      <td>
                        <strong>{formatMoney(item.price)}</strong>
                        <div className="field-hint">
                          {item.prepTimeMinutes} دقيقة
                        </div>
                      </td>
                      {canManage && (
                        <td>
                          {item.financialSummary?.costCompleteness ===
                          'empty_recipe' ? (
                            <span className="role-pill pill-warning">
                              بلا وصفة (0 مكون)
                            </span>
                          ) : (
                            <div>
                              <div>
                                التكلفة:{' '}
                                <strong>
                                  {formatMoney(
                                    item.financialSummary?.estimatedCost ?? 0,
                                  )}
                                </strong>
                              </div>
                              <div className="field-hint">
                                الهامش:{' '}
                                {item.financialSummary
                                  ?.estimatedGrossMarginPct !== null &&
                                item.financialSummary
                                  ?.estimatedGrossMarginPct !== undefined
                                  ? `${item.financialSummary.estimatedGrossMarginPct.toFixed(1)}%`
                                  : '—'}
                                {item.financialSummary?.costCompleteness ===
                                  'incomplete_missing_costs' && ' (جزئي)'}
                              </div>
                            </div>
                          )}
                        </td>
                      )}
                      <td>
                        <span
                          className={`role-pill ${
                            item.isAvailable ? 'pill-success' : 'pill-danger'
                          }`}
                        >
                          {item.isAvailable ? 'متاح' : 'مؤرشف / متوقف'}
                        </span>
                        {!item.isAvailable && item.autoDisabledReason && (
                          <div className="field-hint">
                            {item.autoDisabledReason}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="inline-controls">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => setDetailItem(item)}
                          >
                            التفاصيل
                          </button>

                          {canViewRecipes && (
                            <AppLink
                              to={`/menu/items/${item.id}/recipe`}
                              className="btn btn-sm btn-primary"
                            >
                              {canManage
                                ? `الوصفة (${item.recipeComponentsCount})`
                                : 'عرض الوصفة'}
                            </AppLink>
                          )}

                          {canManage && (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={() => openEditForm(item)}
                              >
                                تعديل
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={() =>
                                  void handleToggleAvailability(item)
                                }
                              >
                                {item.isAvailable ? 'أرشفة' : 'تفعيل'}
                              </button>
                              <label
                                className="btn btn-sm btn-outline"
                                style={{ margin: 0 }}
                              >
                                {uploadingItemId === item.id
                                  ? 'جارٍ الرفع…'
                                  : 'صورة'}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  style={{ display: 'none' }}
                                  disabled={uploadingItemId === item.id}
                                  onChange={(e) =>
                                    void handleImageFileSelect(item, e)
                                  }
                                />
                              </label>
                              {item.imageUrl && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  onClick={() => void handleRemoveImage(item)}
                                >
                                  حذف الصورة
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-danger-outline"
                                onClick={() => void handleDeleteItem(item)}
                              >
                                حذف
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pageData.totalPages > 1 && (
              <div className="pagination-bar">
                <span>
                  صفحة <strong>{pageData.page}</strong> من{' '}
                  <strong>{pageData.totalPages}</strong> (إجمالي{' '}
                  {pageData.total} صنف)
                </span>
                <div className="inline-controls">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    disabled={pageData.page <= 1}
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
                    disabled={pageData.page >= pageData.totalPages}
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

      {detailItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setDetailItem(null)}
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="surface-header">
              <div>
                <h2 style={{ margin: 0 }}>{detailItem.nameAr}</h2>
                <div className="field-hint ltr-input">
                  <code>{detailItem.sku}</code>
                  {detailItem.nameEn ? ` • ${detailItem.nameEn}` : ''}
                </div>
              </div>
              <span className="dish-price">
                {formatMoney(detailItem.price)}
              </span>
            </div>

            {detailItem.imageUrl && (
              <img
                src={detailItem.imageUrl}
                alt={detailItem.nameAr}
                style={{
                  width: '100%',
                  maxHeight: '220px',
                  objectFit: 'cover',
                  borderRadius: '10px',
                  marginBottom: '0.9rem',
                }}
              />
            )}

            <p>{detailItem.descriptionAr || 'لا يوجد وصف مسجل لهذا الصنف.'}</p>

            <div className="inline-controls" style={{ marginBottom: '0.85rem' }}>
              <span className="role-pill pill-brand">
                الفئة: {detailItem.categoryNameAr}
              </span>
              <span className="role-pill pill-neutral">
                التحضير: {detailItem.prepTimeMinutes} دقيقة
              </span>
              <span
                className={`role-pill ${
                  detailItem.isAvailable ? 'pill-success' : 'pill-danger'
                }`}
              >
                {detailItem.isAvailable ? 'متاح' : 'متوقف / مؤرشف'}
              </span>
              <span className="role-pill pill-neutral">
                مكونات الوصفة: {detailItem.recipeComponentsCount}
              </span>
            </div>

            {detailItem.autoDisabledReason && (
              <div className="alert-banner alert-warning">
                سبب الإيقاف: {detailItem.autoDisabledReason}
              </div>
            )}

            <div className="form-actions">
              {canViewRecipes && (
                <AppLink
                  to={`/menu/items/${detailItem.id}/recipe`}
                  className="btn btn-primary"
                >
                  فتح تفاصيل الوصفة (BOM)
                </AppLink>
              )}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setDetailItem(null)}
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
