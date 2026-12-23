import { useEffect, useState } from 'react'
import { AlertTriangle, Boxes, Clock, Wallet } from 'lucide-react'
import InventorySubnav from '../../components/InventorySubnav'
import { ResponsiveBarChart } from '../../components/ui/Charts'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchInventoryDashboardApi } from '../../services/inventoryService'
import type { InventoryDashboard } from '../../types/inventory'
import { formatDateTime, formatMoney } from '../../utils/format'

function formatCurrency(val: number): string {
  return formatMoney(val)
}


export default function InventoryDashboardPage() {
  const [dashboard, setDashboard] = useState<InventoryDashboard | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadDashboard = async () => {
      try {
        const data = await fetchInventoryDashboardApi()
        if (!cancelled) {
          setDashboard(data)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل مؤشرات لوحة المخزون والمستودع',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadDashboard()
    return () => {
      cancelled = true
    }
  }, [refreshTick])

  return (
    <div className="workspace-container" dir="rtl">
      <InventorySubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>لوحة قيادة المخزون والمستودع المركزي</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              متابعة لحظية لأرصدة المواد الأولية، التنبيهات الحرجة، الصلاحية التقديرية، التقييم المالي، وسجل الحركات الذرية.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <AppLink to="/inventory/operations" className="btn btn-sm btn-primary">
              + تسجيل حركة مخزنية
            </AppLink>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => {
                setIsLoading(true)
                setRefreshTick((t) => t + 1)
              }}
            >
              تحديث البيانات
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading && !dashboard ? (
          <p className="muted-text">جارٍ تحميل مؤشرات المستودع والتقييم المالي…</p>
        ) : (
          dashboard && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span className="kpi-label">المكونات الأولية النشطة</span>
                    <span className="kpi-icon kpi-icon-brand" aria-hidden="true">
                      <Boxes size={18} strokeWidth={1.9} />
                    </span>
                  </div>
                  <span className="kpi-value">
                    {dashboard.totalActiveIngredients}
                  </span>
                  <span className="kpi-sub">
                    إجمالي المسجل: {dashboard.totalTrackedIngredients} • رصيد طبيعي:{' '}
                    {dashboard.normalStockCount}
                  </span>
                </div>

                <div className="kpi-card">
                  <div className="kpi-head">
                    <span className="kpi-label">تنبيهات انخفاض ونفاد المخزون</span>
                    <span
                      className={`kpi-icon ${
                        dashboard.outOfStockCount + dashboard.criticalStockCount > 0
                          ? 'kpi-icon-danger'
                          : dashboard.lowStockCount > 0
                            ? 'kpi-icon-warning'
                            : 'kpi-icon-success'
                      }`}
                      aria-hidden="true"
                    >
                      <AlertTriangle size={18} strokeWidth={1.9} />
                    </span>
                  </div>
                  <span
                    className="kpi-value"
                    style={{
                      color:
                        dashboard.outOfStockCount + dashboard.criticalStockCount > 0
                          ? 'var(--danger)'
                          : dashboard.lowStockCount > 0
                            ? 'var(--warning)'
                            : 'var(--success)',
                    }}
                  >
                    {dashboard.lowStockCount +
                      dashboard.criticalStockCount +
                      dashboard.outOfStockCount}
                  </span>
                  <span className="kpi-sub">
                    نافد: {dashboard.outOfStockCount} • حرج:{' '}
                    {dashboard.criticalStockCount} • منخفض: {dashboard.lowStockCount}
                  </span>
                </div>

                <div className="kpi-card">
                  <div className="kpi-head">
                    <span className="kpi-label">مراقبة الصلاحية التقديرية</span>
                    <span className="kpi-icon kpi-icon-warning" aria-hidden="true">
                      <Clock size={18} strokeWidth={1.9} />
                    </span>
                  </div>
                  <span className="kpi-value">
                    {dashboard.expiringSoonCount + dashboard.expiredShelfLifeCount}
                  </span>
                  <span className="kpi-sub">
                    قرب الانتهاء (≤ 3 أيام): {dashboard.expiringSoonCount} • متجاوز:{' '}
                    {dashboard.expiredShelfLifeCount}
                  </span>
                </div>

                <div className="kpi-card">
                  <div className="kpi-head">
                    <span className="kpi-label">التقييم المالي للمخزون القائم</span>
                    <span className="kpi-icon kpi-icon-gold" aria-hidden="true">
                      <Wallet size={18} strokeWidth={1.9} />
                    </span>
                  </div>
                  <span className="kpi-value" style={{ fontSize: '1.35rem' }}>
                    {formatCurrency(dashboard.totalStockValuation)}
                  </span>
                  <span className="kpi-sub">
                    متاح: {formatCurrency(dashboard.availableStockValuation)} • مقترحات توريد:{' '}
                    {dashboard.pendingSuggestionsCount}
                  </span>
                </div>
              </div>

              <div className="schema-notice-box">
                <strong>آلية تتبع الصلاحية والدفعات:</strong>{' '}
                {dashboard.batchTrackingCapability.explanationAr}
              </div>
            </>
          )
        )}
      </section>

      <section className="quick-nav-grid">
        <AppLink to="/inventory/stock" className="quick-nav-card">
          <h3>أرصدة المكونات وحدود التنبيه</h3>
          <p>
            استعراض الكميات الفعلية والمتاحة لكل مكون وضبط الحد الأدنى والحد الحرج والمستوى المستهدف.
          </p>
        </AppLink>

        <AppLink to="/inventory/operations" className="quick-nav-card">
          <h3>استلام وصرف وهدر وتلف المخزون</h3>
          <p>
            تنفيذ عمليات التوريد، الصرف للمطبخ، وتسجيل التلف والهدر بمعاملات PostgreSQL ذرية مع تحويل الوحدات.
          </p>
        </AppLink>

        <AppLink to="/inventory/adjustments" className="quick-nav-card">
          <h3>الجرد الفعلي والتسويات التعويضية</h3>
          <p>
            مطابقة الجرد الفعلي للمستودع مع الرصيد الدفتري أو تسجيل تسويات يدوية موثقة دون المساس بالسجلات التاريخية.
          </p>
        </AppLink>

        <AppLink to="/inventory/alerts" className="quick-nav-card">
          <h3>التنبيهات وتكامل الوصفات (BOM)</h3>
          <p>
            متابعة بلاغات النقص، تأكيد التنبيهات، وحساب عدد الحصص القابلة للتحضير نظرياً لكل صنف في القائمة.
          </p>
        </AppLink>
      </section>

      {dashboard && (
        <div className="inventory-split-grid">
          <section className="surface-card">
            <div className="surface-header">
              <h2>أبرز التنبيهات النشطة ({dashboard.topAlerts.length})</h2>
              <AppLink to="/inventory/alerts" className="btn btn-sm btn-outline">
                جميع التنبيهات وتوفر الوصفات
              </AppLink>
            </div>

            {dashboard.topAlerts.length === 0 ? (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                لا توجد تنبيهات نقص أو صلاحية نشطة حالياً — جميع المكونات النشطة ضمن الحدود الآمنة.
              </p>
            ) : (
              <div className="alert-list-stack">
                {dashboard.topAlerts.slice(0, 6).map((alert) => (
                  <div
                    key={alert.alertKey}
                    className={`inventory-alert-card severity-${alert.severity}`}
                  >
                    <div>
                      <strong>{alert.titleAr}</strong>
                      <p
                        className="muted-text"
                        style={{ margin: '0.2rem 0 0', fontSize: '0.85rem' }}
                      >
                        {alert.detailAr}
                      </p>
                    </div>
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
                ))}
              </div>
            )}
          </section>

          <section className="surface-card">
            <div className="surface-header">
              <h2>ملخص الحركات (آخر 30 يوماً)</h2>
              <AppLink to="/inventory/reports" className="btn btn-sm btn-outline">
                التقارير المالية
              </AppLink>
            </div>

            {dashboard.movementSummaryLast30Days.length === 0 ? (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                لم تُسجّل حركات مخزنية خلال الثلاثين يوماً الماضية.
              </p>
            ) : (
              <div className="stack-md">
                <ResponsiveBarChart
                  height={185}
                  valueSuffix="ل.س"
                  data={dashboard.movementSummaryLast30Days.map((row) => ({
                    label: row.labelAr,
                    value: Math.abs(row.totalValuationImpact),
                    hint: `${row.transactionsCount} حركة`,
                  }))}
                />
                <div className="data-table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>نوع الحركة</th>
                        <th>العدد</th>
                        <th>صافي التغير</th>
                        <th>الأثر المالي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.movementSummaryLast30Days.map((row) => (
                        <tr key={row.transactionType}>
                          <td>{row.labelAr}</td>
                          <td>{row.transactionsCount}</td>
                          <td>
                            <span
                              className={
                                row.netQuantityDelta >= 0
                                  ? 'delta-positive'
                                  : 'delta-negative'
                              }
                            >
                              {row.netQuantityDelta > 0
                                ? `+${row.netQuantityDelta}`
                                : row.netQuantityDelta}
                            </span>
                          </td>
                          <td>{formatCurrency(row.totalValuationImpact)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {dashboard && (
        <section className="surface-card">
          <div className="surface-header">
            <h2>أحدث الحركات في دفتر الأستاذ المخزني</h2>
            <AppLink to="/inventory/movements" className="btn btn-sm btn-outline">
              سجل الحركات الكامل والأرصدة التاريخية
            </AppLink>
          </div>

          {dashboard.recentMovements.length === 0 ? (
            <p className="muted-text" style={{ marginBottom: 0 }}>
              لا توجد حركات مسجلة بعد في دفتر المخزون.
            </p>
          ) : (
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>المكون</th>
                    <th>العملية</th>
                    <th>التغير</th>
                    <th>الرصيد قبل ← بعد</th>
                    <th>السبب / المرجع</th>
                    <th>المنفّذ</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.recentMovements.map((mov) => (
                    <tr key={mov.id}>
                      <td>{formatDateTime(mov.createdAt)}</td>
                      <td>
                        <strong>{mov.ingredientNameAr}</strong>
                        <div className="field-hint">{mov.ingredientCode}</div>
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
                              ? ` • فاتورة: ${mov.invoiceReference}`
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
