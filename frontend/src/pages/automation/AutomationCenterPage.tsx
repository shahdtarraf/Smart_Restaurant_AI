import { formatDateTime } from '../../utils/format'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../../services/api'
import { automationApi } from '../../services/phase8Service'
import type {
  AutomationStatus,
  PaginatedAutomationLogs,
} from '../../types/phase8'

export default function AutomationCenterPage() {
  const [status, setStatus] = useState<AutomationStatus | null>(null)
  const [logs, setLogs] = useState<PaginatedAutomationLogs | null>(null)
  const [featureFilter, setFeatureFilter] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [runningCheck, setRunningCheck] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [st, lg] = await Promise.all([
        automationApi.getStatus(),
        automationApi.listLogs({
          featureKey: featureFilter || undefined,
          page,
          pageSize: 15,
        }),
      ])
      setStatus(st)
      setLogs(lg)
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل حالة محرك الأتمتة n8n',
      )
    } finally {
      setLoading(false)
    }
  }, [featureFilter, page])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      automationApi.getStatus(),
      automationApi.listLogs({
        featureKey: featureFilter || undefined,
        page,
        pageSize: 15,
      }),
    ])
      .then(([st, lg]) => {
        if (cancelled) return
        setStatus(st)
        setLogs(lg)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل حالة محرك الأتمتة n8n',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [featureFilter, page])

  const handleRunCheck = async (
    checkType:
      | 'low_stock'
      | 'delayed_orders'
      | 'upcoming_reservations'
      | 'reservation_no_shows'
      | 'waitlist_expiries'
      | 'unread_notifications'
      | 'failed_notifications'
      | 'daily_summary',
  ) => {
    setRunningCheck(checkType)
    setError(null)
    setFeedback(null)
    try {
      const res = await automationApi.runOperationalCheck({ checkType })
      setFeedback(
        `اكتمل الفحص التشغيلي (${checkType}) بنجاح — النتائج: ${JSON.stringify(res.matchedCount ?? res.notificationsCreated ?? 'تم التوليد')}.`,
      )
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر تشغيل الفحص التشغيلي',
      )
    } finally {
      setRunningCheck(null)
    }
  }

  const handleRetry = async (logId: string) => {
    setError(null)
    setFeedback(null)
    try {
      const res = await automationApi.retryEvent(logId)
      setFeedback(
        `نتيجة إعادة الإرسال: ${res.status} (المحاولات: ${res.attempts})${res.errorMessage ? ` — ${res.errorMessage}` : ''}`,
      )
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'فشلت إعادة إرسال الحدث',
      )
    }
  }

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>محرك الأتمتة وتدفقات العمل (n8n Automation Engine)</h1>
          <p className="muted-text">
            ربط آمن عبر Webhooks موقّعة بـ HMAC-SHA256 مع حماية Replay
            وIdempotency وعزل كامل للأعطال عن العمليات الأساسية.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadAll()}
        >
          تحديث الحالة
        </button>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {feedback && <div className="alert-success">{feedback}</div>}

      {status && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">حالة خدمة n8n</span>
              <strong className="kpi-value">
                {status.n8nStatus === 'up'
                  ? 'متصلة (UP)'
                  : status.n8nStatus === 'down'
                    ? 'غير متصلة حالياً'
                    : 'غير مضبوطة'}
              </strong>
              <small className="muted-text">{status.n8nBaseUrl}</small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">توقيع HMAC Webhook</span>
              <strong className="kpi-value">
                {status.webhookSecretConfigured ? 'مفعّل' : 'بحاجة للضبط'}
              </strong>
              <small className="muted-text">
                إعادة المحاولة: {status.retryLimit} | المهلة:{' '}
                {status.webhookTimeoutMs}ms
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">إجمالي عمليات الأتمتة</span>
              <strong className="kpi-value">
                {status.stats.totalExecutions}
              </strong>
              <small className="muted-text">
                آخر 24 ساعة: {status.stats.last24hCount}
              </small>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">النجاح / الفشل</span>
              <strong className="kpi-value">
                {status.stats.succeededCount} / {status.stats.failedCount}
              </strong>
              <small className="muted-text">سجل تدقيق ai_workflow_logs</small>
            </div>
          </div>

          <div className="card stack-sm">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>
              تشغيل فحوصات الأتمتة الفورية (On-Demand Operational Checks)
            </h2>
            <div className="inline-actions" style={{ flexWrap: 'wrap' }}>
              {(
                [
                  ['low_stock', 'فحص انخفاض ونفاد المخزون'],
                  ['delayed_orders', 'فحص الطلبات المتأخرة عن SLA'],
                  ['upcoming_reservations', 'فحص تذكيرات الحجوزات القادمة'],
                  ['reservation_no_shows', 'معالجة عدم الحضور وترقية الانتظار'],
                  ['waitlist_expiries', 'إنهاء مهل قائمة الانتظار المنتهية'],
                  ['unread_notifications', 'تذكير الإشعارات غير المقروءة (+60 د)'],
                  ['failed_notifications', 'إعادة محاولة الإشعارات الفاشلة'],
                  ['daily_summary', 'إصدار وإرسال الملخص اليومي'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={runningCheck !== null}
                  onClick={() => void handleRunCheck(key)}
                >
                  {runningCheck === key ? 'جارٍ التنفيذ…' : label}
                </button>
              ))}
            </div>
          </div>

          <div className="card stack-sm">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>
              تدفقات العمل المُصدّرة لـ n8n (<code>n8n/workflows/</code>)
            </h2>
            <div className="workflow-card-grid">
              {status.workflows.map((wf) => (
                <div key={wf.id} className="card" style={{ padding: '0.85rem' }}>
                  <div className="notif-card-head">
                    <strong>{wf.nameAr}</strong>
                    <span className="role-pill">
                      {wf.triggerType === 'webhook' ? 'Webhook' : 'مجدول'}
                    </span>
                  </div>
                  <p className="muted-text" style={{ fontSize: '0.84rem' }}>
                    {wf.descriptionAr}
                  </p>
                  <div style={{ fontSize: '0.78rem' }}>
                    <div>
                      الملف: <code>{wf.fileName}</code>
                    </div>
                    {wf.webhookPath && (
                      <div>
                        المسار: <code>/{wf.webhookPath}</code>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="card stack-sm">
        <div className="notif-card-head">
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>
            سجل تنفيذ أحداث الأتمتة (Execution Logs)
          </h2>
          <select
            value={featureFilter}
            onChange={(e) => {
              setFeatureFilter(e.target.value)
              setPage(1)
            }}
          >
            <option value="">كل الأنواع</option>
            <option value="n8n_outbound_event">أحداث صادرة إلى n8n</option>
            <option value="n8n_inbound_action">أوامر واردة من n8n</option>
            <option value="n8n_execution_report">تقارير تنفيذ n8n</option>
          </select>
        </div>

        {loading ? (
          <p className="muted-text">جارٍ تحميل السجل…</p>
        ) : !logs || logs.items.length === 0 ? (
          <p className="muted-text">لا توجد سجلات أتمتة مسجلة بعد.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>التدفق / الحدث</th>
                  <th>الاتجاه</th>
                  <th>الحالة</th>
                  <th>الزمن (ms)</th>
                  <th>التاريخ</th>
                  <th>ملاحظة / إجراء</th>
                </tr>
              </thead>
              <tbody>
                {logs.items.map((log) => (
                  <tr key={log.id}>
                    <td>
                      <code>{log.workflowName}</code>
                    </td>
                    <td>{log.featureKey}</td>
                    <td>
                      <span
                        className={`priority-badge ${
                          log.succeeded ? 'priority-normal' : 'priority-urgent'
                        }`}
                      >
                        {log.succeeded ? 'نجح' : 'فشل'}
                      </span>
                    </td>
                    <td>{log.latencyMs ?? '—'}</td>
                    <td><span className="nowrap">{formatDateTime(log.createdAt)}</span></td>
                    <td>
                      {log.errorMessage && (
                        <div className="muted-text" style={{ fontSize: '0.8rem' }}>
                          {log.errorMessage}
                        </div>
                      )}
                      {!log.succeeded &&
                        log.featureKey === 'n8n_outbound_event' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => void handleRetry(log.id)}
                          >
                            إعادة الإرسال
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
