import { type FormEvent, useEffect, useState } from 'react'
import { useToast } from '../../components/ui/Toast'
import { formatMoney, formatQty } from '../../utils/format'
import {
  isSuspiciousCostChange,
  normalizedCostPerIngredientUnit,
  standardCostPerInputUnit,
} from './unitCost'
import InventorySubnav from '../../components/InventorySubnav'
import AppLink from '../../router/AppLink'
import { useLocationPath } from '../../router/navigation'
import { ApiError } from '../../services/api'
import {
  fetchInventoryStockApi,
  generateClientIdempotencyKey,
  issueStockApi,
  receiveStockApi,
  recordWasteOrDamageApi,
} from '../../services/inventoryService'
import {
  getCompatibleUnitsForIngredient,
  type InventoryMovement,
  type InventoryStockItem,
  MEASUREMENT_UNIT_LABELS_AR,
  type MeasurementUnit,
} from '../../types/inventory'

type OperationTab = 'receive' | 'issue' | 'waste_damage'

export default function StockOperationsPage() {
  const { search } = useLocationPath()
  const [activeTab, setActiveTab] = useState<OperationTab>(() => {
    const t = new URLSearchParams(search).get('tab')
    if (t === 'issue' || t === 'waste_damage') return t
    return 'receive'
  })
  const [stockItems, setStockItems] = useState<InventoryStockItem[]>([])
  const [isLoadingItems, setIsLoadingItems] = useState(true)
  const [refreshTick, setRefreshTick] = useState(0)

  const [selectedIngredientId, setSelectedIngredientId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState<MeasurementUnit>('kg')

  // حقول التوريد والاستلام
  const [unitCost, setUnitCost] = useState('')
  const [costEdited, setCostEdited] = useState(false)
  const toast = useToast()
  const [updateStandardCost, setUpdateStandardCost] = useState(true)
  const [isInitialStock, setIsInitialStock] = useState(false)
  const [supplierName, setSupplierName] = useState('')
  const [invoiceReference, setInvoiceReference] = useState('')

  // حقول الصرف
  const [destinationStation, setDestinationStation] = useState('المطبخ الرئيسي')

  // حقول الهدر والتلف
  const [wasteClassification, setWasteClassification] = useState<
    'waste' | 'damage'
  >('damage')

  const [reason, setReason] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    generateClientIdempotencyKey('inv_op'),
  )

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [lastCompletedMovement, setLastCompletedMovement] =
    useState<InventoryMovement | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadIngredients = async () => {
      try {
        const res = await fetchInventoryStockApi({
          isActive: true,
          page: 1,
          pageSize: 100,
        })
        if (!cancelled) {
          setStockItems(res.items)
          if (res.items.length > 0 && !selectedIngredientId) {
            const requestedId = new URLSearchParams(search).get('ingredientId')
            const first =
              res.items.find((i) => i.ingredientId === requestedId) ??
              res.items[0]
            setSelectedIngredientId(first.ingredientId)
            setUnit(first.unit)
            setSupplierName(first.supplierName ?? '')
            setUnitCost(first.unitCost !== null ? String(first.unitCost) : '')
            setCostEdited(false)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل قائمة المكونات لتنفيذ الحركة',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoadingItems(false)
        }
      }
    }

    void loadIngredients()
    return () => {
      cancelled = true
    }
  }, [refreshTick, selectedIngredientId, search])

  const selectedItem =
    stockItems.find((i) => i.ingredientId === selectedIngredientId) ?? null

  const compatibleUnits: MeasurementUnit[] = selectedItem
    ? getCompatibleUnitsForIngredient(selectedItem.unit)
    : ['kg']

  const handleIngredientChange = (newId: string) => {
    setSelectedIngredientId(newId)
    const found = stockItems.find((i) => i.ingredientId === newId)
    if (found) {
      setUnit(found.unit)
      setSupplierName(found.supplierName ?? '')
      setUnitCost(found.unitCost !== null ? String(found.unitCost) : '')
      setCostEdited(false)
    }
  }

  const handleUnitChange = (newUnit: MeasurementUnit) => {
    setUnit(newUnit)
    if (!costEdited && selectedItem && selectedItem.unitCost !== null) {
      const rescaled = standardCostPerInputUnit(
        selectedItem.unitCost,
        newUnit,
        selectedItem.unit,
      )
      if (rescaled !== null) setUnitCost(String(rescaled))
    }
  }

  const costNumber = unitCost.trim() !== '' ? Number(unitCost) : null
  const normalizedCost =
    selectedItem && costNumber !== null && Number.isFinite(costNumber)
      ? normalizedCostPerIngredientUnit(costNumber, unit, selectedItem.unit)
      : null
  const costLooksSuspicious =
    selectedItem !== null &&
    normalizedCost !== null &&
    isSuspiciousCostChange(normalizedCost, selectedItem.unitCost)

  const handleSwitchTab = (tab: OperationTab) => {
    setActiveTab(tab)
    setErrorMsg(null)
    setReason('')
    setQuantity('')
    setIdempotencyKey(generateClientIdempotencyKey(`inv_${tab}`))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedIngredientId || isSubmitting) return

    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      const parsedQty = Number(quantity)

      if (activeTab === 'receive') {
        const res = await receiveStockApi({
          ingredientId: selectedIngredientId,
          quantity: parsedQty,
          unit,
          unitCost:
            unitCost.trim() !== '' ? Number(unitCost) : undefined,
          updateStandardCost,
          isInitialStock,
          supplierName: supplierName.trim() || null,
          invoiceReference: invoiceReference.trim() || null,
          reason: reason.trim() || null,
          idempotencyKey: idempotencyKey.trim() || undefined,
        })
        setLastCompletedMovement(res.movement)
        toast.success('تم تسجيل التوريد بنجاح')
      } else if (activeTab === 'issue') {
        const res = await issueStockApi({
          ingredientId: selectedIngredientId,
          quantity: parsedQty,
          unit,
          destinationStation: destinationStation.trim() || null,
          reason: reason.trim(),
          idempotencyKey: idempotencyKey.trim() || undefined,
        })
        setLastCompletedMovement(res.movement)
        toast.success('تم تسجيل الصرف بنجاح')
      } else {
        const res = await recordWasteOrDamageApi({
          ingredientId: selectedIngredientId,
          classification: wasteClassification,
          quantity: parsedQty,
          unit,
          reason: reason.trim(),
          idempotencyKey: idempotencyKey.trim() || undefined,
        })
        setLastCompletedMovement(res.movement)
        toast.success('تم تسجيل التلف/الهدر بنجاح')
      }

      setQuantity('')
      setReason('')
      setInvoiceReference('')
      setIdempotencyKey(generateClientIdempotencyKey(`inv_${activeTab}`))
      setRefreshTick((t) => t + 1)
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'فشل تنفيذ العملية المخزنية؛ تم التراجع الذري عن المعاملة بأمان',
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
            <h1>العمليات المخزنية اليومية (التوريد، الصرف، الهدر والتلف)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              تُنفذ جميع العمليات داخل معاملات PostgreSQL ذرية مقفلة (`SELECT FOR UPDATE`) مع منع الرصيد السالب ومنع تكرار العمليات (`Idempotency`).
            </p>
          </div>
          <AppLink to="/inventory/adjustments" className="btn btn-sm btn-outline">
            الانتقال إلى الجرد الفعلي والتسويات اليدوية
          </AppLink>
        </div>

        <div className="op-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'receive'}
            className={`op-tab-btn ${activeTab === 'receive' ? 'active' : ''}`}
            onClick={() => handleSwitchTab('receive')}
          >
            1. استلام وتوريد مخزون (Receive)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'issue'}
            className={`op-tab-btn ${activeTab === 'issue' ? 'active' : ''}`}
            onClick={() => handleSwitchTab('issue')}
          >
            2. صرف تشغيلي للمطبخ (Issue)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'waste_damage'}
            className={`op-tab-btn ${
              activeTab === 'waste_damage' ? 'active' : ''
            }`}
            onClick={() => handleSwitchTab('waste_damage')}
          >
            3. تسجيل تلف أو هدر (Damage & Waste)
          </button>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {lastCompletedMovement && (
          <div className="stock-preview-box" role="status">
            <strong>آخر حركة:</strong>{' '}
            {lastCompletedMovement.operationalSubtypeLabelAr} —{' '}
            {lastCompletedMovement.ingredientNameAr} —{' '}
            {formatQty(
              lastCompletedMovement.quantityDelta,
              lastCompletedMovement.unit,
            )}{' '}
            — الرصيد الجديد:{' '}
            <strong>
              {formatQty(
                lastCompletedMovement.onHandAfter,
                lastCompletedMovement.unit,
              )}
            </strong>
          </div>
        )}

        {isLoadingItems ? (
          <p className="muted-text">جارٍ تحميل دليل المواد الأولية…</p>
        ) : stockItems.length === 0 ? (
          <p className="muted-text">
            لا توجد مكونات نشطة في الدليل حالياً. أضف المكونات أولاً من دليل المواد الأولية.
          </p>
        ) : (
          <form className="form-stack" onSubmit={(e) => void handleSubmit(e)}>
            <div className="field-group">
              <label htmlFor="op-ingredient">المكون الأولي *</label>
              <select
                id="op-ingredient"
                className="field-select"
                value={selectedIngredientId}
                onChange={(e) => handleIngredientChange(e.target.value)}
                required
              >
                {stockItems.map((item) => (
                  <option key={item.ingredientId} value={item.ingredientId}>
                    {item.nameAr} ({item.code}) — المتاح: {formatQty(item.availableQty, item.unit)}
                  </option>
                ))}
              </select>
            </div>

            {selectedItem && (
              <div className="stock-preview-box">
                <div>
                  <strong>الوحدة الأساسية للمكون:</strong>{' '}
                  {selectedItem.unitLabelAr}
                </div>
                <div>
                  <strong>الرصيد الفعلي:</strong>{' '}
                  {formatQty(selectedItem.onHandQty, selectedItem.unit)}
                </div>
                <div>
                  <strong>الرصيد المتاح للصرف:</strong>{' '}
                  <strong>
                    {formatQty(selectedItem.availableQty, selectedItem.unit)}
                  </strong>
                </div>
                <div>
                  <span
                    className={`status-badge status-${selectedItem.stockStatus}`}
                  >
                    {selectedItem.stockStatusLabelAr}
                  </span>
                </div>
              </div>
            )}

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="op-qty">الكمية *</label>
                <input
                  id="op-qty"
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  className="field-input ltr-input"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="مثال: 50"
                />
              </div>

              <div className="field-group">
                <label htmlFor="op-unit">
                  وحدة الإدخال (تُحوّل تلقائياً لوحدة المكون الأساسية)
                </label>
                <select
                  id="op-unit"
                  className="field-select"
                  value={unit}
                  onChange={(e) =>
                    handleUnitChange(e.target.value as MeasurementUnit)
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

            {activeTab === 'receive' && (
              <>
                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="rx-cost">
                      تكلفة وحدة الإدخال (ل.س لكل {unit})
                    </label>
                    <input
                      id="rx-cost"
                      type="number"
                      step="0.01"
                      min="0"
                      className="field-input ltr-input"
                      value={unitCost}
                      onChange={(e) => {
                        setUnitCost(e.target.value)
                        setCostEdited(true)
                      }}
                      placeholder="اتركه فارغاً لاستخدام التكلفة المعيارية الحالية"
                    />
                    {selectedItem && normalizedCost !== null && (
                      <small className="muted-text">
                        التكلفة المكافئة: {formatMoney(normalizedCost)} لكل{' '}
                        {selectedItem.unitLabelAr}
                      </small>
                    )}
                    {costLooksSuspicious && selectedItem && (
                      <span className="badge badge-warning" role="alert">
                        تنبيه: التكلفة تختلف أكثر من 10 أضعاف عن التكلفة الحالية (
                        {formatMoney(selectedItem.unitCost)} لكل{' '}
                        {selectedItem.unitLabelAr}) — تحقق من الوحدة
                      </span>
                    )}
                  </div>

                  <div className="field-group">
                    <label htmlFor="rx-supplier">اسم المورّد</label>
                    <input
                      id="rx-supplier"
                      type="text"
                      className="field-input"
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      placeholder="مثال: شركة مطاحن الشام"
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="rx-ref">مرجع فاتورة التوريد / سند الاستلام</label>
                    <input
                      id="rx-ref"
                      type="text"
                      className="field-input ltr-input"
                      value={invoiceReference}
                      onChange={(e) => setInvoiceReference(e.target.value)}
                      placeholder="INV-2026-001"
                    />
                  </div>

                  <div
                    className="field-group"
                    style={{ justifyContent: 'center', gap: '0.5rem' }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={updateStandardCost}
                        onChange={(e) => setUpdateStandardCost(e.target.checked)}
                      />
                      تحديث التكلفة المعيارية للمكون بالسعر الجديد
                    </label>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isInitialStock}
                        onChange={(e) => setIsInitialStock(e.target.checked)}
                      />
                      تسجيل كرصيد افتتاحي أول المدة (`initial_stock`)
                    </label>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'issue' && (
              <div className="field-group">
                <label htmlFor="iss-station">جهة الاستلام / محطة المطبخ</label>
                <input
                  id="iss-station"
                  type="text"
                  className="field-input"
                  value={destinationStation}
                  onChange={(e) => setDestinationStation(e.target.value)}
                  placeholder="مثال: محطة المخبوزات والمعجنات"
                />
              </div>
            )}

            {activeTab === 'waste_damage' && (
              <div className="field-group">
                <label htmlFor="wd-type">تصنيف الفاقد المخزني *</label>
                <select
                  id="wd-type"
                  className="field-select"
                  value={wasteClassification}
                  onChange={(e) =>
                    setWasteClassification(
                      e.target.value as 'waste' | 'damage',
                    )
                  }
                >
                  <option value="damage">
                    تلف مواد مخزنية (تلف تخزين / رطوبة / عبوة متضررة)
                  </option>
                  <option value="waste">
                    هدر تشغيلي (إتلاف نهاية صلاحية / هدر تحضير)
                  </option>
                </select>
              </div>
            )}

            <div className="field-group">
              <label htmlFor="op-reason">
                {activeTab === 'receive'
                  ? 'ملاحظات الاستلام (اختياري)'
                  : 'السبب والتبرير التدقيقي *'}
              </label>
              <textarea
                id="op-reason"
                rows={2}
                required={activeTab !== 'receive'}
                minLength={activeTab !== 'receive' ? 2 : undefined}
                className="field-textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  activeTab === 'receive'
                    ? 'تفاصيل الدفعة المستلمة أو حالة الفحص…'
                    : activeTab === 'issue'
                      ? 'مثال: صرف لتحضير عجين الوردية الصباحية'
                      : 'مثال: تلف كيس بسبب تمزق العبوة أثناء النقل'
                }
              />
            </div>

            <div className="field-group">
              <label htmlFor="op-idem">
                مفتاح منع التكرار (Idempotency Key — يحمي من الإرسال المزدوج)
              </label>
              <div className="idem-row">
                <input
                  id="op-idem"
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
                      generateClientIdempotencyKey(`inv_${activeTab}`),
                    )
                  }
                >
                  توليد مفتاح جديد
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
                  ? 'جارٍ التنفيذ…'
                  : activeTab === 'receive'
                    ? 'تأكيد استلام وتوريد الكمية'
                    : activeTab === 'issue'
                      ? 'تأكيد صرف الكمية من المستودع'
                      : 'تأكيد خصم التلف / الهدر'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
