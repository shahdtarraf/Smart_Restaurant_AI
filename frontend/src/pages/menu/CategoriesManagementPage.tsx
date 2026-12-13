import { useEffect, useState, type FormEvent } from 'react'
import MenuAdminSubnav from '../../components/MenuAdminSubnav'
import { ApiError } from '../../services/api'
import {
  createMenuCategoryApi,
  deleteMenuCategoryApi,
  fetchMenuCategoriesApi,
  updateMenuCategoryApi,
} from '../../services/menuService'
import type { MenuCategory } from '../../types/menu'

export default function CategoriesManagementPage() {
  const [categories, setCategories] = useState<MenuCategory[]>([])
  const [searchFilter, setSearchFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState<'all' | 'true' | 'false'>('all')
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // نموذج الإضافة / التعديل
  const [editingId, setEditingId] = useState<string | null>(null)
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [slug, setSlug] = useState('')
  const [descriptionAr, setDescriptionAr] = useState('')
  const [displayOrder, setDisplayOrder] = useState('0')
  const [isActive, setIsActive] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // نافذة الحذف الآمن وإعادة إسناد الأصناف التابعة
  const [deleteTarget, setDeleteTarget] = useState<MenuCategory | null>(null)
  const [reassignTargetId, setReassignTargetId] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)

  const triggerReload = () => {
    setIsLoading(true)
    setRefreshTick((t) => t + 1)
  }

  useEffect(() => {
    let cancelled = false

    const loadCategories = async () => {
      try {
        const list = await fetchMenuCategoriesApi({
          search: searchFilter.trim() || undefined,
          isActive:
            activeFilter === 'all' ? undefined : activeFilter === 'true',
        })
        if (!cancelled) {
          setCategories(list)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل فئات القائمة',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadCategories()
    return () => {
      cancelled = true
    }
  }, [searchFilter, activeFilter, refreshTick])

  const resetForm = () => {
    setEditingId(null)
    setNameAr('')
    setNameEn('')
    setSlug('')
    setDescriptionAr('')
    setDisplayOrder('0')
    setIsActive(true)
  }

  const startEdit = (cat: MenuCategory) => {
    setEditingId(cat.id)
    setNameAr(cat.nameAr)
    setNameEn(cat.nameEn ?? '')
    setSlug(cat.slug)
    setDescriptionAr(cat.descriptionAr ?? '')
    setDisplayOrder(String(cat.displayOrder))
    setIsActive(cat.isActive)
    setFeedback(null)
    setErrorMsg(null)
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    setFeedback(null)
    setErrorMsg(null)

    if (nameAr.trim().length < 2) {
      setErrorMsg('يرجى إدخال اسم الفئة بالعربية (حرفين على الأقل)')
      return
    }

    const parsedOrder = Number.parseInt(displayOrder, 10)
    if (Number.isNaN(parsedOrder) || parsedOrder < 0) {
      setErrorMsg('يجب أن يكون ترتيب العرض رقماً صحيحاً غير سالب')
      return
    }

    setIsSubmitting(true)
    try {
      const payload = {
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim() || null,
        ...(slug.trim() ? { slug: slug.trim().toLowerCase() } : {}),
        descriptionAr: descriptionAr.trim() || null,
        displayOrder: parsedOrder,
        isActive,
      }

      if (editingId) {
        const updated = await updateMenuCategoryApi(editingId, payload)
        setFeedback(`تم تحديث فئة "${updated.nameAr}" بنجاح`)
      } else {
        const created = await createMenuCategoryApi(payload)
        setFeedback(`تم إنشاء فئة "${created.nameAr}" بنجاح`)
      }
      resetForm()
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ بيانات الفئة',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleQuickToggle = async (cat: MenuCategory) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      const updated = await updateMenuCategoryApi(cat.id, {
        isActive: !cat.isActive,
      })
      setCategories((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      )
      setFeedback(
        `تم ${updated.isActive ? 'تفعيل' : 'تعطيل'} فئة "${updated.nameAr}"`,
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تغيير حالة الفئة',
      )
    }
  }

  const confirmDeleteCategory = async () => {
    if (!deleteTarget) return
    setFeedback(null)
    setErrorMsg(null)
    setIsDeleting(true)

    try {
      const res = await deleteMenuCategoryApi(
        deleteTarget.id,
        reassignTargetId || undefined,
      )
      setFeedback(
        res.reassignedItemsCount > 0
          ? `تم نقل (${res.reassignedItemsCount}) صنف وحذف الفئة "${deleteTarget.nameAr}" بأمان`
          : `تم حذف الفئة "${deleteTarget.nameAr}" بنجاح`,
      )
      setDeleteTarget(null)
      setReassignTargetId('')
      if (editingId === deleteTarget.id) resetForm()
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حذف الفئة المحددة',
      )
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <MenuAdminSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{editingId ? 'تعديل فئة قائمة' : 'إضافة فئة قائمة جديدة'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              تتحكم الفئات بترتيب ظهور الأقسام للزبائن؛ تعطيل الفئة يخفي جميع أصنافها تلقائياً عن الزبائن.
            </p>
          </div>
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

        <form className="form-stack" onSubmit={(e) => void handleSave(e)}>
          <div className="form-grid-3">
            <div className="field-group">
              <label htmlFor="cat-name-ar">اسم الفئة بالعربية *</label>
              <input
                id="cat-name-ar"
                type="text"
                className="field-input"
                placeholder="مثال: المشويات الشرقية"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="cat-name-en">الاسم بالإنجليزية (اختياري)</label>
              <input
                id="cat-name-en"
                type="text"
                className="field-input ltr-input"
                placeholder="Oriental Grills"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="cat-slug">المعرّف النصي Slug (اختياري)</label>
              <input
                id="cat-slug"
                type="text"
                className="field-input ltr-input"
                placeholder="يُولّد تلقائياً إن تُرك فارغاً"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="cat-desc">وصف الفئة (اختياري)</label>
              <input
                id="cat-desc"
                type="text"
                className="field-input"
                placeholder="وصف موجز يظهر في القائمة"
                value={descriptionAr}
                onChange={(e) => setDescriptionAr(e.target.value)}
              />
            </div>

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="cat-order">ترتيب العرض</label>
                <input
                  id="cat-order"
                  type="number"
                  min="0"
                  className="field-input ltr-input"
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                />
              </div>

              <div
                className="field-group"
                style={{ justifyContent: 'flex-end', paddingBottom: '0.4rem' }}
              >
                <label className="inline-controls">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                  />
                  فئة نشطة وظاهرة للزبائن
                </label>
              </div>
            </div>
          </div>

          <div className="form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? 'جارٍ الحفظ…'
                : editingId
                  ? 'حفظ تعديلات الفئة'
                  : 'إضافة الفئة'}
            </button>
            {editingId && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={resetForm}
              >
                إلغاء التعديل
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="surface-card">
        <div className="surface-header">
          <h2>سجل فئات القائمة ({categories.length})</h2>
          <div className="inline-controls">
            <input
              type="search"
              className="field-input"
              style={{ width: '210px' }}
              placeholder="بحث في الفئات…"
              value={searchFilter}
              onChange={(e) => {
                setIsLoading(true)
                setSearchFilter(e.target.value)
              }}
            />
            <select
              aria-label="تصفية الفئات حسب الحالة"
              className="field-select"
              style={{ width: 'auto' }}
              value={activeFilter}
              onChange={(e) => {
                setIsLoading(true)
                setActiveFilter(e.target.value as 'all' | 'true' | 'false')
              }}
            >
              <option value="all">كل الحالات</option>
              <option value="true">نشطة فقط</option>
              <option value="false">معطلة فقط</option>
            </select>
          </div>
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل الفئات…</p>
        ) : categories.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد فئات مسجلة بعد</h3>
            <p>أضف فئتك الأولى من النموذج أعلاه للبدء بإدراج أصناف القائمة.</p>
          </div>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الترتيب</th>
                  <th>الاسم العربي / الإنجليزي</th>
                  <th>Slug</th>
                  <th>الأصناف المرتبطة</th>
                  <th>الحالة</th>
                  <th>الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((cat) => (
                  <tr key={cat.id}>
                    <td>{cat.displayOrder}</td>
                    <td>
                      <strong>{cat.nameAr}</strong>
                      {cat.nameEn && (
                        <div className="field-hint ltr-input">{cat.nameEn}</div>
                      )}
                      {cat.descriptionAr && (
                        <div className="field-hint">{cat.descriptionAr}</div>
                      )}
                    </td>
                    <td className="ltr-input">
                      <code>{cat.slug}</code>
                    </td>
                    <td>
                      {cat.itemsCount} صنف ({cat.activeItemsCount} متاح)
                    </td>
                    <td>
                      <span
                        className={`role-pill ${
                          cat.isActive ? 'pill-success' : 'pill-warning'
                        }`}
                      >
                        {cat.isActive ? 'نشطة' : 'معطلة'}
                      </span>
                    </td>
                    <td>
                      <div className="inline-controls">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => startEdit(cat)}
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => void handleQuickToggle(cat)}
                        >
                          {cat.isActive ? 'تعطيل' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-outline"
                          onClick={() => {
                            setDeleteTarget(cat)
                            setReassignTargetId('')
                          }}
                        >
                          حذف
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleteTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setDeleteTarget(null)}
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <h2>حذف الفئة: {deleteTarget.nameAr}</h2>
            {deleteTarget.itemsCount > 0 ? (
              <>
                <div className="alert-banner alert-warning">
                  تحتوي هذه الفئة على <strong>{deleteTarget.itemsCount}</strong>{' '}
                  صنف مرتبط بها. لحماية سلامة البيانات، اختر فئة بديلة لنقل الأصناف
                  إليها ذرياً قبل الحذف، أو ألغِ العملية.
                </div>
                <div className="field-group" style={{ marginBottom: '1rem' }}>
                  <label htmlFor="reassign-select">
                    نقل الأصناف المرتبطة إلى الفئة البديلة:
                  </label>
                  <select
                    id="reassign-select"
                    className="field-select"
                    value={reassignTargetId}
                    onChange={(e) => setReassignTargetId(e.target.value)}
                  >
                    <option value="">— اختر فئة بديلة لإتمام الحذف الآمن —</option>
                    {categories
                      .filter((c) => c.id !== deleteTarget.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameAr}
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <p>
                لا توجد أصناف مرتبطة بهذه الفئة. هل أنت متأكد من حذفها نهائياً؟
              </p>
            )}

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={
                  isDeleting ||
                  (deleteTarget.itemsCount > 0 && !reassignTargetId)
                }
                onClick={() => void confirmDeleteCategory()}
              >
                {isDeleting ? 'جارٍ الحذف…' : 'تأكيد الحذف الآمن'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setDeleteTarget(null)}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
