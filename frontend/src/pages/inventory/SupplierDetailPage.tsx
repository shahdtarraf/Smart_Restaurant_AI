import { useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchSupplierDetailApi,
  reviewPurchaseSuggestionApi,
} from '../../services/inventoryService'
import {
  STOCK_STATUS_LABELS_AR,
  SUGGESTION_STATUS_LABELS_AR,
  type SupplierDetail,
} from '../../types/inventory'

function formatCurrency(val: number): string {
  return `${val.toLocaleString('ar-SY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ل.س`
}

export default function SupplierDetailPage({
  supplierName,
}: {
  supplierName: string
}) {
  const { user } = useAuth()
  const canApproveSuggestions =
    user?.role === 'manager' || user?.role === 'owner'

  const [detail, setDetail] = useState<SupplierDetail | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadDetail = async () => {
      setIsLoading(true)
      try {
        const res = await fetchSupplierDetailApi(supplierName)
        if (!cancelled) {
          setDetail(res)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بطاقة وتقييم المورّد',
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
  }, [supplierName, refreshTick])

  const handleReviewSuggestion = async (
    id: string,
    status: 'approved' | 'rejected',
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
            <h1>
              {detail
                ? `بطاقة وتقييم المورّد: ${detail.summary.supplierName}`
                : `تفاصيل المورّد: ${supplierName}`}
            </h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              مؤشرات التقييم الحتمي، المكونات المرتبطة بالمورّد، سجل التوريدات الفعلي، ومقترحات الشراء المرتبطة به.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <AppLink
              to="/inventory/suppliers"
              className="btn btn-sm btn-outline"
            >
              العودة إلى دليل المورّدين
            </AppLink>
            <AppLink
              to="/inventory/operations?tab=receive"
              className="btn btn-sm btn-primary"
            >
              + تسجيل توريد جديد
            </AppLink>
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
          <p className="muted-text">جارٍ تحميل بيانات وتقييم المورّد…</p>
        ) : (
          detail && (
            <>
              <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">تقييم الأداء الحتمي للمورّد</span>
                  <span className="kpi-value">
                    {detail.summary.totalReceivedTransactions > 0
                      ? `${detail.summary.evaluation.score} / 100`
                      : '—'}
                  </span>
                  <span className="kpi-sub">
                    التصنيف: <strong>{detail.summary.evaluation.ratingLabelAr}</strong>
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">إجمالي التوريدات وقيمتها</span>
                  <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                    {formatCurrency(detail.summary.totalReceivedValuation)}
                  </span>
                  <span className="kpi-sub">
                    عدد التوريدات: {detail.summary.totalReceivedTransactions} • متوسط التوريد:{' '}
                    {formatCurrency(detail.summary.evaluation.averageDeliveryValue)}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">سلامة وتوفر مكونات المورّد</span>
                  <span className="kpi-value">
                    {detail.summary.evaluation.healthyStockRatioPct}%
                  </span>
                  <span className="kpi-sub">
                    إجمالي المكونات: {detail.summary.ingredientsCount} • منخفض/نافد:{' '}
                    {detail.summary.evaluation.lowOrOutIngredientsCount}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">حوادث التلف والهدر (90 يوماً)</span>
                  <span className="kpi-value">
                    {detail.summary.evaluation.wasteEventsCountOnSuppliedItems}
                  </span>
                  <span className="kpi-sub">
                    آخر توريد:{' '}
                    {detail.summary.lastDeliveryAt
                      ? new Date(detail.summary.lastDeliveryAt).toLocaleDateString(
                          'ar-SY',
                        )
                      : 'لا يوجد'}
                  </span>
                </div>
              </div>

              <div className="schema-notice-box" style={{ marginTop: 0 }}>
                <strong>منهجية التقييم:</strong>{' '}
                {detail.summary.evaluation.evaluationNoteAr}
              </div>
            </>
          )
        )}
      </section>

      {detail && (
        <section className="surface-card">
          <h2>المكونات المورّدة عبر {detail.summary.supplierName} ({detail.summary.ingredients.length})</h2>
          {detail.summary.ingredients.length === 0 ? (
            <p className="muted-text" style={{ marginBottom: 0 }}>
              لا توجد مكونات مسندة حالياً لهذا المورّد في الدليل.
            </p>
          ) : (
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>المكون</th>
                    <th>الرصيد المتاح</th>
                    <th>تكلفة الوحدة</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.summary.ingredients.map((ing) => (
                    <tr key={ing.ingredientId}>
                      <td>
                        <strong>{ing.nameAr}</strong>{' '}
                        <span className="field-hint">({ing.code})</span>
                      </td>
                      <td>
                        {ing.availableQty} {ing.unit}
                      </td>
                      <td>{formatCurrency(ing.unitCost)}</td>
                      <td>
                        <span className={`status-badge status-${ing.stockStatus}`}>
                          {STOCK_STATUS_LABELS_AR[ing.stockStatus]}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <AppLink
                            to={`/inventory/stock/${ing.ingredientId}`}
                            className="btn btn-sm btn-outline"
                          >
                            بطاقة المكون
                          </AppLink>
                          <AppLink
                            to={`/inventory/operations?ingredientId=${ing.ingredientId}&tab=receive`}
                            className="btn btn-sm btn-primary"
                          >
                            توريد
                          </AppLink>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {detail && (
        <div className="inventory-split-grid">
          <section className="surface-card">
            <h2>سجل التوريدات المستلمة ({detail.recentDeliveries.length})</h2>
            {detail.recentDeliveries.length === 0 ? (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                لا توجد توريدات مسجلة لهذا المورّد حتى الآن.
              </p>
            ) : (
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>المكون</th>
                      <th>الكمية</th>
                      <th>القيمة</th>
                      <th>المرجع</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.recentDeliveries.map((rx) => (
                      <tr key={rx.id}>
                        <td>
                          {new Date(rx.createdAt).toLocaleString('ar-SY', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td>
                          <strong>{rx.ingredientNameAr}</strong>
                        </td>
                        <td>
                          <span className="delta-positive">
                            +{rx.quantityDelta} {rx.unit}
                          </span>
                        </td>
                        <td>
                          {rx.totalMovementCost !== null
                            ? formatCurrency(rx.totalMovementCost)
                            : '—'}
                        </td>
                        <td>{rx.invoiceReference ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="surface-card">
            <h2>
              مقترحات الشراء المرتبطة ({detail.relatedPurchaseSuggestions.length})
            </h2>
            {detail.relatedPurchaseSuggestions.length === 0 ? (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                لا توجد مقترحات إعادة توريد مفتوحة لمكونات هذا المورّد.
              </p>
            ) : (
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>المكون</th>
                      <th>الكمية المقترحة</th>
                      <th>التكلفة</th>
                      <th>الحالة</th>
                      {canApproveSuggestions && <th>القرار</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.relatedPurchaseSuggestions.map((sug) => (
                      <tr key={sug.id}>
                        <td>
                          <strong>{sug.ingredientNameAr}</strong>
                        </td>
                        <td>
                          {sug.suggestedQty} {sug.unit}
                        </td>
                        <td>{formatCurrency(sug.estimatedCost)}</td>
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
                                    void handleReviewSuggestion(sug.id, 'approved')
                                  }
                                >
                                  اعتماد
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger-outline"
                                  onClick={() =>
                                    void handleReviewSuggestion(sug.id, 'rejected')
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
      )}
    </div>
  )
}
