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
  up: 'يعمل',
  down: 'متوقف',
  not_configured: 'غير مُهيّأ',
}

function Badge({ check }: { check: Check }) {
  const text = check.state === 'loading' ? 'جارٍ الفحص…' : check.state === 'ok' ? 'يعمل' : 'خطأ'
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
          if (!cancelled) setFrontend({ state: r.status === 'ok' ? 'ok' : 'error' })
        })
        .catch((e: Error) => {
          if (!cancelled) setFrontend({ state: 'error', detail: e.message })
        })

      try {
        const [health, ready] = await Promise.all([getBackendHealth(), getBackendReadiness()])
        if (cancelled) return
        setBackend({
          state: health.status === 'ok' ? 'ok' : 'error',
          detail: `الإصدار ${health.version} — مدة التشغيل ${health.uptime} ثانية`,
        })
        setReadiness(ready)
      } catch (e) {
        if (!cancelled) {
          setBackend({ state: 'error', detail: `تعذّر الوصول إلى الـ Backend: ${(e as Error).message}` })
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
    <main className="health">
      <h1>نظام إدارة المطاعم الذكي</h1>
      <p className="subtitle">لوحة فحص صحة الخدمات — المرحلة 1 (الأساس)</p>

      <section className="card">
        <h2>الواجهة الأمامية (Frontend)</h2>
        <Badge check={frontend} />
        {frontend.detail && <p className="detail">{frontend.detail}</p>}
      </section>

      <section className="card">
        <h2>الخادم (Backend)</h2>
        <Badge check={backend} />
        {backend.detail && <p className="detail">{backend.detail}</p>}
      </section>

      <section className="card">
        <h2>الخدمات التابعة</h2>
        {readiness ? (
          <ul>
            <li>
              قاعدة البيانات (PostgreSQL): <strong>{depLabel[readiness.dependencies.database]}</strong>
            </li>
            <li>
              محرك الأتمتة (n8n): <strong>{depLabel[readiness.dependencies.n8n]}</strong>
            </li>
          </ul>
        ) : (
          <p className="detail">لا تتوفر بيانات (الـ Backend غير متاح أو قيد الفحص).</p>
        )}
      </section>

      <button type="button" onClick={handleRefresh}>
        إعادة الفحص
      </button>
    </main>
  )
}
