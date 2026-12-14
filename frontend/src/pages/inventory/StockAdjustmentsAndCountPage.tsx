import { type FormEvent, useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useLocationPath } from '../../router/navigation'
import { ApiError } from '../../services/api'
import {
  adjustStockManuallyApi,
  fetchInventoryStockApi,
  generateClientIdempotencyKey,
  reconcilePhysicalCountApi,
} from '../../services/inventoryService'
import {
  getCompatibleUnitsForIngredient,
  type InventoryMovement,
  type InventoryStockItem,
  MEASUREMENT_UNIT_LABELS_AR,
  type MeasurementUnit,
  type PhysicalCountReconciliationResult,
} from '../../types/inventory'

type ReconcileMode = 'physical_count' | 'manual_adjustment'

export default function StockAdjustmentsAndCountPage() {
  const { search } = useLocationPath()
  const [mode, setMode] = useState<ReconcileMode>('physical_count')
  const [stockItems, setStockItems] = useState<InventoryStockItem[]>([])
  const [isLoadingItems, setIsLoadingItems] = useState(true)
  const [refreshTick, setRefreshTick] = useState(0)

  const [selectedIngredientId, setSelectedIngredientId] = useState('')
  const [unit, setUnit] = useState<MeasurementUnit>('kg')

  // حقول الجرد الفعلي
  const [countedQty, setCountedQty] = useState('')
  const [countReason, setCountReason] = useState(
    'جرد فعلي دوري للمستودع ومطابقة الرصيد',
  )

  // حقول التسوية اليدوية التعويضية
  const [adjDirection, setAdjDirection] = useState<'increase' | 'decrease'>(
    'increase',
  )
  const [adjQuantity, setAdjQuantity] = useState('')
  const [adjReason, setAdjReason] = useState('')

  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    generateClientIdempotencyKey('inv_count'),
  )

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [countResult, setCountResult] =
    useState<PhysicalCountReconciliationResult | null>(null)
  const [adjMovement, setAdjMovement] = useState<InventoryMovement | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadItems = async () => {
      try {
        const res = await fetchInventoryStockApi({
          page: 1,
          pageSize: 100,
        })
        if (!cancelled) {
          setStockItems(res.items)
          if (res.items.length > 0 && !selectedIngredientId) {
            const requestedId = new URLSearchParams(search).get('ingredientId')
            const chosen =
              res.items.find((i) => i.ingredientId === requestedId) ??
              res.items[0]
            setSelectedIngredientId(chosen.ingredientId)
            setUnit(chosen.unit)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل أرصدة المكونات لإجراء الجرد',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoadingItems(false)
        }
      }
    }

    void loadItems()
    return () => {
      cancelled = true
    }
  }, [refreshTick, selectedIngredientId, search])

  const selectedItem =
    stockItems.find((i) => i.ingredientId === selectedIngredientId) ?? null

  const compatibleUnits = selectedItem
    ? getCompatibleUnitsForIngredient(selectedItem.unit)
    : (['kg'] as MeasurementUnit[])

  const computeNormalizedCountPreview = (): number | null => {
    if (!selectedItem || countedQty.trim() === '') return null
    const val = Number(countedQty)
    if (!Number.isFinite(val) || val < 0) return null
    let factor = 1
    if (unit === 'g' && selectedItem.unit === 'kg') factor = 0.001
    if (unit === 'kg' && selectedItem.unit === 'g') factor = 1000
    if (unit === 'ml' && selectedItem.unit === 'liter') factor = 0.001
    if (unit === 'liter' && selectedItem.unit === 'ml') factor = 1000
    return Math.round((val * factor + Number.EPSILON) * 1000) / 1000
  }

  const normalizedCountPreview = computeNormalizedCountPreview()
  const previewVariance =
    selectedItem && normalizedCountPreview !== null
      ? Math.round(
          (normalizedCountPreview - selectedItem.onHandQty + Number.EPSILON) *
            1000,
        ) / 1000
      : null

  const handleIngredientChange = (id: string) => {
    setSelectedIngredientId(id)
    const found = stockItems.find((i) => i.ingredientId === id)
    if (found) {
      setUnit(found.unit)
    }
  }

  const handleSubmitCount = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedIngredientId) return

    setIsSubmitting(true)
    setErrorMsg(null)
    setAdjMovement(null)

    try {
      const res = await reconcilePhysicalCountApi({
        ingredientId: selectedIngredientId,
        countedQty: Number(countedQty),
        unit,
        reason: countReason.trim() || undefined,
        idempotencyKey: idempotencyKey.trim() || undefined,
      })
      setCountResult(res)
      setCountedQty('')
      setIdempotencyKey(generateClientIdempotencyKey('inv_count'))
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر إتمام مطابقة الجرد الفعلي',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSubmitManualAdjustment = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedIngredientId) return

    setIsSubmitting(true)
    setErrorMsg(null)
    setCountResult(null)

    try {
      const res = await adjustStockManuallyApi({
        ingredientId: selectedIngredientId,
        direction: adjDirection,
        quantity: Number(adjQuantity),
        unit,
        reason: adjReason.trim(),
        idempotencyKey: idempotencyKey.trim() || undefined,
      })
      setAdjMovement(res.movement)
      setAdjQuantity('')
      setAdjReason('')
      setIdempotencyKey(generateClientIdempotencyKey('inv_adj'))
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تنفيذ التسوية اليدوية التعويضية',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <InventorySubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>الجرد الفعلي للمستودع والتسويات المخزنية التعويضية</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              وفق قواعد النزاهة المحاسبية، لا يُعدّل أي قيد تاريخي في `inventory_transactions`؛ تُسجل الفروقات والتصحيحات حصراً كقيود تسوية تعويضية موثقة.
            </p>
          </div>
        </div>

        <div className="op-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'physical_count'}
            className={`op-tab-btn ${
              mode === 'physical_count' ? 'active' : ''
            }`}
            onClick={() => {
              setMode('physical_count')
              setErrorMsg(null)
              setIdempotencyKey(generateClientIdempotencyKey('inv_count'))
            }}
          >
            1. الجرد الفعلي ومطابقة الرصيد (Physical Stock Count)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual_adjustment'}
            className={`op-tab-btn ${
              mode === 'manual_adjustment' ? 'active' : ''
            }`}
            onClick={() => {
              setMode('manual_adjustment')
              setErrorMsg(null)
              setIdempotencyKey(generateClientIdempotencyKey('inv_adj'))
            }}
          >
            2. تسوية مخزنية يدوية تعويضية (Compensating Adjustment)
          </button>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {countResult && (
          <div className="alert-banner alert-success" role="status">
            <strong>تمت مطابقة الجرد الفعلي بنجاح:</strong> الرصيد الدفتري السابق (
            {countResult.previousOnHandQty} {countResult.stock.unit}) ← الرصيد المجرود الفعلي (
            <strong>
              {countResult.countedQty} {countResult.stock.unit}
            </strong>
            ) • فارق التسوية:{' '}
            <strong>
              {countResult.varianceDelta > 0
                ? `+${countResult.varianceDelta}`
                : countResult.varianceDelta}{' '}
              {countResult.stock.unit}
            </strong>
            {countResult.varianceDelta === 0
              ? ' (مطابق تماماً للدفتر — تم تحديث تاريخ آخر جرد دون قيد فرق).'
              : ' (تم إنشاء قيد تسوية جرد في دفتر المخزون).'}
          </div>
        )}

        {adjMovement && (
          <div className="alert-banner alert-success" role="status">
            <strong>تم تسجيل قيد التسوية التعويضية:</strong>{' '}
            {adjMovement.ingredientNameAr} بمقدار (
            {adjMovement.quantityDelta > 0
              ? `+${adjMovement.quantityDelta}`
              : adjMovement.quantityDelta}{' '}
            {adjMovement.unit}) — الرصيد بعد التسوية:{' '}
            <strong>
              {adjMovement.onHandAfter} {adjMovement.unit}
            </strong>
            .
          </div>
        )}

        {isLoadingItems ? (
          <p className="muted-text">جارٍ تحميل أرصدة المستودع…</p>
        ) : (
          <>
            <div className="field-group" style={{ marginBottom: '1rem' }}>
              <label htmlFor="cnt-ing">المكون المراد جرده أو تسويته *</label>
              <select
                id="cnt-ing"
                className="field-select"
                value={selectedIngredientId}
                onChange={(e) => handleIngredientChange(e.target.value)}
              >
                {stockItems.map((item) => (
                  <option key={item.ingredientId} value={item.ingredientId}>
                    {item.nameAr} ({item.code}) — الرصيد الدفتري الحالي:{' '}
                    {item.onHandQty} {item.unit}
                  </option>
                ))}
              </select>
            </div>

            {selectedItem && (
              <div
                className="stock-preview-box"
                style={{ marginBottom: '1.1rem' }}
              >
                <div>
                  <strong>الرصيد الدفتري القائم:</strong>{' '}
                  {selectedItem.onHandQty} {selectedItem.unitLabelAr}
                </div>
                <div>
                  <strong>الكمية المحجوزة لطلبات:</strong>{' '}
                  {selectedItem.reservedQty} {selectedItem.unit}
                </div>
                <div>
                  <strong>آخر جرد فعلي:</strong>{' '}
                  {selectedItem.lastCountedAt
                    ? new Date(selectedItem.lastCountedAt).toLocaleString(
                        'ar-SY',
                        { dateStyle: 'short', timeStyle: 'short' },
                      )
                    : 'لم يُجرد بعد'}
                </div>
              </div>
            )}

            {mode === 'physical_count' ? (
              <form
                className="form-stack"
                onSubmit={(e) => void handleSubmitCount(e)}
              >
                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="cnt-val">
                      الكمية الفعلية المجرودة في المستودع *
                    </label>
                    <input
                      id="cnt-val"
                      type="number"
                      step="0.001"
                      min="0"
                      required
                      className="field-input ltr-input"
                      value={countedQty}
                      onChange={(e) => setCountedQty(e.target.value)}
                      placeholder="أدخل الوزن أو العدد الفعلي المجرود (يقبل 0)"
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="cnt-unit">وحدة الجرد</label>
                    <select
                      id="cnt-unit"
                      className="field-select"
                      value={unit}
                      onChange={(e) =>
                        setUnit(e.target.value as MeasurementUnit)
                      }
                    >
                      {compatibleUnits.map((u) => (
                        <option key={u} value={u}>
                          {MEASUREMENT_UNIT_LABELS_AR[u]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedItem && previewVariance !== null && (
                  <div className="schema-notice-box" style={{ marginTop: 0 }}>
                    <strong>معاينة فارق الجرد المتوقع:</strong> الرصيد الدفتري (
                    {selectedItem.onHandQty} {selectedItem.unit}) ← الجرد المحوّل (
                    {normalizedCountPreview} {selectedItem.unit}) ={' '}
                    <span
                      className={
                        previewVariance > 0
                          ? 'delta-positive'
                          : previewVariance < 0
                            ? 'delta-negative'
                            : 'delta-neutral'
                      }
                    >
                      {previewVariance > 0
                        ? `+${previewVariance}`
                        : previewVariance}{' '}
                      {selectedItem.unit}
                    </span>
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="cnt-reason">بيان وملاحظات محضر الجرد *</label>
                  <input
                    id="cnt-reason"
                    type="text"
                    required
                    minLength={3}
                    className="field-input"
                    value={countReason}
                    onChange={(e) => setCountReason(e.target.value)}
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="cnt-idem">مفتاح منع التكرار (Idempotency Key)</label>
                  <div className="idem-row">
                    <input
                      id="cnt-idem"
                      type="text"
                      className="field-input ltr-input"
                      value={idempotencyKey}
                      onChange={(e) => setIdempotencyKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() =>
                        setIdempotencyKey(
                          generateClientIdempotencyKey('inv_count'),
                        )
                      }
                    >
                      توليد مفتاح
                    </button>
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'جارٍ اعتماد مطابقة الجرد…'
                      : 'اعتماد الجرد الفعلي وتسوية الفارق'}
                  </button>
                </div>
              </form>
            ) : (
              <form
                className="form-stack"
                onSubmit={(e) => void handleSubmitManualAdjustment(e)}
              >
                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="adj-dir">اتجاه التسوية التعويضية *</label>
                    <select
                      id="adj-dir"
                      className="field-select"
                      value={adjDirection}
                      onChange={(e) =>
                        setAdjDirection(
                          e.target.value as 'increase' | 'decrease',
                        )
                      }
                    >
                      <option value="increase">زيادة الرصيد (+)</option>
                      <option value="decrease">تخفيض الرصيد (-)</option>
                    </select>
                  </div>

                  <div className="field-group">
                    <label htmlFor="adj-qty">مقدار التعديل *</label>
                    <input
                      id="adj-qty"
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      className="field-input ltr-input"
                      value={adjQuantity}
                      onChange={(e) => setAdjQuantity(e.target.value)}
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="adj-unit">الوحدة</label>
                    <select
                      id="adj-unit"
                      className="field-select"
                      value={unit}
                      onChange={(e) =>
                        setUnit(e.target.value as MeasurementUnit)
                      }
                    >
                      {compatibleUnits.map((u) => (
                        <option key={u} value={u}>
                          {MEASUREMENT_UNIT_LABELS_AR[u]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="adj-reason">
                    سبب التسوية اليدوية ومرجع الحركة المراد تصحيحها *
                  </label>
                  <textarea
                    id="adj-reason"
                    rows={2}
                    required
                    minLength={3}
                    className="field-textarea"
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="مثال: قيد تعويضي لتصحيح فرق وزن عبوة مسجلة سابقاً"
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="adj-idem">مفتاح منع التكرار (Idempotency Key)</label>
                  <div className="idem-row">
                    <input
                      id="adj-idem"
                      type="text"
                      className="field-input ltr-input"
                      value={idempotencyKey}
                      onChange={(e) => setIdempotencyKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() =>
                        setIdempotencyKey(
                          generateClientIdempotencyKey('inv_adj'),
                        )
                      }
                    >
                      توليد مفتاح
                    </button>
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'جارٍ تسجيل قيد التسوية…'
                      : 'تسجيل قيد التسوية التعويضية'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </section>
    </div>
  )
}
