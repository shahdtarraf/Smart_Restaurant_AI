import { useEffect, useState } from 'react'
import {
  getBackendHealth,
  getBackendReadiness,
  getFrontendHealth,
  type BackendReadiness,
} from '../services/health'
import './HealthPage.css'

type Check = { state: 'loading' | 'ok' | 'error'; detail?: string }

const depLabel: Record<string, string> = {
  up: 'يعمل بشكل سليم',
  down: 'متوقف حالياً',
  not_configured: 'غير مُهيّأ في البيئة',
}

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  if (hrs > 0) return `${hrs} ساعة و ${mins} دقيقة`
  if (mins > 0) return `${mins} دقيقة و ${secs} ثانية`
  return `${secs} ثانية`
}

function StatusBadge({ check }: { check: Check }) {
  const text =
    check.state === 'loading'
      ? 'جارٍ الفحص…'
      : check.state === 'ok'
        ? 'يعمل'
        : 'خطأ'
  return <span className={`badge badge-${check.state}`}>{text}</span>
}

export default function HealthPage() {
  const [frontend, setFrontend] = useState<Check>({ state: 'loading' })
  const [backend, setBackend] = useState<Check>({ state: 'loading' })
  const [readiness, setReadiness] = useState<BackendReadiness | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      getFrontendHealth()
        .then((r) => {
          if (!cancelled) {
            setFrontend({
              state: r.status === 'ok' ? 'ok' : 'error',
              detail: 'واجهة React + Vite مستجيبة ومتصلة بالمسارات.',
            })
          }
        })
        .catch((e: Error) => {
          if (!cancelled) setFrontend({ state: 'error', detail: e.message })
        })

      try {
        const [health, ready] = await Promise.all([
          getBackendHealth(),
          getBackendReadiness(),
        ])
        if (cancelled) return
        setBackend({
          state: health.status === 'ok' ? 'ok' : 'error',
          detail: `الإصدار ${health.version} — مدة التشغيل المستمر: ${formatUptime(health.uptime)}`,
        })
        setReadiness(ready)
      } catch (e) {
        if (!cancelled) {
          setBackend({
            state: 'error',
            detail: `تعذّر الوصول إلى خادم API: ${(e as Error).message}`,
          })
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  const handleRefresh = () => {
    setFrontend({ state: 'loading' })
    setBackend({ state: 'loading' })
    setReadiness(null)
    setRefreshKey((k) => k + 1)
  }

  return (
    <div className="health-diagnostics" dir="rtl">
      <section className="surface-card">
        <div className="surface-header" style={{ marginBottom: 0 }}>
          <div>
            <span className="badge badge-gold" style={{ marginBottom: '0.45rem' }}>
              أداة داخلية للإدارة والدعم التقني
            </span>
            <h1 style={{ marginBottom: '0.2rem' }}>تشخيص صحة الخدمات والبنية التحتية</h1>
            <p className="muted-text" style={{ margin: 0 }}>
              مراقبة حالة الواجهة الأمامية، خادم NestJS، قاعدة بيانات PostgreSQL،
              ومحرك الأتمتة n8n.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleRefresh}
          >
            إعادة الفحص الفوري
          </button>
        </div>
      </section>

      <div className="grid-2">
        <section className="surface-card">
          <div className="surface-header" style={{ marginBottom: '0.4rem' }}>
            <h2 style={{ margin: 0 }}>الواجهة الأمامية (Frontend)</h2>
            <StatusBadge check={frontend} />
          </div>
          {frontend.detail && <p className="health-meta-line">{frontend.detail}</p>}
        </section>

        <section className="surface-card">
          <div className="surface-header" style={{ marginBottom: '0.4rem' }}>
            <h2 style={{ margin: 0 }}>خادم التطبيق (Backend API)</h2>
            <StatusBadge check={backend} />
          </div>
          {backend.detail && <p className="health-meta-line">{backend.detail}</p>}
        </section>
      </div>

      <section className="surface-card">
        <h2 style={{ marginBottom: '0.25rem' }}>الخدمات التابعة والتكاملات</h2>
        <p className="muted-text" style={{ marginBottom: '0.75rem', fontSize: '0.88rem' }}>
          نتائج الفحص المباشر من نقطة النهاية <code>/api/v1/health/ready</code>.
        </p>

        {readiness ? (
          <ul className="health-dep-list">
            <li className="health-dep-row">
              <div>
                <strong>قاعدة البيانات السحابية (PostgreSQL / Supabase)</strong>
                <div className="field-hint">تخزين جميع المعاملات وسياسات RLS</div>
              </div>
              <span
                className={`badge ${
                  readiness.dependencies.database === 'up'
                    ? 'badge-success'
                    : 'badge-danger'
                }`}
              >
                {depLabel[readiness.dependencies.database]}
              </span>
            </li>
            <li className="health-dep-row">
              <div>
                <strong>محرك الأتمتة وتدفقات العمل (n8n)</strong>
                <div className="field-hint">تنفيذ Webhooks الموقّعة والتنبيهات المجدولة</div>
              </div>
              <span
                className={`badge ${
                  readiness.dependencies.n8n === 'up'
                    ? 'badge-success'
                    : readiness.dependencies.n8n === 'not_configured'
                      ? 'badge-warning'
                      : 'badge-danger'
                }`}
              >
                {depLabel[readiness.dependencies.n8n]}
              </span>
            </li>
          </ul>
        ) : (
          <p className="muted-text" style={{ margin: 0 }}>
            لا تتوفر بيانات الجاهزية حالياً (الخادم قيد الفحص أو غير متاح).
          </p>
        )}
      </section>
    </div>
  )
}
