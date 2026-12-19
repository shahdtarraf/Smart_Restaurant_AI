import { type FormEvent, useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  assignSupplierToIngredientsApi,
  fetchInventoryMovementsApi,
  fetchInventoryStockApi,
  fetchPurchaseSuggestionsApi,
  fetchSuppliersApi,
  reviewPurchaseSuggestionApi,
  syncPurchaseSuggestionsApi,
} from '../../services/inventoryService'
import {
  type InventoryMovement,
  type InventoryStockItem,
  type PurchaseSuggestion,
  SUGGESTION_STATUS_LABELS_AR,
  type SupplierSummary,
} from '../../types/inventory'

export default function SuppliersProcurementPage() {
  const { user } = useAuth()
  const canApproveSuggestions =
    user?.role === 'manager' || user?.role === 'owner'

  const [suppliers, setSuppliers] = useState<SupplierSummary[]>([])
  const [receivingHistory, setReceivingHistory] = useState<InventoryMovement[]>(
    [],
  )
  const [suggestions, setSuggestions] = useState<PurchaseSuggestion[]>([])
  const [allIngredients, setAllIngredients] = useState<InventoryStockItem[]>([])

  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // إسناد مورّد للمكونات وفق المخطط المنشور (ingredients.supplier_name)
  const [assignSupplierName, setAssignSupplierName] = useState('')
  const [assignIngredientIds, setAssignIngredientIds] = useState<string[]>([])
  const [isAssigning, setIsAssigning] = useState(false)
  const [isSyncingSuggestions, setIsSyncingSuggestions] = useState(false)

  useEffect(() => {
    let cancelled = false

    const loadAll = async () => {
      setIsLoading(true)
      try {
        const [supRes, movRes, sugRes, stockRes] = await Promise.all([
          fetchSuppliersApi(),
          fetchInventoryMovementsApi({
            transactionType: 'restock',
            supplierName: selectedSupplierFilter || undefined,
            page: 1,
            pageSize: 25,
          }),
          fetchPurchaseSuggestionsApi(),
          fetchInventoryStockApi({ page: 1, pageSize: 100 }),
        ])
        if (!cancelled) {
          setSuppliers(supRes)
          setReceivingHistory(movRes.items)
          setSuggestions(sugRes)
          setAllIngredients(stockRes.items)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بيانات المورّدين وسجل التوريد',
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
  }, [selectedSupplierFilter, refreshTick])

  const toggleIngredientSelection = (id: string) => {
    setAssignIngredientIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleAssignSupplier = async (e: FormEvent) => {
    e.preventDefault()
    if (assignIngredientIds.length === 0) {
      setErrorMsg('يرجى اختيار مكون واحد على الأقل لربطه بالمورّد')
      return
    }
    setIsAssigning(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const res = await assignSupplierToIngredientsApi({
        supplierName: assignSupplierName.trim(),
        ingredientIds: assignIngredientIds,
      })
      setSuccessMsg(
        `تم ربط المورّد "${res.supplierName}" بـ (${res.updatedCount}) مكون بنجاح.`,
      )
      setAssignSupplierName('')
      setAssignIngredientIds([])
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إسناد المورّد للمكونات',
      )
    } finally {
      setIsAssigning(false)
    }
  }

  const handleSyncSuggestions = async () => {
    setIsSyncingSuggestions(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const list = await syncPurchaseSuggestionsApi()
      setSuggestions(list)
      setSuccessMsg(
        'تمت مزامنة مقترحات إعادة التوريد الحتمية استناداً إلى حدود المخزون الحالية.',
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر توليد مقترحات إعادة التوريد',
      )
    } finally {
      setIsSyncingSuggestions(false)
    }
  }

  const handleReviewSuggestion = async (
    id: string,
    status: 'approved' | 'ordered' | 'received' | 'rejected',
  ) => {
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await reviewPurchaseSuggestionApi(id, { status })
      setSuccessMsg(
        `تم تحديث حالة مقترح التوريد إلى "${SUGGESTION_STATUS_LABELS_AR[status]}".`,
      )
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحديث حالة مقترح التوريد',
      )
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <InventorySubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>سجل المورّدين، استلام التوريدات، ومقترحات الشراء</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              إدارة المورّدين المعتمدين وفق المخطط المنشور (`ingredients.supplier_name` وحركات الاستلام الموثقة)، ومتابعة تاريخ التوريدات ومقترحات إعادة التعبئة الحتمية.
            </p>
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

        <h2>دليل المورّدين النشطين ({suppliers.length})</h2>
        {isLoading ? (
          <p className="muted-text">جارٍ تحميل ملخصات المورّدين…</p>
        ) : suppliers.length === 0 ? (
          <p className="muted-text">
            لم يُربط أي مكون بمورّد بعد — استخدم نموذج ربط المورّدين أدناه أو سجّل عملية استلام مع ذكر اسم المورّد.
          </p>
        ) : (
          <div className="supplier-cards-grid">
            {suppliers.map((sup) => (
              <div key={sup.supplierName} className="supplier-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <h3 style={{ margin: 0 }}>{sup.supplierName}</h3>
                  <span className="role-pill pill-brand">
                    {sup.ingredientsCount} مكونات
                  </span>
                </div>
                <div className="field-hint">
                  عمليات التوريد المستلمة: {sup.totalReceivedTransactions} • إجمالي قيمة التوريدات:{' '}
                  <strong>
                    {sup.totalReceivedValuation.toLocaleString('ar-SY', {
                      minimumFractionDigits: 2,
                    })}{' '}
                    ل.س
                  </strong>
                </div>
                <div className="field-hint">
                  آخر توريد:{' '}
                  {sup.lastDeliveryAt
                    ? new Date(sup.lastDeliveryAt).toLocaleString('ar-SY', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })
                    : 'لا توجد توريدات مسجلة بعد'}
                </div>
                <div className="field-hint">
                  التقييم الحتمي:{' '}
                  <strong>
                    {sup.totalReceivedTransactions > 0
                      ? `${sup.evaluation.score}/100 (${sup.evaluation.ratingLabelAr})`
                      : sup.evaluation.ratingLabelAr}
                  </strong>{' '}
                  • سلامة المخزون: {sup.evaluation.healthyStockRatioPct}%
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <AppLink
                    to={`/inventory/suppliers/${encodeURIComponent(sup.supplierName)}`}
                    className="btn btn-sm btn-primary"
                  >
                    تفاصيل وتقييم المورّد
                  </AppLink>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() =>
                      setSelectedSupplierFilter(
                        selectedSupplierFilter === sup.supplierName
                          ? ''
                          : sup.supplierName,
                      )
                    }
                  >
                    {selectedSupplierFilter === sup.supplierName
                      ? 'إلغاء التصفية'
                      : 'تصفية التوريدات'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="inventory-split-grid">
        <section className="surface-card">
          <h2>ربط مورّد بمواد أولية</h2>
          <form
            className="form-stack"
            onSubmit={(e) => void handleAssignSupplier(e)}
          >
            <div className="field-group">
              <label htmlFor="sup-name">اسم المورّد المعتمد *</label>
              <input
                id="sup-name"
                type="text"
                required
                minLength={2}
                className="field-input"
                value={assignSupplierName}
                onChange={(e) => setAssignSupplierName(e.target.value)}
                placeholder="مثال: شركة مطاحن وحبوب الشام"
              />
            </div>

            <div className="field-group">
              <label>اختر المكونات المرتبطة بهذا المورّد *</label>
              <div
                style={{
                  maxHeight: '190px',
                  overflowY: 'auto',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: '8px',
                  padding: '0.6rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.4rem',
                }}
              >
                {allIngredients.map((ing) => (
                  <label
                    key={ing.ingredientId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      fontSize: '0.88rem',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={assignIngredientIds.includes(ing.ingredientId)}
                      onChange={() =>
                        toggleIngredientSelection(ing.ingredientId)
                      }
                    />
                    <span>
                      {ing.nameAr} ({ing.code})
                      {ing.supplierName ? ` — حالياً: ${ing.supplierName}` : ''}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isAssigning}
            >
              {isAssigning ? 'جارٍ الحفظ…' : 'اعتماد ربط المورّد بالمكونات'}
            </button>
          </form>
        </section>

        <section className="surface-card">
          <div className="surface-header">
            <div>
              <h2 style={{ margin: 0 }}>
                توصيات إعادة التوريد الحتمية ({suggestions.length})
              </h2>
              <span className="field-hint">
                يعتمد الاعتماد النهائي على إشراف المدير أو المالك
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isSyncingSuggestions}
              onClick={() => void handleSyncSuggestions()}
            >
              {isSyncingSuggestions
                ? 'جارٍ الفحص…'
                : 'فحص النواقص وتوليد مقترحات'}
            </button>
          </div>

          {suggestions.length === 0 ? (
            <p className="muted-text">
              لا توجد مقترحات شراء قائمة حالياً — اضغط &quot;فحص النواقص&quot; لتوليد مقترحات للمكونات المنخفضة.
            </p>
          ) : (
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>المكون</th>
                    <th>الكمية المقترحة</th>
                    <th>التكلفة التقديرية</th>
                    <th>الحالة</th>
                    {canApproveSuggestions && <th>قرار الإدارة</th>}
                  </tr>
                </thead>
                <tbody>
                  {suggestions.map((sug) => (
                    <tr key={sug.id}>
                      <td>
                        <strong>{sug.ingredientNameAr}</strong>
                        <div className="field-hint">
                          المتاح: {sug.currentAvailableQty} {sug.unit}
                          {sug.supplierName ? ` • ${sug.supplierName}` : ''}
                        </div>
                      </td>
                      <td>
                        {sug.suggestedQty} {sug.unit}
                      </td>
                      <td>
                        {sug.estimatedCost.toLocaleString('ar-SY', {
                          minimumFractionDigits: 2,
                        })}{' '}
                        ل.س
                      </td>
                      <td>
                        <span className="role-pill pill-neutral">
                          {SUGGESTION_STATUS_LABELS_AR[sug.status]}
                        </span>
                      </td>
                      {canApproveSuggestions && (
                        <td>
                          {sug.status === 'pending' ? (
                            <div style={{ display: 'flex', gap: '0.3rem' }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() =>
                                  void handleReviewSuggestion(
                                    sug.id,
                                    'approved',
                                  )
                                }
                              >
                                اعتماد
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger-outline"
                                onClick={() =>
                                  void handleReviewSuggestion(
                                    sug.id,
                                    'rejected',
                                  )
                                }
                              >
                                رفض
                              </button>
                            </div>
                          ) : (
                            <span className="field-hint">
                              {sug.reviewedByName ?? 'تمت المراجعة'}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="surface-card">
        <div className="surface-header">
          <h2>
            سجل استلام التوريدات المرتبطة بالمورّدين
            {selectedSupplierFilter ? ` — (${selectedSupplierFilter})` : ''}
          </h2>
          {selectedSupplierFilter && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => setSelectedSupplierFilter('')}
            >
              عرض جميع المورّدين
            </button>
          )}
        </div>

        {receivingHistory.length === 0 ? (
          <p className="muted-text">
            لا توجد سجلات استلام مطابقة حالياً.
          </p>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>المكون</th>
                  <th>الكمية المستلمة</th>
                  <th>المورّد</th>
                  <th>مرجع الفاتورة</th>
                  <th>إجمالي قيمة الاستلام</th>
                  <th>المستلِم</th>
                </tr>
              </thead>
              <tbody>
                {receivingHistory.map((rx) => (
                  <tr key={rx.id}>
                    <td>
                      {new Date(rx.createdAt).toLocaleString('ar-SY', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td>
                      <strong>{rx.ingredientNameAr}</strong> ({rx.ingredientCode}
                      )
                    </td>
                    <td>
                      <span className="delta-positive">
                        +{rx.quantityDelta} {rx.unit}
                      </span>
                    </td>
                    <td>{rx.supplierName ?? 'غير محدد'}</td>
                    <td>{rx.invoiceReference ?? '—'}</td>
                    <td>
                      {rx.totalMovementCost !== null
                        ? `${rx.totalMovementCost.toLocaleString('ar-SY', {
                            minimumFractionDigits: 2,
                          })} ل.س`
                        : '—'}
                    </td>
                    <td>{rx.performedByName ?? 'النظام'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
