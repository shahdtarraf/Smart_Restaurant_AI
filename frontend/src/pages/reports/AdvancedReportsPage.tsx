import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../services/api'
import { reportsApi } from '../../services/phase8Service'
import type {
  GeneratedReportDocument,
  ReportAuditHistoryItem,
  ReportCatalogItem,
  ReportKind,
} from '../../types/phase8'

export default function AdvancedReportsPage() {
  const [catalog, setCatalog] = useState<ReportCatalogItem[]>([])
  const [history, setHistory] = useState<ReportAuditHistoryItem[]>([])
  const [selectedKind, setSelectedKind] = useState<ReportKind | null>(null)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [horizonDays, setHorizonDays] = useState(7)

  const [report, setReport] = useState<GeneratedReportDocument | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const loadReportPreview = useCallback(async () => {
    if (!selectedKind) return
    setLoading(true)
    setError(null)
    try {
      const doc = await reportsApi.generate(selectedKind, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        horizonDays,
      })
      setReport(doc)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر توليد التقرير')
    } finally {
      setLoading(false)
    }
  }, [selectedKind, startDate, endDate, horizonDays])

  useEffect(() => {
    let cancelled = false
    void Promise.all([reportsApi.getCatalog(), reportsApi.getHistory()])
      .then(([cat, hist]) => {
        if (cancelled) return
        setCatalog(cat)
        setHistory(hist)
        setSelectedKind((prev) => prev ?? cat[0]?.kind ?? null)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'تعذّر تحميل دليل التقارير',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!selectedKind) return
    let cancelled = false
    void reportsApi
      .generate(selectedKind, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        horizonDays,
      })
      .then((doc) => {
        if (!cancelled) {
          setReport(doc)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'تعذّر توليد التقرير',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedKind, startDate, endDate, horizonDays])

  const handleExport = async (format: 'pdf' | 'xlsx' | 'csv') => {
    if (!selectedKind) return
    setExporting(format)
    setError(null)
    setFeedback(null)
    try {
      await reportsApi.downloadExport(selectedKind, {
        format,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        horizonDays,
      })
      setFeedback(`تم تصدير التقرير بصيغة ${format.toUpperCase()} وحفظ سجل التدقيق.`)
      const hist = await reportsApi.getHistory()
      setHistory(hist)
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر تصدير ملف التقرير',
      )
    } finally {
      setExporting(null)
    }
  }

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>مركز التقارير الإدارية المتقدمة والتصدير</h1>
          <p className="muted-text">
            10 تقارير إدارية حقيقية مطابقة لقاعدة البيانات مع تصدير فوري إلى PDF
            عربي (RTL) وExcel (XLSX) وCSV.
          </p>
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {feedback && <div className="alert-success">{feedback}</div>}

      <div className="reports-catalog-grid">
        {catalog.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={`report-kind-card ${
              selectedKind === item.kind ? 'active' : ''
            }`}
            onClick={() => setSelectedKind(item.kind)}
          >
            <strong style={{ display: 'block', marginBottom: '0.25rem' }}>
              {item.titleAr}
            </strong>
            <span className="muted-text" style={{ fontSize: '0.82rem' }}>
              {item.descriptionAr}
            </span>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="filters-row">
          <label>
            من تاريخ
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label>
            إلى تاريخ
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </label>
          {selectedKind === 'forecast' && (
            <label>
              أفق التنبؤ (أيام)
              <input
                type="number"
                min={1}
                max={30}
                value={horizonDays}
                onChange={(e) => setHorizonDays(Number(e.target.value) || 7)}
              />
            </label>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadReportPreview()}
            disabled={loading}
          >
            تحديث المعاينة
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedKind || exporting !== null}
            onClick={() => void handleExport('pdf')}
          >
            {exporting === 'pdf' ? 'جارٍ التصدير…' : 'تصدير PDF عربي'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!selectedKind || exporting !== null}
            onClick={() => void handleExport('xlsx')}
          >
            {exporting === 'xlsx' ? 'جارٍ التصدير…' : 'تصدير Excel (XLSX)'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!selectedKind || exporting !== null}
            onClick={() => void handleExport('csv')}
          >
            {exporting === 'csv' ? 'جارٍ التصدير…' : 'تصدير CSV'}
          </button>
        </div>
      </div>

      {report && (
        <div className="card stack-md">
          <div className="notif-card-head">
            <div>
              <h2 style={{ margin: 0 }}>{report.titleAr}</h2>
              <p className="muted-text" style={{ margin: '0.2rem 0 0' }}>
                {report.restaurantNameAr} • الفترة: {report.periodStart} إلى{' '}
                {report.periodEnd} • العملة: {report.currencyCode} • المرجع:{' '}
                <code>{report.referenceId.slice(0, 8)}</code>
              </p>
            </div>
          </div>

          <div className="kpi-grid">
            {report.kpis.map((kpi, idx) => (
              <div key={idx} className="kpi-card">
                <span className="kpi-label">{kpi.labelAr}</span>
                <strong className="kpi-value">{kpi.value}</strong>
              </div>
            ))}
          </div>

          {report.sections.map((section, sIdx) => (
            <div key={sIdx} className="stack-sm">
              <h3 style={{ margin: 0 }}>{section.titleAr}</h3>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      {section.columns.map((col) => (
                        <th key={col.key}>{col.labelAr}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={section.columns.length}
                          className="muted-text"
                        >
                          لا توجد سجلات في الفترة المحددة.
                        </td>
                      </tr>
                    ) : (
                      section.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {section.columns.map((col) => (
                            <td key={col.key}>
                              {row[col.key] === null ||
                              row[col.key] === undefined
                                ? '—'
                                : col.isCurrency &&
                                    typeof row[col.key] === 'number'
                                  ? `${Number(row[col.key]).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${report.currencyCode}`
                                  : String(row[col.key])}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                    {section.totalsRow && (
                      <tr style={{ fontWeight: 700, background: '#f0fdfa' }}>
                        {section.columns.map((col) => (
                          <td key={col.key}>
                            {section.totalsRow?.[col.key] === null ||
                            section.totalsRow?.[col.key] === undefined
                              ? ''
                              : col.isCurrency &&
                                  typeof section.totalsRow[col.key] === 'number'
                                ? `${Number(section.totalsRow[col.key]).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${report.currencyCode}`
                                : String(section.totalsRow[col.key])}
                          </td>
                        ))}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {report.notesAr.length > 0 && (
            <div className="accounting-banner">
              {report.notesAr.map((n, i) => (
                <div key={i}>• {n}</div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>
          سجل التقارير المُصدّرة (Audit History)
        </h2>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>العنوان</th>
                <th>الفترة</th>
                <th>الصيغة</th>
                <th>المُصدِر</th>
                <th>التاريخ</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted-text">
                    لم يتم تصدير تقارير بعد.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.titleAr}</td>
                    <td>
                      {h.periodStart} → {h.periodEnd}
                    </td>
                    <td>{h.exportFormat.toUpperCase()}</td>
                    <td>{h.generatedByName ?? '—'}</td>
                    <td>{new Date(h.createdAt).toLocaleString('ar-SY')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
