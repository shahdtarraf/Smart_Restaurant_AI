import { type FormEvent, useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useAuth } from '../../context/useAuth'
import { ApiError } from '../../services/api'
import {
  acknowledgeInventoryAlertApi,
  fetchBomAvailabilityApi,
  fetchInventoryAlertHistoryApi,
  fetchInventoryAlertsApi,
  fetchInventoryStockApi,
  submitKitchenShortageReportApi,
} from '../../services/inventoryService'
import {
  type InventoryAlertHistoryItem,
  type InventoryAlertItem,
  type InventoryStockItem,
  type MenuBomAvailabilityItem,
  STOCK_STATUS_LABELS_AR,
} from '../../types/inventory'

export default function InventoryAlertsPage() {
  const { user } = useAuth()
  const isKitchen = user?.role === 'kitchen_staff'
  const canAcknowledge =
    user?.role === 'inventory_officer' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [alerts, setAlerts] = useState<InventoryAlertItem[]>([])
  const [bomItems, setBomItems] = useState<MenuBomAvailabilityItem[]>([])
  const [history, setHistory] = useState<InventoryAlertHistoryItem[]>([])
  const [ingredients, setIngredients] = useState<InventoryStockItem[]>([])

  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // تأكيد استلام تنبيه
  const [ackTargetId, setAckTargetId] = useState<string | null>(null)
  const [ackNote, setAckNote] = useState('')
  const [isAcknowledging, setIsAcknowledging] = useState(false)

  // إرسال بلاغ نقص من المطبخ
  const [shortageIngredientId, setShortageIngredientId] = useState('')
  const [shortageUrgency, setShortageUrgency] = useState<
    'low_stock' | 'out_of_stock'
  >('low_stock')
  const [shortageStation, setShortageStation] = useState('المطبخ الرئيسي')
  const [shortageNotes, setShortageNotes] = useState('')
  const [isSubmittingShortage, setIsSubmittingShortage] = useState(false)

  useEffect(() => {
    let cancelled = false

    const loadAll = async () => {
      setIsLoading(true)
      try {
        const [alertsRes, bomRes, stockRes, historyRes] = await Promise.all([
          fetchInventoryAlertsApi(),
          fetchBomAvailabilityApi(),
          fetchInventoryStockApi({ isActive: true, page: 1, pageSize: 100 }),
          canAcknowledge
            ? fetchInventoryAlertHistoryApi()
            : Promise.resolve([]),
        ])

        if (!cancelled) {
          setAlerts(alertsRes)
          setBomItems(bomRes)
          setIngredients(stockRes.items)
          setHistory(historyRes)
          if (stockRes.items.length > 0 && !shortageIngredientId) {
            setShortageIngredientId(stockRes.items[0].ingredientId)
          }
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل التنبيهات وتوفر الوصفات',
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
  }, [refreshTick, canAcknowledge, shortageIngredientId])

  const handleAcknowledge = async (ingredientId: string) => {
    setIsAcknowledging(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await acknowledgeInventoryAlertApi(
        ingredientId,
        ackNote.trim() || null,
      )
      setSuccessMsg('تم توثيق استلام ومعالجة التنبيه في سجل التدقيق بنجاح.')
      setAckTargetId(null)
      setAckNote('')
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تأكيد استلام التنبيه',
      )
    } finally {
      setIsAcknowledging(false)
    }
  }

  const handleShortageReport = async (e: FormEvent) => {
    e.preventDefault()
    if (!shortageIngredientId) return
    setIsSubmittingShortage(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await submitKitchenShortageReportApi({
        ingredientId: shortageIngredientId,
        urgency: shortageUrgency,
        station: shortageStation.trim() || null,
        notes: shortageNotes.trim(),
      })
      setSuccessMsg('تم تسجيل وإرسال بلاغ النقص التشغيلي بنجاح.')
      setShortageNotes('')
      setRefreshTick((t) => t + 1)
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
            <h1>تنبيهات المخزون وتأثيرها على توفر الوصفات (BOM)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              مراقبة حدود المخزون الأدنى والحرج والنفاد والصلاحية التقديرية، مع حساب الحصص القابلة للتحضير نظرياً لكل صنف في القائمة دون خصم تلقائي عند الطلب.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => setRefreshTick((t) => t + 1)}
          >
            تحديث التنبيهات
          </button>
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

        <h2>التنبيهات النشطة ({alerts.length})</h2>
        {isLoading ? (
          <p className="muted-text">جارٍ فحص حدود المخزون والصلاحية…</p>
        ) : alerts.length === 0 ? (
          <p className="muted-text">
            لا توجد تنبيهات نشطة حالياً — جميع المواد الأولية ضمن المستويات الآمنة.
          </p>
        ) : (
          <div className="alert-list-stack">
            {alerts.map((alert) => (
              <div
                key={alert.alertKey}
                className={`inventory-alert-card severity-${alert.severity}`}
              >
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong>{alert.titleAr}</strong>
                    <span
                      className={`status-badge ${
                        alert.severity === 'critical'
                          ? 'status-critical'
                          : 'status-low'
                      }`}
                    >
                      {alert.severity === 'critical' ? 'حرج' : 'تحذير'}
                    </span>
                  </div>
                  <p
                    className="muted-text"
                    style={{ margin: '0.25rem 0 0.25rem' }}
                  >
                    {alert.detailAr}
                  </p>
                  {alert.acknowledgedAt && (
                    <div className="field-hint">
                      آخر تأكيد اطلاع:{' '}
                      {new Date(alert.acknowledgedAt).toLocaleString('ar-SY', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                      {alert.acknowledgedByName
                        ? ` بواسطة ${alert.acknowledgedByName}`
                        : ''}
                    </div>
                  )}

                  {ackTargetId === alert.ingredientId && canAcknowledge && (
                    <div
                      style={{
                        marginTop: '0.65rem',
                        display: 'flex',
                        gap: '0.45rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <input
                        type="text"
                        className="field-input"
                        style={{ maxWidth: '340px' }}
                        placeholder="ملاحظة الإجراء المتخذ (اختياري)…"
                        value={ackNote}
                        onChange={(e) => setAckNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={isAcknowledging}
                        onClick={() =>
                          void handleAcknowledge(alert.ingredientId)
                        }
                      >
                        {isAcknowledging ? 'جارٍ التوثيق…' : 'حفظ التأكيد'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setAckTargetId(null)}
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>

                {canAcknowledge && ackTargetId !== alert.ingredientId && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => {
                      setAckTargetId(alert.ingredientId)
                      setAckNote('')
                    }}
                  >
                    تأكيد استلام التنبيه
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h2>تأثير المخزون الحي على توفر الوصفات والحصص النظرية (BOM)</h2>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              يحسب النظام عدد الحصص القابلة للتحضير نظرياً من الأرصدة المتاحة الفعلية، ويحدد المكون المُقيِّد والأصناف المتأثرة بانخفاض المخزون.
            </p>
          </div>
        </div>

        {bomItems.length === 0 ? (
          <p className="muted-text">لا توجد أصناف مسجلة في قائمة الطعام بعد.</p>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الصنف</th>
                  <th>الفئة</th>
                  <th>الحصص النظرية الممكنة</th>
                  <th>المكون المُقيِّد (Limiting)</th>
                  <th>مكونات منخفضة أو نافدة تؤثر على الصنف</th>
                  <th>حالة الصنف</th>
                </tr>
              </thead>
              <tbody>
                {bomItems.map((item) => (
                  <tr key={item.menuItemId}>
                    <td>
                      <strong>{item.nameAr}</strong>
                      <div className="field-hint">{item.sku}</div>
                    </td>
                    <td>{item.categoryNameAr}</td>
                    <td>
                      {item.theoreticalPreparablePortions === null ? (
                        <span className="field-hint">بلا وصفة إلزامية</span>
                      ) : (
                        <strong
                          style={{
                            color:
                              item.theoreticalPreparablePortions === 0
                                ? 'var(--danger)'
                                : item.theoreticalPreparablePortions <= 5
                                  ? 'var(--warning)'
                                  : 'var(--success)',
                          }}
                        >
                          {item.theoreticalPreparablePortions} حصة
                        </strong>
                      )}
                    </td>
                    <td>
                      {item.limitingIngredient ? (
                        <>
                          {item.limitingIngredient.nameAr}
                          <div className="field-hint">
                            متاح: {item.limitingIngredient.availableQty} / مطلوب:{' '}
                            {item.limitingIngredient.requiredPerPortion}{' '}
                            {item.limitingIngredient.unit}
                          </div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {item.lowStockIngredients.length === 0 ? (
                        <span className="field-hint">جميع مكوناته طبيعية</span>
                      ) : (
                        item.lowStockIngredients.map((ing) => (
                          <span
                            key={ing.ingredientId}
                            className={`status-badge status-${ing.stockStatus}`}
                            style={{
                              marginLeft: '0.35rem',
                              marginBottom: '0.25rem',
                            }}
                          >
                            {ing.nameAr} ({STOCK_STATUS_LABELS_AR[ing.stockStatus]}
                            )
                          </span>
                        ))
                      )}
                    </td>
                    <td>
                      <span
                        className={`status-badge ${
                          item.isMenuMarkedAvailable && item.canPrepareAtLeastOne
                            ? 'status-normal'
                            : 'status-critical'
                        }`}
                      >
                        {item.isMenuMarkedAvailable && item.canPrepareAtLeastOne
                          ? 'جاهز للتحضير'
                          : 'غير كافٍ / متوقف'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="inventory-split-grid">
        <section className="surface-card">
          <h2>إرسال بلاغ نقص تشغيلي فوري من المطبخ</h2>
          <p className="muted-text">
            يُستخدم من قِبل طاقم المطبخ أو المشرفين لإشعار مسؤول المخزون والإدارة بنقص أي مكون أثناء التشغيل.
          </p>

          <form
            className="form-stack"
            onSubmit={(e) => void handleShortageReport(e)}
          >
            <div className="field-group">
              <label htmlFor="al-ing">المكون *</label>
              <select
                id="al-ing"
                className="field-select"
                value={shortageIngredientId}
                onChange={(e) => setShortageIngredientId(e.target.value)}
                required
              >
                {ingredients.map((i) => (
                  <option key={i.ingredientId} value={i.ingredientId}>
                    {i.nameAr} — متاح: {i.availableQty} {i.unit}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="al-urg">درجة الإلحاح</label>
                <select
                  id="al-urg"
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
                <label htmlFor="al-st">المحطة</label>
                <input
                  id="al-st"
                  type="text"
                  className="field-input"
                  value={shortageStation}
                  onChange={(e) => setShortageStation(e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="al-note">تفاصيل البلاغ *</label>
              <textarea
                id="al-note"
                rows={2}
                required
                minLength={3}
                className="field-textarea"
                value={shortageNotes}
                onChange={(e) => setShortageNotes(e.target.value)}
                placeholder="مثال: الكمية في محطة العجين تكفي لأقل من ساعة عمل…"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmittingShortage || ingredients.length === 0}
            >
              {isSubmittingShortage ? 'جارٍ الإرسال…' : 'إرسال بلاغ النقص'}
            </button>
          </form>
        </section>

        {!isKitchen && (
          <section className="surface-card">
            <h2>سجل البلاغات وتأكيدات التنبيه ({history.length})</h2>
            {history.length === 0 ? (
              <p className="muted-text">
                لا توجد سجلات تأكيد أو بلاغات سابقة بعد.
              </p>
            ) : (
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>البيان</th>
                      <th>المبلِّغ / المعالِج</th>
                      <th>الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.slice(0, 12).map((h) => (
                      <tr key={h.notificationId}>
                        <td>
                          {new Date(h.createdAt).toLocaleString('ar-SY', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td>
                          <strong>{h.titleAr}</strong>
                          <div className="field-hint">{h.messageAr}</div>
                        </td>
                        <td>{h.reportedOrActedByName ?? 'النظام'}</td>
                        <td>
                          <span
                            className={`status-badge ${
                              h.isAcknowledged ? 'status-normal' : 'status-low'
                            }`}
                          >
                            {h.isAcknowledged ? 'مؤكد' : 'بانتظار المعالجة'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
