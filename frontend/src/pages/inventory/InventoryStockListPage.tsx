import { type FormEvent, useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchIngredientStockDetailApi,
  fetchInventoryStockApi,
  submitKitchenShortageReportApi,
  updateStockThresholdsApi,
} from '../../services/inventoryService'
import {
  type IngredientStockDetail,
  type InventoryStockItem,
  SHELF_LIFE_STATE_LABELS_AR,
  STOCK_STATUS_LABELS_AR,
  type StockLevelStatus,
} from '../../types/inventory'

export default function InventoryStockListPage() {
  const { user } = useAuth()
  const isKitchen = user?.role === 'kitchen_staff'
  const canManageInventory =
    user?.role === 'inventory_officer' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [items, setItems] = useState<InventoryStockItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [search, setSearch] = useState('')
  const [stockStatus, setStockStatus] = useState<StockLevelStatus | ''>('')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [expiringOnly, setExpiringOnly] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)

  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // عرض تفاصيل المكون والوصفات المعتمدة عليه
  const [selectedDetail, setSelectedDetail] =
    useState<IngredientStockDetail | null>(null)
  const [isLoadingDetail, setIsLoadingDetail] = useState(false)

  // تعديل حدود التنبيه
  const [thresholdTarget, setThresholdTarget] =
    useState<InventoryStockItem | null>(null)
  const [minThreshold, setMinThreshold] = useState('0')
  const [criticalThreshold, setCriticalThreshold] = useState('0')
  const [targetParLevel, setTargetParLevel] = useState('0')
  const [isSavingThresholds, setIsSavingThresholds] = useState(false)

  // نموذج بلاغ نقص تشغيلي من المطبخ
  const [shortageTarget, setShortageTarget] =
    useState<InventoryStockItem | null>(null)
  const [shortageUrgency, setShortageUrgency] = useState<
    'low_stock' | 'out_of_stock'
  >('low_stock')
  const [shortageStation, setShortageStation] = useState('المطبخ الساخن')
  const [shortageNotes, setShortageNotes] = useState('')
  const [isSubmittingShortage, setIsSubmittingShortage] = useState(false)

  useEffect(() => {
    let cancelled = false

    const loadStock = async () => {
      setIsLoading(true)
      try {
        const res = await fetchInventoryStockApi({
          search: search.trim() || undefined,
          stockStatus: stockStatus || undefined,
          supplierName: supplierFilter.trim() || undefined,
          expiringOnly: expiringOnly || undefined,
          page,
          pageSize: 15,
        })
        if (!cancelled) {
          setItems(res.items)
          setTotal(res.total)
          setTotalPages(res.totalPages)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل قائمة أرصدة المواد الأولية',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadStock()
    return () => {
      cancelled = true
    }
  }, [search, stockStatus, supplierFilter, expiringOnly, page, refreshTick])

  const openDetail = async (ingredientId: string) => {
    setIsLoadingDetail(true)
    setErrorMsg(null)
    try {
      const detail = await fetchIngredientStockDetailApi(ingredientId)
      setSelectedDetail(detail)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل تفاصيل المكون والوصفات المرتبطة',
      )
    } finally {
      setIsLoadingDetail(false)
    }
  }

  const openThresholdsEditor = (item: InventoryStockItem) => {
    setThresholdTarget(item)
    setMinThreshold(String(item.minThreshold))
    setCriticalThreshold(String(item.criticalThreshold))
    setTargetParLevel(String(item.targetParLevel))
    setSuccessMsg(null)
    setErrorMsg(null)
  }

  const handleSaveThresholds = async (e: FormEvent) => {
    e.preventDefault()
    if (!thresholdTarget) return
    setIsSavingThresholds(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await updateStockThresholdsApi(
        thresholdTarget.ingredientId,
        {
          minThreshold: Number(minThreshold),
          criticalThreshold: Number(criticalThreshold),
          targetParLevel: Number(targetParLevel),
        },
      )
      setSuccessMsg(
        `تم تحديث حدود التنبيه للمكون "${updated.nameAr}" بنجاح (الحالة الحالية: ${updated.stockStatusLabelAr}).`,
      )
      setThresholdTarget(null)
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر حفظ حدود التنبيه للمكون',
      )
    } finally {
      setIsSavingThresholds(false)
    }
  }

  const openShortageModal = (item: InventoryStockItem) => {
    setShortageTarget(item)
    setShortageUrgency(
      item.availableQty <= 0 ? 'out_of_stock' : 'low_stock',
    )
    setShortageNotes('')
    setSuccessMsg(null)
    setErrorMsg(null)
  }

  const handleSubmitShortage = async (e: FormEvent) => {
    e.preventDefault()
    if (!shortageTarget) return
    setIsSubmittingShortage(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await submitKitchenShortageReportApi({
        ingredientId: shortageTarget.ingredientId,
        urgency: shortageUrgency,
        station: shortageStation.trim() || null,
        notes: shortageNotes.trim(),
      })
      setSuccessMsg(
        `تم إرسال بلاغ النقص التشغيلي للمكون "${shortageTarget.nameAr}" إلى مسؤول المخزون والإدارة.`,
      )
      setShortageTarget(null)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إرسال بلاغ النقص',
      )
    } finally {
      setIsSubmittingShortage(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <InventorySubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>
              {isKitchen
                ? 'التوفر التشغيلي للمكونات في المستودع'
                : 'سجل أرصدة المواد الأولية وحدود التنبيه'}
            </h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isKitchen
                ? 'عرض تشغيلي للكميات المتاحة وحالة المخزون مع إمكانية الإبلاغ الفوري عن نقص أي مكون (تُحجب بيانات التكاليف والتقييم المالي).'
                : `إجمالي المكونات المطابقة: ${total} مكون — متابعة الأرصدة الفعلية والمحجوزة والمتاحة وتقييمها المالي.`}
            </p>
          </div>
          {canManageInventory && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <AppLink to="/inventory/operations" className="btn btn-sm btn-primary">
                توريد / صرف / هدر
              </AppLink>
              <AppLink to="/inventory/adjustments" className="btn btn-sm btn-outline">
                جرد فعلي وتسويات
              </AppLink>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="alert-banner alert-success" role="status">
            {successMsg}
          </div>
        )}

        <div className="filter-toolbar">
          <input
            type="search"
            className="field-input"
            placeholder="بحث باسم المكون أو الرمز…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />

          <select
            className="field-select"
            value={stockStatus}
            onChange={(e) => {
              setStockStatus(e.target.value as StockLevelStatus | '')
              setPage(1)
            }}
          >
            <option value="">جميع حالات الرصيد</option>
            <option value="out_of_stock">{STOCK_STATUS_LABELS_AR.out_of_stock}</option>
            <option value="critical">{STOCK_STATUS_LABELS_AR.critical}</option>
            <option value="low">{STOCK_STATUS_LABELS_AR.low}</option>
            <option value="normal">{STOCK_STATUS_LABELS_AR.normal}</option>
          </select>

          {!isKitchen && (
            <input
              type="text"
              className="field-input"
              placeholder="تصفية باسم المورّد…"
              value={supplierFilter}
              onChange={(e) => {
                setSupplierFilter(e.target.value)
                setPage(1)
              }}
            />
          )}

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.88rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={expiringOnly}
              onChange={(e) => {
                setExpiringOnly(e.target.checked)
                setPage(1)
              }}
            />
            قرب/انتهاء الصلاحية فقط
          </label>
        </div>

        {thresholdTarget && canManageInventory && (
          <form
            className="detail-drawer-panel"
            style={{ marginBottom: '1.25rem', marginTop: 0 }}
            onSubmit={(e) => void handleSaveThresholds(e)}
          >
            <div className="surface-header">
              <h3 style={{ margin: 0 }}>
                ضبط حدود التنبيه للمكون: {thresholdTarget.nameAr} (
                {thresholdTarget.unitLabelAr})
              </h3>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setThresholdTarget(null)}
              >
                إغلاق
              </button>
            </div>
            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="th-critical">الحد الحرج (Critical Threshold)</label>
                <input
                  id="th-critical"
                  type="number"
                  step="0.001"
                  min="0"
                  required
                  className="field-input ltr-input"
                  value={criticalThreshold}
                  onChange={(e) => setCriticalThreshold(e.target.value)}
                />
                <span className="field-hint">
                  يجب أن يكون أقل من أو مساوياً للحد الأدنى
                </span>
              </div>

              <div className="field-group">
                <label htmlFor="th-min">الحد الأدنى للتنبيه (Minimum Threshold)</label>
                <input
                  id="th-min"
                  type="number"
                  step="0.001"
                  min="0"
                  required
                  className="field-input ltr-input"
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="th-par">المستوى المستهدف للتخزين (Par Level)</label>
                <input
                  id="th-par"
                  type="number"
                  step="0.001"
                  min="0"
                  required
                  className="field-input ltr-input"
                  value={targetParLevel}
                  onChange={(e) => setTargetParLevel(e.target.value)}
                />
                <span className="field-hint">
                  يجب أن يكون مساوياً أو أكبر من الحد الأدنى
                </span>
              </div>
            </div>
            <div className="form-actions" style={{ marginTop: '0.9rem' }}>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={isSavingThresholds}
              >
                {isSavingThresholds ? 'جارٍ الحفظ…' : 'حفظ حدود التنبيه'}
              </button>
            </div>
          </form>
        )}

        {shortageTarget && (
          <form
            className="detail-drawer-panel"
            style={{ marginBottom: '1.25rem', marginTop: 0 }}
            onSubmit={(e) => void handleSubmitShortage(e)}
          >
            <div className="surface-header">
              <h3 style={{ margin: 0 }}>
                إرسال بلاغ نقص تشغيلي للمكون: {shortageTarget.nameAr}
              </h3>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setShortageTarget(null)}
              >
                إلغاء
              </button>
            </div>
            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="sh-urgency">مستوى الأولوية</label>
                <select
                  id="sh-urgency"
                  className="field-select"
                  value={shortageUrgency}
                  onChange={(e) =>
                    setShortageUrgency(
                      e.target.value as 'low_stock' | 'out_of_stock',
                    )
                  }
                >
                  <option value="low_stock">انخفاض وشك النفاد خلال الوردية</option>
                  <option value="out_of_stock">نفاد فوري يوقف التحضير</option>
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="sh-station">محطة المطبخ المبلِّغة</label>
                <input
                  id="sh-station"
                  type="text"
                  className="field-input"
                  value={shortageStation}
                  onChange={(e) => setShortageStation(e.target.value)}
                  placeholder="مثال: قسم المشاوي / الفرن"
                />
              </div>
            </div>
            <div className="field-group" style={{ marginTop: '0.75rem' }}>
              <label htmlFor="sh-notes">تفاصيل البلاغ التشغيلي *</label>
              <textarea
                id="sh-notes"
                rows={2}
                required
                minLength={3}
                className="field-textarea"
                value={shortageNotes}
                onChange={(e) => setShortageNotes(e.target.value)}
                placeholder="اذكر الكمية المتبقية في المحطة أو الأصناف المتأثرة…"
              />
            </div>
            <div className="form-actions" style={{ marginTop: '0.85rem' }}>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={isSubmittingShortage}
              >
                {isSubmittingShortage ? 'جارٍ الإرسال…' : 'إرسال البلاغ الفوري'}
              </button>
            </div>
          </form>
        )}

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل أرصدة المواد الأولية…</p>
        ) : items.length === 0 ? (
          <p className="muted-text">لا توجد مكونات مطابقة لمعايير التصفية الحالية.</p>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>المكون</th>
                  <th>الرصيد الفعلي</th>
                  <th>المحجوز</th>
                  <th>المتاح</th>
                  <th>الحد الأدنى / الحرج</th>
                  <th>الحالة</th>
                  <th>الصلاحية التقديرية</th>
                  {!isKitchen && <th>التقييم المالي</th>}
                  <th>الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.ingredientId}>
                    <td>
                      <strong>{item.nameAr}</strong>
                      <div className="field-hint">
                        {item.code}
                        {!isKitchen && item.supplierName
                          ? ` • ${item.supplierName}`
                          : ''}
                        {!item.isActive ? ' • (موقوف)' : ''}
                      </div>
                    </td>
                    <td>
                      {item.onHandQty} {item.unit}
                    </td>
                    <td>
                      {item.reservedQty} {item.unit}
                    </td>
                    <td>
                      <strong>
                        {item.availableQty} {item.unit}
                      </strong>
                    </td>
                    <td>
                      {item.minThreshold} / {item.criticalThreshold} {item.unit}
                    </td>
                    <td>
                      <span className={`status-badge status-${item.stockStatus}`}>
                        {item.stockStatusLabelAr}
                      </span>
                    </td>
                    <td>
                      <span className="field-hint">
                        {SHELF_LIFE_STATE_LABELS_AR[item.shelfLifeState]}
                        {item.daysUntilEstimatedExpiry !== null
                          ? ` (${item.daysUntilEstimatedExpiry} يوم)`
                          : ''}
                      </span>
                    </td>
                    {!isKitchen && (
                      <td>
                        {item.totalValuation !== null
                          ? `${item.totalValuation.toLocaleString('ar-SY', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ل.س`
                          : '—'}
                        {item.unitCost !== null && (
                          <div className="field-hint">
                            {item.unitCost} ل.س / {item.unit}
                          </div>
                        )}
                      </td>
                    )}
                    <td>
                      <div
                        style={{
                          display: 'flex',
                          gap: '0.35rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <AppLink
                          to={`/inventory/stock/${item.ingredientId}`}
                          className="btn btn-sm btn-outline"
                        >
                          بطاقة المكون
                        </AppLink>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => void openDetail(item.ingredientId)}
                        >
                          تفاصيل ووصفات ({item.usedInRecipesCount})
                        </button>
                        {canManageInventory && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => openThresholdsEditor(item)}
                          >
                            الحدود
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-outline"
                          onClick={() => openShortageModal(item)}
                        >
                          بلاغ نقص
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pagination-bar">
          <span>
            صفحة {page} من {totalPages} (إجمالي {total} مكون)
          </span>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              السابق
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              التالي
            </button>
          </div>
        </div>

        {isLoadingDetail && (
          <p className="muted-text" style={{ marginTop: '1rem' }}>
            جارٍ تحميل تفاصيل المكون والوصفات المعتمدة عليه…
          </p>
        )}

        {selectedDetail && !isLoadingDetail && (
          <div className="detail-drawer-panel">
            <div className="surface-header">
              <div>
                <h2 style={{ margin: 0 }}>
                  بطاقة المكون: {selectedDetail.stock.nameAr} (
                  {selectedDetail.stock.code})
                </h2>
                <p className="muted-text" style={{ marginBottom: 0 }}>
                  الرصيد المتاح حالياً: {selectedDetail.stock.availableQty}{' '}
                  {selectedDetail.stock.unitLabelAr} • الحالة:{' '}
                  {selectedDetail.stock.stockStatusLabelAr}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setSelectedDetail(null)}
              >
                إغلاق البطاقة
              </button>
            </div>

            <h3>
              الأصناف المعتمدة على هذا المكون في الوصفات (
              {selectedDetail.dependentMenuItems.length})
            </h3>
            {selectedDetail.dependentMenuItems.length === 0 ? (
              <p className="muted-text">
                لا يدخل هذا المكون حالياً في أي وصفة معيارية ضمن القائمة.
              </p>
            ) : (
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>الصنف</th>
                      <th>الكمية الصافية شاملة الهدر</th>
                      <th>إلزامي؟</th>
                      <th>الحصص الممكنة من هذا المكون</th>
                      <th>حالة الصنف في القائمة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedDetail.dependentMenuItems.map((dep) => (
                      <tr key={dep.menuItemId}>
                        <td>
                          <strong>{dep.nameAr}</strong> ({dep.sku})
                        </td>
                        <td>
                          {dep.effectiveQuantityPerPortion}{' '}
                          {selectedDetail.stock.unit}
                        </td>
                        <td>{dep.isOptional ? 'اختياري' : 'أساسي'}</td>
                        <td>
                          <strong>
                            {dep.preparablePortionsFromThisIngredient} حصة
                          </strong>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${
                              dep.isAvailable ? 'status-normal' : 'status-critical'
                            }`}
                          >
                            {dep.isAvailable ? 'متاح' : 'متوقف'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!isKitchen && selectedDetail.recentMovements.length > 0 && (
              <>
                <h3 style={{ marginTop: '1.1rem' }}>
                  آخر الحركات المسجلة لهذا المكون
                </h3>
                <div className="data-table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>التاريخ</th>
                        <th>نوع العملية</th>
                        <th>الكمية</th>
                        <th>الرصيد بعد الحركة</th>
                        <th>السبب</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedDetail.recentMovements.slice(0, 8).map((m) => (
                        <tr key={m.id}>
                          <td>
                            {new Date(m.createdAt).toLocaleString('ar-SY', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td>{m.operationalSubtypeLabelAr}</td>
                          <td>
                            <span
                              className={
                                m.quantityDelta >= 0
                                  ? 'delta-positive'
                                  : 'delta-negative'
                              }
                            >
                              {m.quantityDelta > 0
                                ? `+${m.quantityDelta}`
                                : m.quantityDelta}{' '}
                              {m.unit}
                            </span>
                          </td>
                          <td>
                            {m.onHandAfter} {m.unit}
                          </td>
                          <td>{m.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
