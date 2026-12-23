import { useEffect, useState, type FormEvent } from 'react'
import { formatMoney, formatQty } from '../../utils/format'
import MenuAdminSubnav from '../../components/MenuAdminSubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  addRecipeComponentApi,
  fetchIngredientsApi,
  fetchMenuItemRecipeApi,
  removeRecipeComponentApi,
  replaceMenuItemRecipeApi,
} from '../../services/menuService'
import { fetchBomAvailabilityApi } from '../../services/inventoryService'
import {
  type MenuBomAvailabilityItem,
  STOCK_STATUS_LABELS_AR,
} from '../../types/inventory'
import type {
  IngredientItem,
  RecipeResponse,
} from '../../types/menu'

interface DraftBomRow {
  ingredientId: string
  quantityRequired: string
  wasteFactorPct: string
  isOptional: boolean
}

export default function RecipeBomPage({ menuItemId }: { menuItemId: string }) {
  const { user } = useAuth()
  const canEditRecipe = user?.role === 'manager' || user?.role === 'owner'

  const [recipe, setRecipe] = useState<RecipeResponse | null>(null)
  const [bomAvailability, setBomAvailability] =
    useState<MenuBomAvailabilityItem | null>(null)
  const [catalogIngredients, setCatalogIngredients] = useState<IngredientItem[]>(
    [],
  )
  const [draftRows, setDraftRows] = useState<DraftBomRow[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // نموذج إضافة مكون جديد للوصفة
  const [newIngredientId, setNewIngredientId] = useState('')
  const [newQty, setNewQty] = useState('')
  const [newWaste, setNewWaste] = useState('0')
  const [newOptional, setNewOptional] = useState(false)

  const syncDraftFromRecipe = (loaded: RecipeResponse) => {
    setDraftRows(
      loaded.components.map((c) => ({
        ingredientId: c.ingredientId,
        quantityRequired: String(c.quantityRequired),
        wasteFactorPct: String(c.wasteFactorPct),
        isOptional: c.isOptional,
      })),
    )
  }

  const refreshBomAvailability = async () => {
    try {
      const list = await fetchBomAvailabilityApi()
      setBomAvailability(list.find((b) => b.menuItemId === menuItemId) ?? null)
    } catch {
      // لا نُفشل صفحة الوصفة إذا تعذر جلب التوفر الحي
    }
  }

  useEffect(() => {
    let cancelled = false

    const loadData = async () => {
      try {
        const [loadedRecipe, ingRes, bomRes] = await Promise.all([
          fetchMenuItemRecipeApi(menuItemId),
          canEditRecipe
            ? fetchIngredientsApi({ isActive: true, page: 1, pageSize: 100 })
            : Promise.resolve(null),
          fetchBomAvailabilityApi().catch(() => null),
        ])
        if (cancelled) return
        setRecipe(loadedRecipe)
        syncDraftFromRecipe(loadedRecipe)
        if (ingRes) {
          setCatalogIngredients(ingRes.items)
        }
        if (bomRes) {
          setBomAvailability(
            bomRes.find((b) => b.menuItemId === menuItemId) ?? null,
          )
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بيانات الوصفة المعيارية',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadData()
    return () => {
      cancelled = true
    }
  }, [menuItemId, canEditRecipe])

  const existingIngredientIds = new Set(
    recipe?.components.map((c) => c.ingredientId) ?? [],
  )
  const availableToAdd = catalogIngredients.filter(
    (ing) => !existingIngredientIds.has(ing.id),
  )

  const handleAddComponent = async (event: FormEvent) => {
    event.preventDefault()
    setFeedback(null)
    setErrorMsg(null)

    if (!newIngredientId) {
      setErrorMsg('يرجى اختيار المكون المراد إضافته للوصفة')
      return
    }
    const parsedQty = Number(newQty)
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setErrorMsg('الكمية المطلوبة يجب أن تكون أكبر من الصفر')
      return
    }
    const parsedWaste = Number(newWaste)
    if (
      !Number.isFinite(parsedWaste) ||
      parsedWaste < 0 ||
      parsedWaste >= 100
    ) {
      setErrorMsg('نسبة الهدر التحضيري يجب أن تكون بين 0 و 99.99%')
      return
    }

    setIsSaving(true)
    try {
      const updated = await addRecipeComponentApi(menuItemId, {
        ingredientId: newIngredientId,
        quantityRequired: parsedQty,
        wasteFactorPct: parsedWaste,
        isOptional: newOptional,
      })
      setRecipe(updated)
      syncDraftFromRecipe(updated)
      setNewIngredientId('')
      setNewQty('')
      setNewWaste('0')
      setNewOptional(false)
      setFeedback('تمت إضافة المكون إلى الوصفة وإعادة حساب التكلفة والهامش حتمياً')
      void refreshBomAvailability()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إضافة المكون للوصفة',
      )
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveAllChanges = async () => {
    setFeedback(null)
    setErrorMsg(null)

    const payloadComponents: Array<{
      ingredientId: string
      quantityRequired: number
      wasteFactorPct: number
      isOptional: boolean
    }> = []

    for (const row of draftRows) {
      const q = Number(row.quantityRequired)
      const w = Number(row.wasteFactorPct)
      if (!Number.isFinite(q) || q <= 0) {
        setErrorMsg('جميع كميات المكونات في الوصفة يجب أن تكون أكبر من الصفر')
        return
      }
      if (!Number.isFinite(w) || w < 0 || w >= 100) {
        setErrorMsg('نسبة الهدر لكل مكون يجب أن تكون بين 0 و 99.99%')
        return
      }
      payloadComponents.push({
        ingredientId: row.ingredientId,
        quantityRequired: q,
        wasteFactorPct: w,
        isOptional: row.isOptional,
      })
    }

    setIsSaving(true)
    try {
      const updated = await replaceMenuItemRecipeApi(
        menuItemId,
        payloadComponents,
      )
      setRecipe(updated)
      syncDraftFromRecipe(updated)
      setFeedback(
        'تم حفظ الوصفة المعيارية ذرياً (Database Transaction) وتحديث حسابات التكلفة والربحية',
      )
      void refreshBomAvailability()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ تعديلات الوصفة',
      )
    } finally {
      setIsSaving(false)
    }
  }

  const handleRemoveComponent = async (ingredientId: string) => {
    setFeedback(null)
    setErrorMsg(null)
    setIsSaving(true)
    try {
      const updated = await removeRecipeComponentApi(menuItemId, ingredientId)
      setRecipe(updated)
      syncDraftFromRecipe(updated)
      setFeedback('تم حذف المكون من الوصفة وإعادة احتساب التكلفة')
      void refreshBomAvailability()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إزالة المكون من الوصفة',
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <MenuAdminSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>
              {recipe
                ? `الوصفة المعيارية (BOM): ${recipe.menuItemNameAr}`
                : 'تفاصيل ومحرر الوصفة المعيارية'}
            </h1>
            {recipe && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                رمز الصنف: <code>{recipe.menuItemSku}</code> • زمن التحضير:{' '}
                <strong>{recipe.prepTimeMinutes} دقيقة</strong> • الحالة:{' '}
                <strong>{recipe.isAvailable ? 'متاح' : 'مؤرشف/متوقف'}</strong>
              </p>
            )}
          </div>
          <AppLink to="/menu/items" className="btn btn-sm btn-outline">
            العودة إلى قائمة الأصناف
          </AppLink>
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

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل مكونات الوصفة وحساباتها…</p>
        ) : (
          recipe && (
            <>
              {bomAvailability && bomAvailability.hasRecipe && (
                <div
                  className={`alert-banner ${
                    !bomAvailability.canPrepareAtLeastOne
                      ? 'alert-error'
                      : bomAvailability.lowStockIngredients.length > 0
                        ? 'alert-warning'
                        : 'alert-success'
                  }`}
                  style={{ marginBottom: '1rem' }}
                >
                  <div>
                    <strong>
                      التوفر الحي في المخزون (BOM):{' '}
                      {bomAvailability.theoreticalPreparablePortions !== null
                        ? `${bomAvailability.theoreticalPreparablePortions} حصة قابلة للتحضير نظرياً`
                        : 'بلا مكونات إلزامية'}
                    </strong>
                    {bomAvailability.limitingIngredient && (
                      <span>
                        {' '}
                        • المكون المُقيِّد:{' '}
                        <strong>
                          {bomAvailability.limitingIngredient.nameAr}
                        </strong>{' '}
                        (متاح {formatQty(bomAvailability.limitingIngredient.availableQty, bomAvailability.limitingIngredient.unit)} / يلزم{' '}
                        {bomAvailability.limitingIngredient.requiredPerPortion}{' '}
                        {bomAvailability.limitingIngredient.unit} للحصة)
                      </span>
                    )}
                  </div>
                  {bomAvailability.lowStockIngredients.length > 0 && (
                    <div style={{ marginTop: '0.35rem' }}>
                      مكونات منخفضة أو حرجة أو نافدة:{' '}
                      {bomAvailability.lowStockIngredients
                        .map(
                          (l) =>
                            `${l.nameAr} (${STOCK_STATUS_LABELS_AR[l.stockStatus]} — ${l.availableQty} ${l.unit})`,
                        )
                        .join('، ')}
                    </div>
                  )}
                </div>
              )}

              {recipe.viewMode === 'financial' && (
                <>
                  <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
                    <div className="kpi-card">
                      <span className="kpi-label">سعر البيع المعتمد</span>
                      <span className="kpi-value">
                        {formatMoney(recipe.sellingPrice)}
                      </span>
                    </div>

                    <div className="kpi-card">
                      <span className="kpi-label">
                        التكلفة التقديرية للتحضير
                      </span>
                      <span className="kpi-value">
                        {formatMoney(recipe.totalEstimatedCost)}
                      </span>
                      <span className="kpi-sub">
                        {recipe.costCompleteness === 'complete'
                          ? 'تقدير مكتمل لجميع المكونات'
                          : recipe.costCompleteness ===
                              'incomplete_missing_costs'
                            ? 'تقدير جزئي (مكونات بتكلفة 0.00)'
                            : 'وصفة فارغة'}
                      </span>
                    </div>

                    <div className="kpi-card">
                      <span className="kpi-label">الربح الإجمالي التقديري</span>
                      <span className="kpi-value">
                        {recipe.estimatedGrossProfit !== null
                          ? `${formatMoney(recipe.estimatedGrossProfit)}`
                          : '—'}
                      </span>
                    </div>

                    <div className="kpi-card">
                      <span className="kpi-label">هامش الربح الإجمالي</span>
                      <span className="kpi-value">
                        {recipe.estimatedGrossMarginPct !== null
                          ? `${recipe.estimatedGrossMarginPct.toFixed(2)}%`
                          : '—'}
                      </span>
                      <span className="kpi-sub">
                        حساب حتمي خادمي (غير مولّد بالذكاء الاصطناعي)
                      </span>
                    </div>
                  </div>

                  {recipe.missingCostIngredients.length > 0 && (
                    <div className="alert-banner alert-warning">
                      <strong>تنبيه مكونات بلا تكلفة وحدة محددة:</strong>{' '}
                      {recipe.missingCostIngredients
                        .map((m) => `${m.nameAr} (${m.code})`)
                        .join('، ')}{' '}
                      — حدّث تكلفة الوحدة في{' '}
                      <AppLink to="/menu/ingredients">دليل المكونات</AppLink>{' '}
                      للحصول على هامش ربح مكتمل.
                    </div>
                  )}

                  {recipe.inactiveIngredients.length > 0 && (
                    <div className="alert-banner alert-warning">
                      <strong>تنبيه مكونات غير نشطة في الوصفة:</strong>{' '}
                      {recipe.inactiveIngredients
                        .map((m) => `${m.nameAr} (${m.code})`)
                        .join('، ')}
                    </div>
                  )}
                </>
              )}

              {canEditRecipe && (
                <form
                  className="form-stack"
                  style={{
                    padding: '1rem',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '10px',
                    background: '#f8fafc',
                    marginBottom: '1.15rem',
                  }}
                  onSubmit={(e) => void handleAddComponent(e)}
                >
                  <h2 style={{ margin: 0, fontSize: '1rem' }}>
                    إضافة مكون إلى الوصفة (يُمنع تكرار المكون تلقائياً)
                  </h2>
                  <div className="form-grid-3">
                    <div className="field-group">
                      <label htmlFor="bom-ing">المكون الأولي *</label>
                      <select
                        id="bom-ing"
                        className="field-select"
                        value={newIngredientId}
                        onChange={(e) => setNewIngredientId(e.target.value)}
                      >
                        <option value="">— اختر مكوناً من الدليل —</option>
                        {availableToAdd.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.nameAr} ({ing.unitLabelAr} —{' '}
                            {formatMoney(ing.unitCost)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field-group">
                      <label htmlFor="bom-qty">الكمية المطلوبة للوحدة *</label>
                      <input
                        id="bom-qty"
                        type="number"
                        min="0.001"
                        step="0.001"
                        className="field-input ltr-input"
                        placeholder="مثال: 0.250"
                        value={newQty}
                        onChange={(e) => setNewQty(e.target.value)}
                      />
                    </div>

                    <div className="field-group">
                      <label htmlFor="bom-waste">نسبة الهدر التحضيري (%)</label>
                      <input
                        id="bom-waste"
                        type="number"
                        min="0"
                        max="99.99"
                        step="0.1"
                        className="field-input ltr-input"
                        value={newWaste}
                        onChange={(e) => setNewWaste(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="form-actions">
                    <label className="inline-controls">
                      <input
                        type="checkbox"
                        checked={newOptional}
                        onChange={(e) => setNewOptional(e.target.checked)}
                      />
                      مكون اختياري (تزيين / إضافة اختيارية)
                    </label>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={isSaving || availableToAdd.length === 0}
                    >
                      + إضافة المكون للوصفة
                    </button>
                  </div>
                </form>
              )}

              {recipe.components.length === 0 ? (
                <div className="empty-state-box">
                  <h3>لا توجد مكونات مسجلة في وصفة هذا الصنف بعد</h3>
                  <p>
                    {canEditRecipe
                      ? 'استخدم النموذج أعلاه لربط الصنف بمكوناته الأولية وحساب تكلفة التحضير.'
                      : 'لم تقم الإدارة بإسناد وصفة معيارية لهذا الصنف بعد.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="data-table-wrapper">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>المكون</th>
                          <th>الوحدة</th>
                          <th>الكمية الأساسية</th>
                          <th>الهدر (%)</th>
                          <th>الكمية الفعلية شاملة الهدر</th>
                          <th>الإلزامية</th>
                          <th>حالة المخزون</th>
                          {recipe.viewMode === 'financial' && (
                            <>
                              <th>تكلفة الوحدة</th>
                              <th>تكلفة البند</th>
                            </>
                          )}
                          {canEditRecipe && <th>إجراء</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {recipe.components.map((comp, index) => {
                          const draft = draftRows[index]
                          const lowInfo =
                            bomAvailability?.lowStockIngredients.find(
                              (l) => l.ingredientId === comp.ingredientId,
                            )
                          const unavailInfo =
                            bomAvailability?.unavailableIngredients.find(
                              (u) => u.ingredientId === comp.ingredientId,
                            )
                          return (
                            <tr key={comp.ingredientId}>
                              <td>
                                <strong>{comp.ingredientNameAr}</strong>
                                <div className="field-hint ltr-input">
                                  <code>{comp.ingredientCode}</code>
                                </div>
                                {comp.allergenInfo && (
                                  <span className="allergen-chip">
                                    حساسية: {comp.allergenInfo}
                                  </span>
                                )}
                              </td>
                              <td>{comp.unitLabelAr}</td>
                              <td>
                                {canEditRecipe && draft ? (
                                  <input
                                    type="number"
                                    min="0.001"
                                    step="0.001"
                                    aria-label={`كمية ${comp.ingredientNameAr}`}
                                    className="field-input ltr-input"
                                    style={{ width: '110px' }}
                                    value={draft.quantityRequired}
                                    onChange={(e) => {
                                      const val = e.target.value
                                      setDraftRows((prev) =>
                                        prev.map((r, i) =>
                                          i === index
                                            ? { ...r, quantityRequired: val }
                                            : r,
                                        ),
                                      )
                                    }}
                                  />
                                ) : (
                                  comp.quantityRequired
                                )}
                              </td>
                              <td>
                                {canEditRecipe && draft ? (
                                  <input
                                    type="number"
                                    min="0"
                                    max="99.99"
                                    step="0.1"
                                    aria-label={`هدر ${comp.ingredientNameAr}`}
                                    className="field-input ltr-input"
                                    style={{ width: '90px' }}
                                    value={draft.wasteFactorPct}
                                    onChange={(e) => {
                                      const val = e.target.value
                                      setDraftRows((prev) =>
                                        prev.map((r, i) =>
                                          i === index
                                            ? { ...r, wasteFactorPct: val }
                                            : r,
                                        ),
                                      )
                                    }}
                                  />
                                ) : (
                                  `${comp.wasteFactorPct}%`
                                )}
                              </td>
                              <td>
                                <strong>{comp.effectiveQuantity}</strong>{' '}
                                {comp.unit}
                              </td>
                              <td>
                                {canEditRecipe && draft ? (
                                  <label className="inline-controls">
                                    <input
                                      type="checkbox"
                                      checked={draft.isOptional}
                                      onChange={(e) => {
                                        const checked = e.target.checked
                                        setDraftRows((prev) =>
                                          prev.map((r, i) =>
                                            i === index
                                              ? { ...r, isOptional: checked }
                                              : r,
                                          ),
                                        )
                                      }}
                                    />
                                    اختياري
                                  </label>
                                ) : comp.isOptional ? (
                                  'اختياري'
                                ) : (
                                  'أساسي'
                                )}
                              </td>
                              <td>
                                {unavailInfo ? (
                                  <span className="status-badge status-out_of_stock">
                                    غير كافٍ ({formatQty(unavailInfo.availableQty, unavailInfo.unit)})
                                  </span>
                                ) : lowInfo ? (
                                  <span
                                    className={`status-badge status-${lowInfo.stockStatus}`}
                                  >
                                    {STOCK_STATUS_LABELS_AR[lowInfo.stockStatus]}{' '}
                                    ({formatQty(lowInfo.availableQty, lowInfo.unit)})
                                  </span>
                                ) : (
                                  <span className="status-badge status-normal">
                                    متوفر
                                  </span>
                                )}
                              </td>
                              {recipe.viewMode === 'financial' &&
                                'lineCost' in comp && (
                                  <>
                                    <td>
                                      {comp.hasConfiguredCost
                                        ? `${formatMoney(comp.unitCost)}`
                                        : '0.00 (غير محدد)'}
                                    </td>
                                    <td>
                                      <strong>
                                        {formatMoney(comp.lineCost)}
                                      </strong>
                                    </td>
                                  </>
                                )}
                              {canEditRecipe && (
                                <td>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger-outline"
                                    disabled={isSaving}
                                    onClick={() =>
                                      void handleRemoveComponent(
                                        comp.ingredientId,
                                      )
                                    }
                                  >
                                    إزالة
                                  </button>
                                </td>
                              )}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {canEditRecipe && (
                    <div className="form-actions" style={{ marginTop: '1rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={isSaving}
                        onClick={() => void handleSaveAllChanges()}
                      >
                        {isSaving
                          ? 'جارٍ حفظ الوصفة…'
                          : 'حفظ تعديلات الكميات والهدر ذرياً'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )
        )}
      </section>
    </div>
  )
}
