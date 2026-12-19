import { type FormEvent, useEffect, useRef, useState } from 'react'
import BillingSubnav from '../../components/BillingSubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { navigateTo } from '../../router/navigation'
import { ApiError } from '../../services/api'
import {
  createInvoiceApi,
  fetchBillingSettingsApi,
  fetchEligibleOrdersForInvoiceApi,
} from '../../services/phase7Service'
import {
  formatCurrencyAmount,
  type BillingSettings,
  type EligibleOrderForInvoice,
} from '../../types/phase7'

function makeInvKey(): string {
  return `inv_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export default function CreateInvoicePage() {
  const { user } = useAuth()
  const isManager = user?.role === 'manager' || user?.role === 'owner'
  const urlOrderId = new URLSearchParams(window.location.search).get('orderId') || ''

  const [settings, setSettings] = useState<BillingSettings | null>(null)
  const [orders, setOrders] = useState<EligibleOrderForInvoice[]>([])
  const [search, setSearch] = useState('')
  const [includeInvoiced, setIncludeInvoiced] = useState(false)
  const [selectedOrderId, setSelectedOrderId] = useState(urlOrderId)
  const [discountAmount, setDiscountAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const idempotencyKeyRef = useRef(makeInvKey())

  useEffect(() => {
    void fetchBillingSettingsApi()
      .then((s) => setSettings(s))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    let cancelled = false
    void fetchEligibleOrdersForInvoiceApi({
      search: search.trim() || undefined,
      includeInvoiced,
    })
      .then((list) => {
        if (!cancelled) {
          setOrders(list)
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل الطلبات المؤهلة للفوترة',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [search, includeInvoiced])

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) ?? null

  const handleIssueInvoice = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedOrderId || isSubmitting) return
    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      const created = await createInvoiceApi({
        orderId: selectedOrderId,
        discountAmount:
          isManager && discountAmount.trim() !== ''
            ? Number(discountAmount)
            : undefined,
        notes: notes.trim() || null,
        idempotencyKey: idempotencyKeyRef.current,
      })
      navigateTo(`/billing/${created.id}`)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إصدار الفاتورة',
      )
      idempotencyKeyRef.current = makeInvKey()
    } finally {
      setIsSubmitting(false)
    }
  }

  const currency = settings?.currencyCode ?? 'SYP'

  return (
    <div className="workspace-container" dir="rtl">
      <BillingSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>إصدار فاتورة مالية من طلب مؤهل</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              تحفظ الفاتورة لقطة مالية ثابتة (Snapshot) للأسعار والأصناف مع توليد رقم تسلسلي فريد من قاعدة البيانات.
            </p>
          </div>
          <AppLink to="/billing" className="btn btn-sm btn-outline">
            العودة لسجل الفواتير
          </AppLink>
        </div>

        {settings && (
          <div className="wait-estimate-box" style={{ marginBottom: '1rem' }}>
            <strong>إعدادات الفوترة المعتمدة في الخادم:</strong> العملة{' '}
            <code>{settings.currencyCode}</code> • الضريبة الافتراضية{' '}
            <strong>{settings.taxRatePct}%</strong> (
            {settings.pricesIncludeTax
              ? 'الأسعار شاملة الضريبة'
              : 'الضريبة تضاف فوق السعر'}
            ) • سياسة التقريب <code>{settings.roundingPolicy}</code> • الحد الأقصى للخصم{' '}
            <strong>{settings.maxDiscountPct}%</strong>.
          </div>
        )}

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="filter-toolbar">
          <input
            type="text"
            className="field-input"
            placeholder="بحث برقم الطلب أو اسم الزبون…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={includeInvoiced}
              onChange={(e) => setIncludeInvoiced(e.target.checked)}
            />
            <span>إظهار الطلبات التي أُصدرت لها فواتير مسبقاً</span>
          </label>
        </div>

        <form onSubmit={(e) => void handleIssueInvoice(e)} className="form-stack">
          {isLoading ? (
            <p className="muted-text">جارٍ تحميل الطلبات المؤهلة…</p>
          ) : orders.length === 0 ? (
            <div className="empty-state-box">
              <h3>لا توجد طلبات غير مفوترة حالياً</h3>
              <p>جميع الطلبات النشطة والمكتملة أُصدرت لها فواتير بالفعل.</p>
            </div>
          ) : (
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>اختيار</th>
                    <th>رقم الطلب</th>
                    <th>الزبون / الطاولة</th>
                    <th>حالة الطلب</th>
                    <th>الأصناف</th>
                    <th>الإجمالي</th>
                    <th>الفاتورة</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const hasInv = Boolean(o.existingInvoiceId)
                    return (
                      <tr key={o.id}>
                        <td>
                          <input
                            type="radio"
                            name="selectedOrder"
                            value={o.id}
                            disabled={hasInv}
                            checked={selectedOrderId === o.id}
                            onChange={() => setSelectedOrderId(o.id)}
                          />
                        </td>
                        <td>
                          <strong className="ltr-input">{o.orderNumber}</strong>
                          <div className="field-hint">
                            {new Date(o.placedAt).toLocaleString('ar-SY', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </div>
                        </td>
                        <td>
                          {o.customerName ?? 'زبون مباشر'}
                          {o.tableLabel && (
                            <div className="field-hint">{o.tableLabel}</div>
                          )}
                        </td>
                        <td>{o.orderStatus}</td>
                        <td>{o.itemsCount}</td>
                        <td>
                          <strong>
                            {formatCurrencyAmount(o.totalAmount, currency)}
                          </strong>
                        </td>
                        <td>
                          {hasInv && o.existingInvoiceId ? (
                            <AppLink
                              to={`/billing/${o.existingInvoiceId}`}
                              className="btn btn-sm btn-outline"
                            >
                              {o.existingInvoiceNumber}
                            </AppLink>
                          ) : (
                            <span className="p7-pill p7-status-available">
                              جاهز للفوترة
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedOrder && (
            <div className="detail-drawer-panel" style={{ marginTop: 0 }}>
              <h3 style={{ marginTop: 0 }}>
                بيانات إصدار الفاتورة للطلب {selectedOrder.orderNumber}
              </h3>
              <div className="form-grid-2">
                {isManager && (
                  <div className="field-group">
                    <label htmlFor="inv-disc">
                      تعديل الخصم (اختياري — للمدير/المالك فقط)
                    </label>
                    <input
                      id="inv-disc"
                      type="number"
                      min={0}
                      step="0.01"
                      className="field-input ltr-input"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(e.target.value)}
                      placeholder={`الخصم المسجل بالطلب: ${selectedOrder.discountAmount}`}
                    />
                  </div>
                )}
                <div className="field-group">
                  <label htmlFor="inv-notes">ملاحظات على الفاتورة (تظهر في PDF)</label>
                  <input
                    id="inv-notes"
                    type="text"
                    maxLength={500}
                    className="field-input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="اختياري…"
                  />
                </div>
              </div>
              <div className="form-actions" style={{ marginTop: '0.85rem' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? 'جارٍ إصدار الفاتورة…'
                    : 'إصدار الفاتورة وحفظ اللقطة المالية'}
                </button>
              </div>
            </div>
          )}
        </form>
      </section>
    </div>
  )
}
