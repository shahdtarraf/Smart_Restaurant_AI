import { type FormEvent, useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchIngredientStockDetailApi,
  submitKitchenShortageReportApi,
  updateStockThresholdsApi,
} from '../../services/inventoryService'
import {
  type IngredientStockDetail,
  SHELF_LIFE_STATE_LABELS_AR,
} from '../../types/inventory'

function formatCurrency(val: number): string {
  return `${val.toLocaleString('ar-SY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ل.س`
}

export default function IngredientDetailPage({
  ingredientId,
}: {
  ingredientId: string
}) {
  const { user } = useAuth()
  const isKitchen = user?.role === 'kitchen_staff'
  const canManageInventory =
    user?.role === 'inventory_officer' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [detail, setDetail] = useState<IngredientStockDetail | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // تعديل حدود التنبيه
  const [showThresholds, setShowThresholds] = useState(false)
  const [minThreshold, setMinThreshold] = useState('0')
  const [criticalThreshold, setCriticalThreshold] = useState('0')
  const [targetParLevel, setTargetParLevel] = useState('0')
  const [isSavingThresholds, setIsSavingThresholds] = useState(false)

  // إرسال بلاغ نقص من المطبخ
  const [showShortageForm, setShowShortageForm] = useState(false)
  const [shortageUrgency, setShortageUrgency] = useState<
    'low_stock' | 'out_of_stock'
  >('low_stock')
  const [shortageStation, setShortageStation] = useState('المطبخ الرئيسي')
  const [shortageNotes, setShortageNotes] = useState('')
  const [isSubmittingShortage, setIsSubmittingShortage] = useState(false)

  useEffect(() => {
    let cancelled = false

    const loadDetail = async () => {
      setIsLoading(true)
      try {
        const res = await fetchIngredientStockDetailApi(ingredientId)
        if (!cancelled) {
          setDetail(res)
          setMinThreshold(String(res.stock.minThreshold))
          setCriticalThreshold(String(res.stock.criticalThreshold))
          setTargetParLevel(String(res.stock.targetParLevel))
          setShortageUrgency(
            res.stock.availableQty <= 0 ? 'out_of_stock' : 'low_stock',
          )
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بطاقة وتفاصيل المكون المخزنية',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadDetail()
    return () => {
      cancelled = true
    }
  }, [ingredientId, refreshTick])

  const handleSaveThresholds = async (e: FormEvent) => {
    e.preventDefault()
    setIsSavingThresholds(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await updateStockThresholdsApi(ingredientId, {
        minThreshold: Number(minThreshold),
        criticalThreshold: Number(criticalThreshold),
        targetParLevel: Number(targetParLevel),
      })
      setSuccessMsg(
        `تم تحديث حدود التنبيه للمكون "${updated.nameAr}" بنجاح (الحالة: ${updated.stockStatusLabelAr}).`,
      )
      setShowThresholds(false)
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ حدود التنبيه',
      )
    } finally {
      setIsSavingThresholds(false)
    }
  }

  const handleSubmitShortage = async (e: FormEvent) => {
    e.preventDefault()
    setIsSubmittingShortage(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await submitKitchenShortageReportApi({
        ingredientId,
        urgency: shortageUrgency,
        station: shortageStation.trim() || null,
        notes: shortageNotes.trim(),
      })
      setSuccessMsg('تم إرسال بلاغ النقص التشغيلي بنجاح.')
      setShortageNotes('')
      setShowShortageForm(false)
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
              {detail
                ? `بطاقة تفاصيل المكون: ${detail.stock.nameAr}`
                : 'تفاصيل المكون المخزنية'}
            </h1>
            {detail && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                الرمز: <code>{detail.stock.code}</code> • وحدة القياس الأساسية:{' '}
                <strong>{detail.stock.unitLabelAr}</strong> • فئة التخزين:{' '}
                <strong>{detail.stock.storageCategory}</strong>
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <AppLink to="/inventory/stock" className="btn btn-sm btn-outline">
              العودة إلى قائمة الأرصدة
            </AppLink>
            {canManageInventory && detail && (
              <>
                <AppLink
                  to={`/inventory/operations?ingredientId=${detail.stock.ingredientId}&tab=receive`}
                  className="btn btn-sm btn-primary"
                >
                  توريد / صرف / تلف
                </AppLink>
                <AppLink
                  to={`/inventory/adjustments?ingredientId=${detail.stock.ingredientId}`}
                  className="btn btn-sm btn-outline"
                >
                  جرد فعلي وتسوية
                </AppLink>
              </>
            )}
          </div>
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

        {isLoading && !detail ? (
          <p className="muted-text">جارٍ تحميل بطاقة المكون وسجل حركاته…</p>
        ) : (
          detail && (
            <>
              <div className="kpi-grid" style={{ marginBottom: '1.15rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">الرصيد الفعلي القائم (On-Hand)</span>
                  <span className="kpi-value">
                    {detail.stock.onHandQty} {detail.stock.unit}
                  </span>
                  <span className="kpi-sub">
                    محجوز للطلبات: {detail.stock.reservedQty}{' '}
                    {detail.stock.unit}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">الرصيد المتاح (Available)</span>
                  <span className="kpi-value">
                    {detail.stock.availableQty} {detail.stock.unit}
                  </span>
                  <span className="kpi-sub">
                    الحالة:{' '}
                    <span
                      className={`status-badge status-${detail.stock.stockStatus}`}
                    >
                      {detail.stock.stockStatusLabelAr}
                    </span>
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">حدود التنبيه والمستوى المستهدف</span>
                  <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                    أدنى: {detail.stock.minThreshold} / حرج:{' '}
                    {detail.stock.criticalThreshold} {detail.stock.unit}
                  </span>
                  <span className="kpi-sub">
                    المستهدف (Par): {detail.stock.targetParLevel}{' '}
                    {detail.stock.unit}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">
                    {isKitchen ? 'الصلاحية والتخزين' : 'التقييم المالي والصلاحية'}
                  </span>
                  {!isKitchen ? (
                    <>
                      <span
                        className="kpi-value"
                        style={{ fontSize: '1.25rem' }}
                      >
                        {detail.stock.totalValuation !== null
                          ? formatCurrency(detail.stock.totalValuation)
                          : '—'}
                      </span>
                      <span className="kpi-sub">
                        سعر الوحدة:{' '}
                        {detail.stock.unitCost !== null
                          ? `${formatCurrency(detail.stock.unitCost)} / ${detail.stock.unit}`
                          : 'غير محدد'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span
                        className="kpi-value"
                        style={{ fontSize: '1.15rem' }}
                      >
                        {SHELF_LIFE_STATE_LABELS_AR[detail.stock.shelfLifeState]}
                      </span>
                      <span className="kpi-sub">
                        {detail.stock.allergenInfo
                          ? `حساسية: ${detail.stock.allergenInfo}`
                          : 'لا توجد تنبيهات حساسية'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="stock-preview-box" style={{ marginBottom: '1rem' }}>
                <div>
                  <strong>حالة التفعيل:</strong>{' '}
                  {detail.stock.isActive ? 'نشط' : 'موقوف'}
                </div>
                {!isKitchen && (
                  <div>
                    <strong>المورّد المعتمد:</strong>{' '}
                    {detail.stock.supplierName ?? 'غير محدد'}
                  </div>
                )}
                <div>
                  <strong>الصلاحية التقديرية:</strong>{' '}
                  {SHELF_LIFE_STATE_LABELS_AR[detail.stock.shelfLifeState]}
                  {detail.stock.daysUntilEstimatedExpiry !== null
                    ? ` (${detail.stock.daysUntilEstimatedExpiry} يوم)`
                    : ''}
                </div>
                <div>
                  <strong>آخر توريد:</strong>{' '}
                  {detail.stock.lastRestockedAt
                    ? new Date(detail.stock.lastRestockedAt).toLocaleString(
                        'ar-SY',
                        { dateStyle: 'short', timeStyle: 'short' },
                      )
                    : '—'}
                </div>
                <div>
                  <strong>آخر جرد فعلي:</strong>{' '}
                  {detail.stock.lastCountedAt
                    ? new Date(detail.stock.lastCountedAt).toLocaleString(
                        'ar-SY',
                        { dateStyle: 'short', timeStyle: 'short' },
                      )
                    : 'لم يُجرد بعد'}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                  marginBottom: '1rem',
                }}
              >
                {canManageInventory && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setShowThresholds((v) => !v)}
                  >
                    {showThresholds
                      ? 'إغلاق نموذج الحدود'
                      : 'تعديل حدود التنبيه والمستهدف'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-danger-outline"
                  onClick={() => setShowShortageForm((v) => !v)}
                >
                  {showShortageForm
                    ? 'إغلاق نموذج البلاغ'
                    : 'إرسال بلاغ نقص تشغيلي'}
                </button>
              </div>

              {showThresholds && canManageInventory && (
                <form
                  className="detail-drawer-panel"
                  style={{ marginBottom: '1.25rem', marginTop: 0 }}
                  onSubmit={(e) => void handleSaveThresholds(e)}
                >
                  <h3 style={{ marginTop: 0 }}>تحديث حدود التنبيه للمكون</h3>
                  <div className="form-grid-3">
                    <div className="field-group">
                      <label htmlFor="dt-critical">الحد الحرج</label>
                      <input
                        id="dt-critical"
                        type="number"
                        step="0.001"
                        min="0"
                        required
                        className="field-input ltr-input"
                        value={criticalThreshold}
                        onChange={(e) => setCriticalThreshold(e.target.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="dt-min">الحد الأدنى</label>
                      <input
                        id="dt-min"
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
                      <label htmlFor="dt-par">المستوى المستهدف (Par)</label>
                      <input
                        id="dt-par"
                        type="number"
                        step="0.001"
                        min="0"
                        required
                        className="field-input ltr-input"
                        value={targetParLevel}
                        onChange={(e) => setTargetParLevel(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="form-actions" style={{ marginTop: '0.85rem' }}>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={isSavingThresholds}
                    >
                      {isSavingThresholds ? 'جارٍ الحفظ…' : 'حفظ الحدود'}
                    </button>
                  </div>
                </form>
              )}

              {showShortageForm && (
                <form
                  className="detail-drawer-panel"
                  style={{ marginBottom: '1.25rem', marginTop: 0 }}
                  onSubmit={(e) => void handleSubmitShortage(e)}
                >
                  <h3 style={{ marginTop: 0 }}>بلاغ نقص تشغيلي للمكون</h3>
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="dt-urg">الأولوية</label>
                      <select
                        id="dt-urg"
                        className="field-select"
                        value={shortageUrgency}
                        onChange={(e) =>
                          setShortageUrgency(
                            e.target.value as 'low_stock' | 'out_of_stock',
                          )
                        }
                      >
                        <option value="low_stock">انخفاض مخزون</option>
                        <option value="out_of_stock">نفاد تام</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor="dt-station">المحطة</label>
                      <input
                        id="dt-station"
                        type="text"
                        className="field-input"
                        value={shortageStation}
                        onChange={(e) => setShortageStation(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field-group" style={{ marginTop: '0.7rem' }}>
                    <label htmlFor="dt-notes">التفاصيل *</label>
                    <textarea
                      id="dt-notes"
                      rows={2}
                      required
                      minLength={3}
                      className="field-textarea"
                      value={shortageNotes}
                      onChange={(e) => setShortageNotes(e.target.value)}
                    />
                  </div>
                  <div className="form-actions" style={{ marginTop: '0.8rem' }}>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={isSubmittingShortage}
                    >
                      {isSubmittingShortage ? 'جارٍ الإرسال…' : 'إرسال البلاغ'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )
        )}
      </section>

      {detail && (
        <section className="surface-card">
          <h2>
            الأصناف والوصفات المعتمدة على هذا المكون (
            {detail.dependentMenuItems.length})
          </h2>
          {detail.dependentMenuItems.length === 0 ? (
            <p className="muted-text" style={{ marginBottom: 0 }}>
              لا يدخل هذا المكون حالياً في أي وصفة معيارية ضمن قائمة الطعام.
            </p>
          ) : (
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الصنف</th>
                    <th>الكمية الصافية شاملة الهدر</th>
                    <th>الإلزامية</th>
                    <th>الحصص النظرية الممكنة</th>
                    <th>الحالة في القائمة</th>
                    <th>الوصفة</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.dependentMenuItems.map((dep) => (
                    <tr key={dep.menuItemId}>
                      <td>
                        <strong>{dep.nameAr}</strong>{' '}
                        <span className="field-hint">({dep.sku})</span>
                      </td>
                      <td>
                        {dep.effectiveQuantityPerPortion} {detail.stock.unit}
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
                      <td>
                        <AppLink
                          to={`/menu/items/${dep.menuItemId}/recipe`}
                          className="btn btn-sm btn-outline"
                        >
                          عرض الوصفة
                        </AppLink>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {detail && !isKitchen && (
        <section className="surface-card">
          <div className="surface-header">
            <h2 style={{ margin: 0 }}>
              آخر الحركات المسجلة لهذا المكون ({detail.recentMovements.length})
            </h2>
            <AppLink to="/inventory/movements" className="btn btn-sm btn-outline">
              دفتر الأستاذ الكامل
            </AppLink>
          </div>
          {detail.recentMovements.length === 0 ? (
            <p className="muted-text" style={{ marginBottom: 0 }}>
              لم تُسجّل أي حركة مخزنية لهذا المكون بعد.
            </p>
          ) : (
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>التوقيت</th>
                    <th>العملية</th>
                    <th>التغير</th>
                    <th>الرصيد قبل ← بعد</th>
                    <th>السبب / المرجع</th>
                    <th>المنفّذ</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.recentMovements.map((mov) => (
                    <tr key={mov.id}>
                      <td>
                        {new Date(mov.createdAt).toLocaleString('ar-SY', {
                          dateStyle: 'short',
                          timeStyle: 'medium',
                        })}
                      </td>
                      <td>{mov.operationalSubtypeLabelAr}</td>
                      <td>
                        <span
                          className={
                            mov.quantityDelta >= 0
                              ? 'delta-positive'
                              : 'delta-negative'
                          }
                        >
                          {mov.quantityDelta > 0
                            ? `+${mov.quantityDelta}`
                            : mov.quantityDelta}{' '}
                          {mov.unit}
                        </span>
                      </td>
                      <td>
                        {mov.onHandBefore} ← <strong>{mov.onHandAfter}</strong>{' '}
                        {mov.unit}
                      </td>
                      <td>
                        {mov.reason}
                        {mov.supplierName && (
                          <div className="field-hint">
                            المورّد: {mov.supplierName}
                            {mov.invoiceReference
                              ? ` • مرجع: ${mov.invoiceReference}`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td>{mov.performedByName ?? 'النظام'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
