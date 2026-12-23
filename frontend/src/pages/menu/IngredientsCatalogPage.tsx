import { useEffect, useState, type FormEvent } from 'react'
import { formatMoney } from '../../utils/format'
import MenuAdminSubnav from '../../components/MenuAdminSubnav'
import { useAuth } from '../../context/useAuth'
import { ApiError } from '../../services/api'
import {
  createIngredientApi,
  deleteIngredientApi,
  fetchIngredientsApi,
  updateIngredientApi,
} from '../../services/menuService'
import {
  MEASUREMENT_UNIT_LABELS_AR,
  MEASUREMENT_UNITS,
  STORAGE_CATEGORY_LABELS_AR,
  type IngredientItem,
  type MeasurementUnit,
  type PaginatedResult,
} from '../../types/menu'

export default function IngredientsCatalogPage() {
  const { user } = useAuth()
  const canManage = user?.role === 'manager' || user?.role === 'owner'

  const [pageData, setPageData] =
    useState<PaginatedResult<IngredientItem> | null>(null)
  const [searchFilter, setSearchFilter] = useState('')
  const [unitFilter, setUnitFilter] = useState<MeasurementUnit | ''>('')
  const [activeFilter, setActiveFilter] = useState<'all' | 'true' | 'false'>(
    'all',
  )
  const [page, setPage] = useState(1)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // نموذج إضافة / تعديل مكون
  const [editingId, setEditingId] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [unit, setUnit] = useState<MeasurementUnit>('kg')
  const [unitCost, setUnitCost] = useState('0')
  const [storageCategory, setStorageCategory] = useState('dry')
  const [allergenInfo, setAllergenInfo] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [shelfLifeDays, setShelfLifeDays] = useState('')
  const [isPerishable, setIsPerishable] = useState(true)
  const [isActive, setIsActive] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const triggerReload = () => {
    setIsLoading(true)
    setRefreshTick((t) => t + 1)
  }

  useEffect(() => {
    let cancelled = false

    const loadIngredients = async () => {
      try {
        const res = await fetchIngredientsApi({
          search: searchFilter.trim() || undefined,
          unit: unitFilter || undefined,
          isActive:
            activeFilter === 'all' ? undefined : activeFilter === 'true',
          page,
          pageSize: 12,
        })
        if (!cancelled) {
          setPageData(res)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل دليل المواد الأولية',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadIngredients()
    return () => {
      cancelled = true
    }
  }, [searchFilter, unitFilter, activeFilter, page, refreshTick])

  const resetForm = () => {
    setEditingId(null)
    setCode('')
    setNameAr('')
    setNameEn('')
    setUnit('kg')
    setUnitCost('0')
    setStorageCategory('dry')
    setAllergenInfo('')
    setSupplierName('')
    setShelfLifeDays('')
    setIsPerishable(true)
    setIsActive(true)
  }

  const startEdit = (ing: IngredientItem) => {
    setEditingId(ing.id)
    setCode(ing.code)
    setNameAr(ing.nameAr)
    setNameEn(ing.nameEn ?? '')
    setUnit(ing.unit)
    setUnitCost(String(ing.unitCost))
    setStorageCategory(ing.storageCategory)
    setAllergenInfo(ing.allergenInfo ?? '')
    setSupplierName(ing.supplierName ?? '')
    setShelfLifeDays(
      ing.shelfLifeDays !== null ? String(ing.shelfLifeDays) : '',
    )
    setIsPerishable(ing.isPerishable)
    setIsActive(ing.isActive)
    setFeedback(null)
    setErrorMsg(null)
  }

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    setFeedback(null)
    setErrorMsg(null)

    if (nameAr.trim().length < 2) {
      setErrorMsg('يرجى إدخال اسم المكون بالعربية (حرفين على الأقل)')
      return
    }
    const parsedCost = Number(unitCost)
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setErrorMsg('تكلفة الوحدة يجب أن تكون رقماً غير سالب')
      return
    }
    const parsedShelf =
      shelfLifeDays.trim() === '' ? null : Number.parseInt(shelfLifeDays, 10)
    if (parsedShelf !== null && (Number.isNaN(parsedShelf) || parsedShelf < 1)) {
      setErrorMsg('مدة الصلاحية بالأيام يجب أن تكون 1 أو أكبر')
      return
    }

    setIsSubmitting(true)
    try {
      const payload = {
        ...(code.trim() ? { code: code.trim().toUpperCase() } : {}),
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim() || null,
        unit,
        unitCost: parsedCost,
        storageCategory,
        allergenInfo: allergenInfo.trim() || null,
        supplierName: supplierName.trim() || null,
        shelfLifeDays: parsedShelf,
        isPerishable,
        isActive,
      }

      if (editingId) {
        const updated = await updateIngredientApi(editingId, payload)
        setFeedback(`تم تحديث المكون "${updated.nameAr}" بنجاح`)
      } else {
        const created = await createIngredientApi(payload)
        setFeedback(`تمت إضافة المكون "${created.nameAr}" برمز (${created.code})`)
      }
      resetForm()
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ بيانات المكون',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleToggleActive = async (ing: IngredientItem) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      const updated = await updateIngredientApi(ing.id, {
        isActive: !ing.isActive,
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
        `تم ${updated.isActive ? 'تفعيل' : 'تعطيل'} المكون "${updated.nameAr}"`,
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة المكون',
      )
    }
  }

  const handleDelete = async (ing: IngredientItem) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      await deleteIngredientApi(ing.id)
      setFeedback(`تم حذف المكون "${ing.nameAr}" من الدليل`)
      if (editingId === ing.id) resetForm()
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حذف المكون المحدد',
      )
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <MenuAdminSubnav />

      {canManage && (
        <section className="surface-card">
          <div className="surface-header">
            <div>
              <h1>
                {editingId
                  ? 'تعديل بيانات مكون أولي'
                  : 'إضافة مكون جديد لدليل المواد الأولية'}
              </h1>
              <p className="muted-text" style={{ marginBottom: 0 }}>
                تُستخدم تكلفة الوحدة المعيارية ووحدة القياس هنا لحساب تكلفة تحضير الوصفات وهامش الربح الإجمالي حتمياً.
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
                <label htmlFor="ing-name-ar">اسم المكون بالعربية *</label>
                <input
                  id="ing-name-ar"
                  type="text"
                  className="field-input"
                  placeholder="مثال: لحم غنم طازج"
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="ing-name-en">الاسم بالإنجليزية (اختياري)</label>
                <input
                  id="ing-name-en"
                  type="text"
                  className="field-input ltr-input"
                  placeholder="Fresh Lamb Meat"
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="ing-code">رمز المكون Code (اختياري)</label>
                <input
                  id="ing-code"
                  type="text"
                  className="field-input ltr-input"
                  placeholder="يُولّد تلقائياً إن تُرك فارغاً"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="ing-unit">وحدة القياس *</label>
                <select
                  id="ing-unit"
                  className="field-select"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as MeasurementUnit)}
                >
                  {MEASUREMENT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {MEASUREMENT_UNIT_LABELS_AR[u]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="ing-cost">التكلفة المعيارية للوحدة (ل.س)</label>
                <input
                  id="ing-cost"
                  type="number"
                  min="0"
                  step="0.01"
                  className="field-input ltr-input"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="ing-storage">فئة التخزين</label>
                <select
                  id="ing-storage"
                  className="field-select"
                  value={storageCategory}
                  onChange={(e) => setStorageCategory(e.target.value)}
                >
                  {Object.entries(STORAGE_CATEGORY_LABELS_AR).map(
                    ([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="ing-supplier">المورّد المعتمد (اختياري)</label>
                <input
                  id="ing-supplier"
                  type="text"
                  className="field-input"
                  placeholder="اسم شركة التوريد"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="ing-allergen">
                  وصف الحساسية / ملاحظات المادة (اختياري)
                </label>
                <input
                  id="ing-allergen"
                  type="text"
                  className="field-input"
                  placeholder="مثال: ألبان، غلوتين، مكسرات"
                  value={allergenInfo}
                  onChange={(e) => setAllergenInfo(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="ing-shelf">مدة الصلاحية بالأيام (اختياري)</label>
                <input
                  id="ing-shelf"
                  type="number"
                  min="1"
                  className="field-input ltr-input"
                  value={shelfLifeDays}
                  onChange={(e) => setShelfLifeDays(e.target.value)}
                />
              </div>
            </div>

            <div className="inline-controls">
              <label className="inline-controls">
                <input
                  type="checkbox"
                  checked={isPerishable}
                  onChange={(e) => setIsPerishable(e.target.checked)}
                />
                مادة قابلة للتلف السريع
              </label>

              <label className="inline-controls" style={{ marginRight: '1rem' }}>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                مكون نشط ومتاح للربط بالوصفات
              </label>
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
                    ? 'حفظ تعديلات المكون'
                    : 'إضافة المكون للدليل'}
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
      )}

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h2>
              دليل المواد الأولية والمكونات ({pageData?.total ?? 0})
            </h2>
            {!canManage && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                وضع القراءة لمسؤول المخزون — تعريفات المواد ووحدات القياس والموردين.
              </p>
            )}
          </div>
        </div>

        {!canManage && errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="filter-toolbar">
          <input
            type="search"
            className="field-input"
            placeholder="بحث بالاسم أو الرمز أو المورّد…"
            value={searchFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setSearchFilter(e.target.value)
            }}
          />

          <select
            aria-label="تصفية حسب وحدة القياس"
            className="field-select"
            value={unitFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setUnitFilter(e.target.value as MeasurementUnit | '')
            }}
          >
            <option value="">كل وحدات القياس</option>
            {MEASUREMENT_UNITS.map((u) => (
              <option key={u} value={u}>
                {MEASUREMENT_UNIT_LABELS_AR[u]}
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب حالة المكون"
            className="field-select"
            value={activeFilter}
            onChange={(e) => {
              setIsLoading(true)
              setPage(1)
              setActiveFilter(e.target.value as 'all' | 'true' | 'false')
            }}
          >
            <option value="all">كل الحالات</option>
            <option value="true">نشط فقط</option>
            <option value="false">غير نشط فقط</option>
          </select>
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل دليل المكونات…</p>
        ) : !pageData || pageData.items.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد مكونات مسجلة</h3>
            <p>أضف المواد الأولية لربطها بوصفات الأصناف وحساب التكاليف.</p>
          </div>
        ) : (
          <>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>المكون / الرمز</th>
                    <th>وحدة القياس</th>
                    <th>التكلفة المعيارية</th>
                    <th>المورّد والحساسية</th>
                    <th>الوصفات المرتبطة</th>
                    <th>الحالة</th>
                    {canManage && <th>الإجراءات</th>}
                  </tr>
                </thead>
                <tbody>
                  {pageData.items.map((ing) => (
                    <tr key={ing.id}>
                      <td>
                        <strong>{ing.nameAr}</strong>
                        <div className="field-hint ltr-input">
                          <code>{ing.code}</code>
                          {ing.nameEn ? ` • ${ing.nameEn}` : ''}
                        </div>
                      </td>
                      <td>{ing.unitLabelAr}</td>
                      <td>
                        {ing.unitCost > 0 ? (
                          <strong>{formatMoney(ing.unitCost)}</strong>
                        ) : (
                          <span className="role-pill pill-warning">
                            غير محددة (0.00)
                          </span>
                        )}
                      </td>
                      <td>
                        <div>{ing.supplierName || '—'}</div>
                        {ing.allergenInfo && (
                          <span className="allergen-chip">
                            حساسية: {ing.allergenInfo}
                          </span>
                        )}
                      </td>
                      <td>{ing.usedInRecipesCount} وصفة</td>
                      <td>
                        <span
                          className={`role-pill ${
                            ing.isActive ? 'pill-success' : 'pill-neutral'
                          }`}
                        >
                          {ing.isActive ? 'نشط' : 'غير نشط'}
                        </span>
                      </td>
                      {canManage && (
                        <td>
                          <div className="inline-controls">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => startEdit(ing)}
                            >
                              تعديل
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => void handleToggleActive(ing)}
                            >
                              {ing.isActive ? 'تعطيل' : 'تفعيل'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger-outline"
                              onClick={() => void handleDelete(ing)}
                            >
                              حذف
                            </button>
                          </div>
                        </td>
                      )}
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
                  {pageData.total} مكون)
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
    </div>
  )
}
