import { type FormEvent, useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { useAuth } from '../../context/useAuth'
import { ApiError } from '../../services/api'
import {
  fetchInventoryValuationReportApi,
  saveInventoryReportSnapshotApi,
} from '../../services/inventoryService'
import {
  type InventoryValuationReport,
  STOCK_STATUS_LABELS_AR,
} from '../../types/inventory'

function formatCurrency(val: number): string {
  return `${val.toLocaleString('ar-SY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ل.س`
}

export default function InventoryReportsPage() {
  const { user } = useAuth()
  const canSaveSnapshots =
    user?.role === 'manager' || user?.role === 'owner'

  const [periodStart, setPeriodStart] = useState(() =>
    new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
  )
  const [periodEnd, setPeriodEnd] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [report, setReport] = useState<InventoryValuationReport | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const [reportTitleAr, setReportTitleAr] = useState(
    'تقرير تقييم المخزون وحركة المستودع الشهري',
  )
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false)

  useEffect(() => {
    let cancelled = false

    const loadReport = async () => {
      setIsLoading(true)
      try {
        const data = await fetchInventoryValuationReportApi({
          periodStart,
          periodEnd,
        })
        if (!cancelled) {
          setReport(data)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل تقرير تقييم المخزون',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void loadReport()
    return () => {
      cancelled = true
    }
  }, [periodStart, periodEnd, refreshTick])

  const handleSaveSnapshot = async (e: FormEvent) => {
    e.preventDefault()
    setIsSavingSnapshot(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const saved = await saveInventoryReportSnapshotApi({
        titleAr: reportTitleAr.trim(),
        periodStart,
        periodEnd,
        exportFormat: 'json',
      })
      setSuccessMsg(
        `تم حفظ نسخة رسمية من التقرير "${saved.titleAr}" في أرشيف التقارير الإدارية.`,
      )
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ نسخة التقرير',
      )
    } finally {
      setIsSavingSnapshot(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <InventorySubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>تقارير التقييم المالي للمخزون وحركة الفاقد والتوريد</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              تحليل مالي وتشغيلي دقيق لأرصدة المواد الأولية، تكلفة التوريدات المستلمة، وتكلفة الهدر والتلف خلال الفترة المحددة.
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

        <div className="filter-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <label htmlFor="rep-start" style={{ fontWeight: 600 }}>
              من تاريخ:
            </label>
            <input
              id="rep-start"
              type="date"
              className="field-input ltr-input"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <label htmlFor="rep-end" style={{ fontWeight: 600 }}>
              إلى تاريخ:
            </label>
            <input
              id="rep-end"
              type="date"
              className="field-input ltr-input"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
            />
          </div>
        </div>

        {isLoading && !report ? (
          <p className="muted-text">جارٍ احتساب التقييم المالي ومجاميع الفترة…</p>
        ) : (
          report && (
            <>
              <div className="kpi-grid" style={{ marginBottom: '1.25rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">إجمالي قيمة المخزون الفعلي</span>
                  <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                    {formatCurrency(report.totals.totalOnHandValuation)}
                  </span>
                  <span className="kpi-sub">
                    عبر {report.totals.activeIngredients} مكون نشط
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">قيمة المخزون المتاح غير المحجوز</span>
                  <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                    {formatCurrency(report.totals.totalAvailableValuation)}
                  </span>
                  <span className="kpi-sub">
                    منخفض أو نافد: {report.totals.lowOrOutCount} مكون
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">تكلفة التوريدات خلال الفترة</span>
                  <span
                    className="kpi-value"
                    style={{ fontSize: '1.3rem', color: 'var(--brand-primary)' }}
                  >
                    {formatCurrency(report.totals.totalReceivedCostInPeriod)}
                  </span>
                </div>

                <div className="kpi-card">
                  <span className="kpi-label">تكلفة الهدر والتلف خلال الفترة</span>
                  <span
                    className="kpi-value"
                    style={{
                      fontSize: '1.3rem',
                      color:
                        report.totals.totalWasteAndDamageCostInPeriod > 0
                          ? 'var(--danger)'
                          : 'var(--text-primary)',
                    }}
                  >
                    {formatCurrency(
                      report.totals.totalWasteAndDamageCostInPeriod,
                    )}
                  </span>
                </div>
              </div>

              <h2>تفصيل الحركات خلال الفترة ({periodStart} ← {periodEnd})</h2>
              {report.movementBreakdown.length === 0 ? (
                <p className="muted-text">
                  لا توجد حركات مسجلة ضمن النطاق الزمني المحدد.
                </p>
              ) : (
                <div className="data-table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>فئة القيد</th>
                        <th>عدد الحركات</th>
                        <th>إجمالي الكميات المطلقة</th>
                        <th>القيمة المالية الإجمالية</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.movementBreakdown.map((b) => (
                        <tr key={b.transactionType}>
                          <td>
                            <strong>{b.labelAr}</strong>
                          </td>
                          <td>{b.count}</td>
                          <td>{b.totalAbsQuantity}</td>
                          <td>{formatCurrency(b.totalValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h2 style={{ marginTop: '1.35rem' }}>
                بيان التقييم المالي التفصيلي لكل مكون
              </h2>
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>المكون</th>
                      <th>المورّد</th>
                      <th>الرصيد الفعلي</th>
                      <th>المتاح</th>
                      <th>تكلفة الوحدة</th>
                      <th>القيمة الإجمالية</th>
                      <th>الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.stockValuationItems.map((item) => (
                      <tr key={item.ingredientId}>
                        <td>
                          <strong>{item.nameAr}</strong> ({item.code})
                        </td>
                        <td>{item.supplierName ?? '—'}</td>
                        <td>
                          {item.onHandQty} {item.unit}
                        </td>
                        <td>
                          {item.availableQty} {item.unit}
                        </td>
                        <td>{formatCurrency(item.unitCost)}</td>
                        <td>
                          <strong>{formatCurrency(item.totalValue)}</strong>
                        </td>
                        <td>
                          <span
                            className={`status-badge status-${item.stockStatus}`}
                          >
                            {STOCK_STATUS_LABELS_AR[item.stockStatus]}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}
      </section>

      <div className="inventory-split-grid">
        {canSaveSnapshots && (
          <section className="surface-card">
            <h2>أرشفة نسخة رسمية من التقرير (صلاحية المدير والمالك)</h2>
            <form
              className="form-stack"
              onSubmit={(e) => void handleSaveSnapshot(e)}
            >
              <div className="field-group">
                <label htmlFor="snap-title">عنوان التقرير الرسمي *</label>
                <input
                  id="snap-title"
                  type="text"
                  required
                  minLength={3}
                  className="field-input"
                  value={reportTitleAr}
                  onChange={(e) => setReportTitleAr(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSavingSnapshot}
              >
                {isSavingSnapshot
                  ? 'جارٍ الحفظ في سجل التقارير…'
                  : 'حفظ لقطة التقرير في قاعدة البيانات'}
              </button>
            </form>
          </section>
        )}

        {report && (
          <section className="surface-card">
            <h2>أرشيف تقارير المخزون المحفوظة ({report.savedReportsHistory.length})</h2>
            {report.savedReportsHistory.length === 0 ? (
              <p className="muted-text">لا توجد تقارير محفوظة مسبقاً.</p>
            ) : (
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>العنوان</th>
                      <th>الفترة</th>
                      <th>أُعد بواسطة</th>
                      <th>تاريخ الحفظ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.savedReportsHistory.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <strong>{r.titleAr}</strong>
                        </td>
                        <td>
                          {r.periodStart} ← {r.periodEnd}
                        </td>
                        <td>{r.generatedByName ?? 'الإدارة'}</td>
                        <td>
                          {new Date(r.createdAt).toLocaleString('ar-SY', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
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
