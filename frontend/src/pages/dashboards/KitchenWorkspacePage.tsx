import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChefHat, Clock, Flame } from 'lucide-react'
import AppLink from '../../router/AppLink'
import { fetchInventoryAlertsApi } from '../../services/inventoryService'
import { fetchKdsQueueApi } from '../../services/ordersService'
import type { InventoryAlertItem } from '../../types/inventory'
import type { KdsQueueResponse } from '../../types/orders'
import { arabicCount, formatNumber, formatQty } from '../../utils/format'

export default function KitchenWorkspacePage() {
  const [queue, setQueue] = useState<KdsQueueResponse | null>(null)
  const [alerts, setAlerts] = useState<InventoryAlertItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetchKdsQueueApi().catch(() => null),
      fetchInventoryAlertsApi().catch(() => []),
    ])
      .then(([q, a]) => {
        if (cancelled) return
        setQueue(q)
        setAlerts(a)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="workspace-container" dir="rtl">
      <section className="page-hero">
        <div>
          <span className="hero-eyebrow">عمليات المطبخ الذكي</span>
          <h1>لوحة طاقم المطبخ والتحضير</h1>
          <p>
            متابعة لحظية لطابور التحضير، الأولويات الذكية، المكونات التفصيلية
            لكل طبق، والإبلاغ الفوري عن نفاد أي مكون.
          </p>
        </div>
        <div className="inline-actions">
          <AppLink to="/kds" className="btn btn-gold btn-lg">
            <ChefHat size={18} aria-hidden="true" />
            فتح شاشة المطبخ الحية
          </AppLink>
          <AppLink
            to="/inventory/stock"
            className="btn btn-secondary"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
          >
            الإبلاغ عن نقص مكون
          </AppLink>
        </div>
      </section>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-icon">
            <Clock size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">طلبات بانتظار التحضير</span>
          <span className="kpi-value">
            {formatNumber(
              (queue?.summary.pendingCount ?? 0) +
                (queue?.summary.confirmedCount ?? 0),
            )}
          </span>
          <span className="kpi-sub">جاهزة للبدء الفوري</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-icon kpi-icon--gold">
            <Flame size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">قيد التحضير الآن</span>
          <span className="kpi-value">{formatNumber(queue?.summary.preparingCount ?? 0)}</span>
          <span className="kpi-sub">في محطات المطبخ النشطة</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-icon kpi-icon--success">
            <CheckCircle2 size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">جاهزة للتقديم</span>
          <span className="kpi-value">{formatNumber(queue?.summary.readyCount ?? 0)}</span>
          <span className="kpi-sub">بانتظار التسليم للصالة</span>
        </div>

        <div className="kpi-card">
          <span
            className={`kpi-icon ${(queue?.summary.delayedCount ?? 0) > 0 ? 'kpi-icon--danger' : 'kpi-icon--success'}`}
          >
            <AlertTriangle size={19} aria-hidden="true" />
          </span>
          <span className="kpi-label">طلبات متأخرة عن الموعد</span>
          <span className="kpi-value">{formatNumber(queue?.summary.delayedCount ?? 0)}</span>
          <span className="kpi-sub">تتطلب أولوية قصوى</span>
        </div>
      </div>

      <div className="grid-2">
        <section className="surface-card">
          <div className="surface-header">
            <h2 style={{ margin: 0 }}>
              تنبيهات توفر المكونات ({arabicCount(alerts.length, {
                one: 'تنبيه',
                two: 'تنبيهان',
                few: 'تنبيهات',
                many: 'تنبيهاً',
              })})
            </h2>
            <AppLink to="/inventory/stock" className="btn btn-sm btn-secondary">
              فحص الأرصدة والبلاغات
            </AppLink>
          </div>
          {loading ? (
            <p className="muted-text">جارٍ فحص توفر المكونات…</p>
          ) : alerts.length === 0 ? (
            <div className="alert-banner alert-success" style={{ marginBottom: 0 }}>
              جميع مكونات المطبخ متوفرة بمستويات آمنة حالياً.
            </div>
          ) : (
            <div className="stack-sm">
              {alerts.slice(0, 5).map((a) => (
                <div
                  key={a.alertKey}
                  className={`inventory-alert-card severity-${a.severity}`}
                >
                  <div>
                    <strong>{a.ingredientNameAr}</strong>
                    <div className="field-hint">{a.detailAr}</div>
                  </div>
                  <span
                    className={`badge ${
                      a.severity === 'critical' ? 'badge-danger' : 'badge-warning'
                    }`}
                  >
                    {formatQty(a.availableQty, a.unit)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-card">
          <div className="surface-header">
            <h2 style={{ margin: 0 }}>أدوات الطاهي السريعة</h2>
          </div>
          <div className="quick-nav-grid" style={{ gridTemplateColumns: '1fr' }}>
            <AppLink to="/kds" className="quick-nav-card">
              <h3>شاشة المطبخ الحية (KDS)</h3>
              <p>عرض تذاكر الطلبات بالمكونات التفصيلية وأزرار الحالة الكبيرة.</p>
            </AppLink>
            <AppLink to="/menu/items" className="quick-nav-card">
              <h3>دليل الأطباق والوصفات المعيارية (BOM)</h3>
              <p>مراجعة المكونات والكميات الدقيقة لكل طبق في القائمة.</p>
            </AppLink>
            <AppLink to="/staff/my-schedule" className="quick-nav-card">
              <h3>جدول وردياتي</h3>
              <p>متابعة مواعيد العمل وتقديم طلبات تبديل الورديات.</p>
            </AppLink>
          </div>
        </section>
      </div>
    </div>
  )
}
