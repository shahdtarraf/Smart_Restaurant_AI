import { useEffect, useState } from 'react'
import InventorySubnav from '../../components/InventorySubnav'
import { ApiError } from '../../services/api'
import {
  fetchHistoricalBalancesApi,
  fetchInventoryMovementsApi,
  fetchInventoryStockApi,
} from '../../services/inventoryService'
import {
  type HistoricalInventoryBalances,
  INVENTORY_TX_LABELS_AR,
  type InventoryMovement,
  type InventoryStockItem,
  type InventoryTxType,
  OPERATIONAL_SUBTYPE_LABELS_AR,
  type OperationalMovementSubtype,
} from '../../types/inventory'

type LedgerViewMode = 'movements' | 'historical'

const SOURCE_LABELS_AR: Record<
  HistoricalInventoryBalances['items'][number]['reconstructionSource'],
  string
> = {
  ledger_at_or_before: 'آخر حركة عند أو قبل التاريخ',
  ledger_before_first_subsequent: 'الرصيد السابق لأول حركة لاحقة',
  current_baseline: 'الرصيد التأسيسي المسجل',
  not_yet_created: 'لم يُنشأ المكون بعد في ذلك التاريخ',
}

export default function InventoryMovementsPage() {
  const [viewMode, setViewMode] = useState<LedgerViewMode>('movements')
  const [ingredients, setIngredients] = useState<InventoryStockItem[]>([])

  // فلاتر سجل الحركات
  const [movements, setMovements] = useState<InventoryMovement[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [ingredientId, setIngredientId] = useState('')
  const [txType, setTxType] = useState<InventoryTxType | ''>('')
  const [subtype, setSubtype] = useState<OperationalMovementSubtype | ''>('')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [isLoadingMovements, setIsLoadingMovements] = useState(true)

  // الأرصدة التاريخية في تاريخ محدد
  const [asOfDate, setAsOfDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [historicalSearch, setHistoricalSearch] = useState('')
  const [historicalData, setHistoricalData] =
    useState<HistoricalInventoryBalances | null>(null)
  const [isLoadingHistorical, setIsLoadingHistorical] = useState(false)

  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchInventoryStockApi({ page: 1, pageSize: 100 })
      .then((res) => {
        if (!cancelled) setIngredients(res.items)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (viewMode !== 'movements') return
    let cancelled = false

    const loadMovements = async () => {
      setIsLoadingMovements(true)
      try {
        const res = await fetchInventoryMovementsApi({
          ingredientId: ingredientId || undefined,
          transactionType: txType || undefined,
          operationalSubtype: subtype || undefined,
          supplierName: supplierFilter.trim() || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          page,
          pageSize: 20,
        })
        if (!cancelled) {
          setMovements(res.items)
          setTotal(res.total)
          setTotalPages(res.totalPages)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل سجل الحركات المخزنية',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoadingMovements(false)
        }
      }
    }

    void loadMovements()
    return () => {
      cancelled = true
    }
  }, [
    viewMode,
    ingredientId,
    txType,
    subtype,
    supplierFilter,
    fromDate,
    toDate,
    page,
  ])

  useEffect(() => {
    if (viewMode !== 'historical') return
    let cancelled = false

    const loadHistorical = async () => {
      setIsLoadingHistorical(true)
      try {
        const res = await fetchHistoricalBalancesApi({
          asOf: asOfDate || undefined,
          search: historicalSearch.trim() || undefined,
        })
        if (!cancelled) {
          setHistoricalData(res)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر استرجاع الأرصدة التاريخية للمخزون',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoadingHistorical(false)
        }
      }
    }

    void loadHistorical()
    return () => {
      cancelled = true
    }
  }, [viewMode, asOfDate, historicalSearch])

  return (
    <div className="workspace-container" dir="rtl">
      <InventorySubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>دفتر الأستاذ المخزني والأرصدة التاريخية</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              سجل تدقيق غير قابل للتعديل أو الحذف (`Immutable Append-Only Ledger`) محمي بمُشغّل PostgreSQL، مع إمكانية إعادة بناء الأرصدة التاريخية لأي تاريخ.
            </p>
          </div>
        </div>

        <div className="op-tabs-bar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'movements'}
            className={`op-tab-btn ${
              viewMode === 'movements' ? 'active' : ''
            }`}
            onClick={() => setViewMode('movements')}
          >
            سجل الحركات التفصيلي ({total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'historical'}
            className={`op-tab-btn ${
              viewMode === 'historical' ? 'active' : ''
            }`}
            onClick={() => setViewMode('historical')}
          >
            الأرصدة التاريخية في تاريخ محدد
          </button>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {viewMode === 'movements' ? (
          <>
            <div className="filter-toolbar">
              <select
                className="field-select"
                value={ingredientId}
                onChange={(e) => {
                  setIngredientId(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">جميع المكونات</option>
                {ingredients.map((i) => (
                  <option key={i.ingredientId} value={i.ingredientId}>
                    {i.nameAr} ({i.code})
                  </option>
                ))}
              </select>

              <select
                className="field-select"
                value={subtype}
                onChange={(e) => {
                  setSubtype(
                    e.target.value as OperationalMovementSubtype | '',
                  )
                  setPage(1)
                }}
              >
                <option value="">جميع العمليات التشغيلية</option>
                {(
                  Object.keys(
                    OPERATIONAL_SUBTYPE_LABELS_AR,
                  ) as OperationalMovementSubtype[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {OPERATIONAL_SUBTYPE_LABELS_AR[k]}
                  </option>
                ))}
              </select>

              <select
                className="field-select"
                value={txType}
                onChange={(e) => {
                  setTxType(e.target.value as InventoryTxType | '')
                  setPage(1)
                }}
              >
                <option value="">جميع القيود المحاسبية</option>
                {(
                  Object.keys(INVENTORY_TX_LABELS_AR) as InventoryTxType[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {INVENTORY_TX_LABELS_AR[k]}
                  </option>
                ))}
              </select>

              <input
                type="text"
                className="field-input"
                placeholder="المورّد أو الفاتورة…"
                value={supplierFilter}
                onChange={(e) => {
                  setSupplierFilter(e.target.value)
                  setPage(1)
                }}
              />

              <input
                type="date"
                className="field-input ltr-input"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value)
                  setPage(1)
                }}
                title="من تاريخ"
              />

              <input
                type="date"
                className="field-input ltr-input"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value)
                  setPage(1)
                }}
                title="إلى تاريخ"
              />
            </div>

            {isLoadingMovements ? (
              <p className="muted-text">جارٍ تحميل سجل الحركات المخزنية…</p>
            ) : movements.length === 0 ? (
              <p className="muted-text">
                لا توجد حركات مخزنية مطابقة لفلاتر البحث المحددة.
              </p>
            ) : (
              <div className="data-table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>التوقيت</th>
                      <th>المكون</th>
                      <th>العملية التشغيلية</th>
                      <th>التغير</th>
                      <th>الرصيد قبل ← بعد</th>
                      <th>التكلفة</th>
                      <th>التفاصيل والمرجع</th>
                      <th>المنفّذ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((mov) => (
                      <tr key={mov.id}>
                        <td>
                          {new Date(mov.createdAt).toLocaleString('ar-SY', {
                            dateStyle: 'short',
                            timeStyle: 'medium',
                          })}
                        </td>
                        <td>
                          <strong>{mov.ingredientNameAr}</strong>
                          <div className="field-hint">{mov.ingredientCode}</div>
                        </td>
                        <td>
                          <strong>{mov.operationalSubtypeLabelAr}</strong>
                          <div className="field-hint">
                            {mov.transactionTypeLabelAr}
                          </div>
                        </td>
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
                          {mov.totalMovementCost !== null
                            ? `${mov.totalMovementCost.toLocaleString('ar-SY', {
                                minimumFractionDigits: 2,
                              })} ل.س`
                            : '—'}
                          {mov.unitCostSnapshot !== null && (
                            <div className="field-hint">
                              ({mov.unitCostSnapshot} ل.س/{mov.unit})
                            </div>
                          )}
                        </td>
                        <td>
                          <div>{mov.reason}</div>
                          {(mov.supplierName || mov.invoiceReference) && (
                            <div className="field-hint">
                              {mov.supplierName
                                ? `المورّد: ${mov.supplierName}`
                                : ''}
                              {mov.invoiceReference
                                ? ` • مرجع: ${mov.invoiceReference}`
                                : ''}
                            </div>
                          )}
                          {mov.idempotencyKey && (
                            <div className="field-hint">
                              Idempotency: <code>{mov.idempotencyKey}</code>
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

            <div className="pagination-bar">
              <span>
                صفحة {page} من {totalPages} (إجمالي {total} حركة)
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
          </>
        ) : (
          <>
            <div className="filter-toolbar">
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <label htmlFor="hist-date" style={{ fontWeight: 700 }}>
                  الرصيد حتى نهاية يوم:
                </label>
                <input
                  id="hist-date"
                  type="date"
                  className="field-input ltr-input"
                  value={asOfDate}
                  onChange={(e) => setAsOfDate(e.target.value)}
                />
              </div>

              <input
                type="search"
                className="field-input"
                placeholder="بحث باسم المكون أو الرمز…"
                value={historicalSearch}
                onChange={(e) => setHistoricalSearch(e.target.value)}
              />
            </div>

            {isLoadingHistorical ? (
              <p className="muted-text">
                جارٍ إعادة بناء الأرصدة التاريخية من دفتر الحركات…
              </p>
            ) : (
              historicalData && (
                <>
                  <div
                    className="kpi-grid"
                    style={{ marginBottom: '1.1rem' }}
                  >
                    <div className="kpi-card">
                      <span className="kpi-label">نقطة الاستعلام الزمنية</span>
                      <span
                        className="kpi-value"
                        style={{ fontSize: '1.15rem' }}
                      >
                        {new Date(
                          historicalData.asOfTimestamp,
                        ).toLocaleString('ar-SY', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    <div className="kpi-card">
                      <span className="kpi-label">
                        إجمالي التقييم الدفتري في ذلك التاريخ
                      </span>
                      <span
                        className="kpi-value"
                        style={{ fontSize: '1.3rem' }}
                      >
                        {historicalData.totalOnHandValuation.toLocaleString(
                          'ar-SY',
                          { minimumFractionDigits: 2 },
                        )}{' '}
                        ل.س
                      </span>
                    </div>
                    <div className="kpi-card">
                      <span className="kpi-label">تقييم المخزون المتاح آنذاك</span>
                      <span
                        className="kpi-value"
                        style={{ fontSize: '1.3rem' }}
                      >
                        {historicalData.totalAvailableValuation.toLocaleString(
                          'ar-SY',
                          { minimumFractionDigits: 2 },
                        )}{' '}
                        ل.س
                      </span>
                    </div>
                  </div>

                  <div className="data-table-wrapper">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>المكون</th>
                          <th>الرصيد الفعلي في التاريخ</th>
                          <th>المحجوز</th>
                          <th>المتاح</th>
                          <th>تكلفة الوحدة</th>
                          <th>التقييم التاريخي</th>
                          <th>مصدر الاسترجاع الدفتري</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historicalData.items.map((row) => (
                          <tr key={row.ingredientId}>
                            <td>
                              <strong>{row.nameAr}</strong> ({row.code})
                            </td>
                            <td>
                              <strong>
                                {row.onHandQtyAtTimestamp} {row.unit}
                              </strong>
                            </td>
                            <td>
                              {row.reservedQtyAtTimestamp} {row.unit}
                            </td>
                            <td>
                              {row.availableQtyAtTimestamp} {row.unit}
                            </td>
                            <td>{row.unitCostSnapshot} ل.س</td>
                            <td>
                              {row.valuationAtTimestamp.toLocaleString(
                                'ar-SY',
                                { minimumFractionDigits: 2 },
                              )}{' '}
                              ل.س
                            </td>
                            <td>
                              <span className="field-hint">
                                {SOURCE_LABELS_AR[row.reconstructionSource]}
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
          </>
        )}
      </section>
    </div>
  )
}
