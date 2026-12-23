import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Download, Eye, ExternalLink } from 'lucide-react'
import BillingSubnav from '../../components/BillingSubnav'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { completeOrderApi } from '../../services/ordersService'
import {
  fetchBillingSettingsApi,
  fetchInvoiceDetailApi,
  fetchInvoicePdfBlobApi,
  recordPaymentApi,
  refundPaymentApi,
  voidInvoiceApi,
} from '../../services/phase7Service'
import {
  formatCurrencyAmount,
  type BillingSettings,
  type InvoiceDetail,
  type PaymentMethod,
  type PaymentRecord,
} from '../../types/phase7'
import {
  arabicCount,
  formatDateTime,
  formatPercent,
  formatRef,
} from '../../utils/format'

function makePaymentKey(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export default function InvoiceDetailPage({
  invoiceId,
}: {
  invoiceId: string
}) {
  const { user } = useAuth()
  const toast = useToast()
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const isManager = user?.role === 'manager' || user?.role === 'owner'

  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null)
  const [settings, setSettings] = useState<BillingSettings | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isActing, setIsActing] = useState(false)
  const [isCompletingOrder, setIsCompletingOrder] = useState(false)
  const [confirmPayAmount, setConfirmPayAmount] = useState<number | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  // نموذج تسجيل الدفع (دفع كامل أو جزئي + معالجة الفشل والبدائل)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [payRef, setPayRef] = useState('')
  const [payNotes, setPayNotes] = useState('')
  const [recordAsFailed, setRecordAsFailed] = useState(false)
  const [failureReason, setFailureReason] = useState('')
  const [failedRecovery, setFailedRecovery] = useState<{
    failedMethod: PaymentMethod
    amount: number
    reason: string
    alternatives: Array<{ code: PaymentMethod; labelAr: string }>
  } | null>(null)
  const payIdempotencyRef = useRef(makePaymentKey('pay'))

  // نافذة الاسترجاع المالي (Refund)
  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null)
  const [refundAmount, setRefundAmount] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const refundIdempotencyRef = useRef(makePaymentKey('ref'))

  // نافذة الإلغاء المحاسبي (Void)
  const [showVoidModal, setShowVoidModal] = useState(false)
  const [voidReason, setVoidReason] = useState('')

  // معاينة PDF العربية داخل الصفحة
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null)
  const [loadingPdf, setLoadingPdf] = useState(false)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  useDomainRealtime({
    channelName: isStaff
      ? 'frontdesk-billing-feed'
      : `customer-billing:${user?.id ?? 'anon'}`,
    enabled: Boolean(user),
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    void fetchBillingSettingsApi()
      .then((s) => {
        setSettings(s)
        if (s.enabledPaymentMethods[0]) {
          setPayMethod(s.enabledPaymentMethods[0].code)
        }
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    let cancelled = false
    void fetchInvoiceDetailApi(invoiceId)
      .then((det) => {
        if (!cancelled) {
          setInvoice(det)
          if (det.remainingBalance > 0) {
            setPayAmount(det.remainingBalance.toFixed(2))
          } else {
            setPayAmount('')
          }
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل تفاصيل الفاتورة',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [invoiceId, refreshTick])

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl)
    }
  }, [pdfBlobUrl])

  const handleLoadPdfPreview = async () => {
    setLoadingPdf(true)
    setErrorMsg(null)
    try {
      const blob = await fetchInvoicePdfBlobApi(invoiceId, false)
      setPdfBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return URL.createObjectURL(blob)
      })
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'تعذّر توليد ومعاينة ملف PDF للفاتورة',
      )
    } finally {
      setLoadingPdf(false)
    }
  }

  const handleDownloadPdf = async () => {
    setLoadingPdf(true)
    try {
      const blob = await fetchInvoicePdfBlobApi(invoiceId, true)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `invoice-${invoice?.invoiceNumber ?? invoiceId}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      toast.success('تم تحميل ملف الفاتورة بصيغة PDF')
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تحميل ملف PDF',
      )
    } finally {
      setLoadingPdf(false)
    }
  }

  const handleRecordPayment = (e: FormEvent) => {
    e.preventDefault()
    if (!invoice || isActing) return
    const amountNum = Number(payAmount)
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error('يرجى إدخال مبلغ دفع صحيح أكبر من صفر')
      return
    }
    setConfirmPayAmount(amountNum)
  }

  const executeRecordPayment = async () => {
    if (!invoice || confirmPayAmount === null || isActing) return
    const amountNum = confirmPayAmount
    setIsActing(true)
    setFailedRecovery(null)
    try {
      const res = await recordPaymentApi({
        invoiceId: invoice.id,
        amount: amountNum,
        paymentMethod: payMethod,
        reference: payRef.trim() || null,
        notes: payNotes.trim() || null,
        succeeded: !recordAsFailed,
        failureReason: recordAsFailed
          ? failureReason.trim() || 'تعذّر تفويض الدفع عبر وسيلة الدفع المختارة'
          : null,
        idempotencyKey: payIdempotencyRef.current,
      })
      setInvoice(res.invoice)
      setConfirmPayAmount(null)
      setPayRef('')
      setPayNotes('')
      setFailureReason('')
      setRecordAsFailed(false)
      setPayAmount(
        res.invoice.remainingBalance > 0
          ? res.invoice.remainingBalance.toFixed(2)
          : '',
      )
      payIdempotencyRef.current = makePaymentKey('pay')
      if (res.payment.status === 'failed') {
        setFailedRecovery({
          failedMethod: res.payment.paymentMethod,
          amount: res.payment.amount,
          reason:
            res.payment.failureReason ?? 'تعذّر إتمام عملية الدفع بهذه الوسيلة',
          alternatives: res.alternativeMethods ?? [],
        })
        toast.warning(
          `سُجّلت محاولة دفع فاشلة (${res.payment.paymentMethodLabelAr}). يمكنك إعادة المحاولة أو اختيار طريقة بديلة.`,
        )
      } else if (
        res.invoice.paymentStatus === 'paid' &&
        res.invoice.orderStatus !== 'completed'
      ) {
        toast.success(
          'تم سداد الفاتورة بالكامل — يرجى إكمال وإغلاق الطلب المرتبط بها.',
        )
      } else {
        toast.success(
          `تم تسجيل الدفعة بنجاح (${res.payment.paymentMethodLabelAr}). المتبقي: ${formatCurrencyAmount(res.invoice.remainingBalance, res.invoice.currencyCode)}.`,
        )
      }
      if (pdfBlobUrl) {
        void handleLoadPdfPreview()
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تسجيل الدفعة المالية',
      )
      payIdempotencyRef.current = makePaymentKey('pay')
      setConfirmPayAmount(null)
    } finally {
      setIsActing(false)
    }
  }

  const handleCompleteLinkedOrder = async () => {
    if (!invoice || isCompletingOrder) return
    setIsCompletingOrder(true)
    try {
      await completeOrderApi(invoice.orderId)
      toast.success(`تم إكمال وإغلاق الطلب ${invoice.orderNumber} بنجاح`)
      triggerRefresh()
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : 'تعذّر إغلاق الطلب؛ افتح صفحة الطلب للتحقق من حالته الحالية',
      )
    } finally {
      setIsCompletingOrder(false)
    }
  }

  const handleRefundSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!refundTarget || isActing) return
    const amt = Number(refundAmount)
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('مبلغ الاسترجاع غير صالح')
      return
    }
    setIsActing(true)
    try {
      const res = await refundPaymentApi(refundTarget.id, {
        amount: amt,
        reason: refundReason.trim(),
        idempotencyKey: refundIdempotencyRef.current,
      })
      setInvoice(res.invoice)
      setRefundTarget(null)
      setRefundReason('')
      refundIdempotencyRef.current = makePaymentKey('ref')
      toast.success('تم تسجيل سجل الاسترجاع المالي بنجاح')
      if (pdfBlobUrl) void handleLoadPdfPreview()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر تنفيذ الاسترجاع المالي',
      )
      refundIdempotencyRef.current = makePaymentKey('ref')
    } finally {
      setIsActing(false)
    }
  }

  const handleVoidSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!invoice || isActing) return
    setIsActing(true)
    try {
      const updated = await voidInvoiceApi(invoice.id, voidReason.trim())
      setInvoice(updated)
      setShowVoidModal(false)
      setVoidReason('')
      toast.success('تم الإلغاء المحاسبي للفاتورة مع الاحتفاظ بسجلها التاريخي')
      if (pdfBlobUrl) void handleLoadPdfPreview()
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'تعذّر إلغاء الفاتورة',
      )
    } finally {
      setIsActing(false)
    }
  }

  const canRegisterPayment =
    isStaff &&
    invoice &&
    invoice.invoiceStatus !== 'void' &&
    invoice.invoiceStatus !== 'refunded' &&
    invoice.remainingBalance > 0

  const hasTax = Boolean(
    invoice && (invoice.taxRatePct > 0 || invoice.taxAmount > 0),
  )
  const needsOrderCompletion = Boolean(
    isStaff &&
      invoice &&
      invoice.paymentStatus === 'paid' &&
      invoice.orderStatus !== 'completed' &&
      invoice.orderStatus !== 'cancelled',
  )

  return (
    <div className="workspace-container" dir="rtl">
      <BillingSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>
              {invoice
                ? `${hasTax ? 'فاتورة ضريبية' : 'فاتورة'} رقم ${formatRef(invoice.invoiceNumber)}`
                : 'تفاصيل الفاتورة'}
            </h1>
            {invoice && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                مرتبطة بالطلب{' '}
                <AppLink to={`/orders/${invoice.orderId}`}>
                  <strong className="nowrap">{formatRef(invoice.orderNumber)}</strong>
                </AppLink>{' '}
                • تاريخ الإصدار:{' '}
                <span className="nowrap">{formatDateTime(invoice.issuedAt)}</span>
              </p>
            )}
          </div>
          <div className="inline-actions">
            <button
              type="button"
              className={`btn btn-sm btn-primary ${loadingPdf ? 'is-loading' : ''}`}
              disabled={loadingPdf || !invoice}
              onClick={() => void handleLoadPdfPreview()}
            >
              <Eye size={15} aria-hidden="true" />
              معاينة PDF
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={loadingPdf || !invoice}
              onClick={() => void handleDownloadPdf()}
            >
              <Download size={15} aria-hidden="true" />
              تحميل PDF
            </button>
            {isManager &&
              invoice &&
              invoice.invoiceStatus !== 'void' &&
              invoice.invoiceStatus !== 'refunded' &&
              invoice.netPaidAmount === 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-outline"
                  onClick={() => setShowVoidModal(true)}
                >
                  إلغاء الفاتورة
                </button>
              )}
            <AppLink to="/billing" className="btn btn-sm btn-outline">
              العودة للفواتير
            </AppLink>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading && !invoice ? (
          <p className="muted-text">جارٍ تحميل الفاتورة…</p>
        ) : (
          invoice && (
            <>
              {invoice.voidReason && (
                <div className="alert-banner alert-error">
                  <strong>هذه الفاتورة ملغاة:</strong> {invoice.voidReason}
                  {isStaff && invoice.voidedByName
                    ? ` — بواسطة ${invoice.voidedByName}`
                    : ''}
                </div>
              )}

              {needsOrderCompletion && (
                <div
                  className="alert-banner alert-success"
                  role="status"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.85rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    <CheckCircle2 size={20} aria-hidden="true" />
                    <div>
                      <strong>تم سداد الفاتورة بالكامل!</strong>{' '}
                      الطلب المرتبط ({formatRef(invoice.orderNumber)}) لم يُغلق بعد — يُرجى إكماله لإغلاق دورة الخدمة وتحرير الطاولة.
                    </div>
                  </div>
                  <div className="inline-actions">
                    {invoice.orderStatus === 'served' && (
                      <button
                        type="button"
                        className={`btn btn-sm btn-success ${isCompletingOrder ? 'is-loading' : ''}`}
                        disabled={isCompletingOrder}
                        onClick={() => void handleCompleteLinkedOrder()}
                      >
                        إكمال وإغلاق الطلب الآن
                      </button>
                    )}
                    <AppLink
                      to={`/orders/${invoice.orderId}`}
                      className="btn btn-sm btn-outline"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      فتح صفحة الطلب
                    </AppLink>
                  </div>
                </div>
              )}

              <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">إجمالي الفاتورة</span>
                  <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                    {formatCurrencyAmount(
                      invoice.totalAmount,
                      invoice.currencyCode,
                    )}
                  </span>
                  <span className="kpi-sub">
                    فرعي: {formatCurrencyAmount(invoice.subtotal, invoice.currencyCode)}
                    {invoice.discountAmount > 0
                      ? ` • خصم: ${formatCurrencyAmount(invoice.discountAmount, invoice.currencyCode)}`
                      : ''}
                    {hasTax
                      ? ` • ضريبة (${formatPercent(invoice.taxRatePct)}): ${formatCurrencyAmount(invoice.taxAmount, invoice.currencyCode)}`
                      : ''}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">إجمالي المدفوع</span>
                  <span
                    className="kpi-value"
                    style={{ fontSize: '1.3rem', color: 'var(--success)' }}
                  >
                    {formatCurrencyAmount(
                      invoice.netPaidAmount,
                      invoice.currencyCode,
                    )}
                  </span>
                  {invoice.refundedAmount > 0 && (
                    <span className="kpi-sub" style={{ color: 'var(--danger)' }}>
                      مسترد: {formatCurrencyAmount(invoice.refundedAmount, invoice.currencyCode)}
                    </span>
                  )}
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">الرصيد المتبقي</span>
                  <span
                    className="kpi-value"
                    style={{
                      fontSize: '1.3rem',
                      color:
                        invoice.remainingBalance > 0
                          ? 'var(--warning)'
                          : 'var(--success)',
                    }}
                  >
                    {formatCurrencyAmount(
                      invoice.remainingBalance,
                      invoice.currencyCode,
                    )}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">حالة السداد</span>
                  <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                    <span className={`p7-pill p7-status-${invoice.paymentStatus}`}>
                      {invoice.paymentStatusLabelAr}
                    </span>
                  </span>
                  <span className="kpi-sub">
                    الزبون: {invoice.customer.name}
                  </span>
                </div>
              </div>

              {/* تفاصيل الفاتورة */}
              <div className="invoice-document-sheet" style={{ marginBottom: '1rem' }}>
                <div className="inventory-split-grid" style={{ marginBottom: '0.9rem' }}>
                  <div>
                    <strong>{invoice.restaurant.nameAr}</strong>
                    {invoice.restaurant.nameEn && (
                      <span className="muted-text"> ({invoice.restaurant.nameEn})</span>
                    )}
                    <div className="field-hint">{invoice.restaurant.addressAr}</div>
                    <div className="field-hint nowrap">
                      <span className="num">{invoice.restaurant.phone}</span>
                      {hasTax && invoice.restaurant.taxNumber
                        ? ` • الرقم الضريبي: ${formatRef(invoice.restaurant.taxNumber)}`
                        : ''}
                    </div>
                  </div>
                  <div>
                    <strong>الزبون:</strong> {invoice.customer.name}
                    <div className="field-hint">
                      <span className="num">{invoice.customer.phone ?? '—'}</span>
                      {invoice.customer.email ? ` • ${invoice.customer.email}` : ''}
                    </div>
                    {isStaff && (
                      <div className="field-hint">
                        أُصدرت بواسطة: {invoice.issuedByName ?? 'النظام'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="data-table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>الصنف</th>
                        {isStaff && <th>الرمز</th>}
                        <th>الكمية</th>
                        <th>سعر الوحدة</th>
                        <th>الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.items.map((item) => (
                        <tr key={item.orderItemId}>
                          <td>
                            <strong>{item.nameAr}</strong>
                            {item.nameEn && (
                              <div className="field-hint">{item.nameEn}</div>
                            )}
                          </td>
                          {isStaff && <td className="nowrap">{formatRef(item.sku)}</td>}
                          <td className="num">{item.quantity}</td>
                          <td className="nowrap">
                            {formatCurrencyAmount(
                              item.unitPrice,
                              invoice.currencyCode,
                            )}
                          </td>
                          <td className="nowrap">
                            <strong>
                              {formatCurrencyAmount(
                                item.lineTotal,
                                invoice.currencyCode,
                              )}
                            </strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {isStaff && settings?.gatewayStatus === 'internal_pos_only' && (
                <div className="alert-banner alert-info" role="note">
                  <strong>نقطة البيع الداخلية:</strong>{' '}
                  تُسجَّل المدفوعات النقدية والبطاقة والتحويلات مباشرةً ضمن سجل الفواتير.
                </div>
              )}

              {failedRecovery && canRegisterPayment && (
                <div className="alert-banner alert-warning" role="alert">
                  <strong>تعذّر إتمام الدفع — خيارات الاسترداد السريع:</strong>
                  <div style={{ margin: '0.35rem 0 0.65rem' }}>
                    السبب المسجل: {failedRecovery.reason}
                  </div>
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setPayMethod(failedRecovery.failedMethod)
                        setPayAmount(failedRecovery.amount.toFixed(2))
                        setRecordAsFailed(false)
                        setFailedRecovery(null)
                      }}
                    >
                      إعادة المحاولة بنفس الوسيلة
                    </button>
                    {failedRecovery.alternatives.map((alt) => (
                      <button
                        key={alt.code}
                        type="button"
                        className="btn btn-sm btn-gold"
                        onClick={() => {
                          setPayMethod(alt.code)
                          setPayAmount(failedRecovery.amount.toFixed(2))
                          setRecordAsFailed(false)
                          setFailedRecovery(null)
                        }}
                      >
                        تبديل إلى: {alt.labelAr}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* نموذج تسجيل دفعة مالية ذرية (كاملة أو جزئية) */}
              {canRegisterPayment && (
                <form
                  onSubmit={(e) => void handleRecordPayment(e)}
                  className="detail-drawer-panel"
                  style={{ marginTop: 0, marginBottom: '1rem' }}
                >
                  <div className="surface-header" style={{ marginBottom: '0.6rem' }}>
                    <h3 style={{ margin: 0 }}>
                      تسجيل دفعة مالية (يدعم الدفع الكامل والدفعات الجزئية)
                    </h3>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() =>
                        setPayAmount(invoice.remainingBalance.toFixed(2))
                      }
                    >
                      تعبئة كامل المتبقي (
                      {formatCurrencyAmount(
                        invoice.remainingBalance,
                        invoice.currencyCode,
                      )}
                      )
                    </button>
                  </div>
                  <div className="form-grid-3">
                    <div className="field-group">
                      <label htmlFor="pay-amt">
                        المبلغ ({invoice.currencyCode}) *
                      </label>
                      <input
                        id="pay-amt"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={invoice.remainingBalance}
                        required
                        className="field-input ltr-input"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="pay-method">طريقة الدفع *</label>
                      <select
                        id="pay-method"
                        className="field-select"
                        value={payMethod}
                        onChange={(e) =>
                          setPayMethod(e.target.value as PaymentMethod)
                        }
                      >
                        {(settings?.enabledPaymentMethods ?? []).map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.labelAr}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor="pay-ref">المرجع / رقم الإيصال (اختياري)</label>
                      <input
                        id="pay-ref"
                        type="text"
                        maxLength={120}
                        className="field-input ltr-input"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                        placeholder="مثل: POS-9921 أو BANK-102"
                      />
                    </div>
                  </div>
                  <div className="field-group" style={{ marginTop: '0.6rem' }}>
                    <label htmlFor="pay-notes">ملاحظات الدفعة</label>
                    <input
                      id="pay-notes"
                      type="text"
                      maxLength={400}
                      className="field-input"
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                    />
                  </div>
                  <div style={{ marginTop: '0.65rem' }}>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={recordAsFailed}
                        onChange={(e) => setRecordAsFailed(e.target.checked)}
                      />
                      <span>تسجيل هذه المحاولة كعملية دفع فاشلة (مثل رفض البطاقة أو انقطاع الشبكة)</span>
                    </label>
                    {recordAsFailed && (
                      <div className="field-group" style={{ marginTop: '0.5rem' }}>
                        <label htmlFor="pay-fail-reason">سبب فشل المحاولة *</label>
                        <input
                          id="pay-fail-reason"
                          type="text"
                          required
                          className="field-input"
                          placeholder="مثال: رصيد غير كافٍ أو رفض البطاقة البنكية"
                          value={failureReason}
                          onChange={(e) => setFailureReason(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                  <div className="form-actions" style={{ marginTop: '0.8rem' }}>
                    <button
                      type="submit"
                      className={`btn ${recordAsFailed ? 'btn-danger' : 'btn-primary'} ${isActing ? 'is-loading' : ''}`}
                      disabled={isActing}
                    >
                      {recordAsFailed
                        ? 'توثيق محاولة الدفع الفاشلة'
                        : 'تأكيد وتسجيل الدفعة'}
                    </button>
                  </div>
                </form>
              )}

              {/* سجل الدفعات والاسترجاعات */}
              <div style={{ marginBottom: '1rem' }}>
                <h2>
                  {isStaff ? 'سجل الدفعات والاسترجاعات' : 'المدفوعات المسجلة'} (
                  {arabicCount(invoice.payments.length, {
                    one: 'عملية',
                    two: 'عمليتان',
                    few: 'عمليات',
                    many: 'عملية',
                  })}
                  )
                </h2>
                {invoice.payments.length === 0 ? (
                  <p className="muted-text">لا توجد دفعات مسجلة لهذه الفاتورة بعد.</p>
                ) : (
                  <div className="data-table-wrapper">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {isStaff && <th>المحاولة</th>}
                          <th>المبلغ</th>
                          <th>الطريقة</th>
                          <th>الحالة</th>
                          <th>المرجع والملاحظات</th>
                          {isStaff && <th>المستلم</th>}
                          <th>التاريخ</th>
                          {isManager && <th>استرجاع</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {invoice.payments.map((p) => (
                          <tr key={p.id}>
                            {isStaff && <td className="num">{p.attemptNumber}</td>}
                            <td
                              className="nowrap"
                              style={{
                                fontWeight: 700,
                                color: p.isRefund
                                  ? 'var(--danger)'
                                  : 'var(--success)',
                              }}
                            >
                              {p.isRefund ? '−' : ''}
                              {formatCurrencyAmount(
                                p.amount,
                                invoice.currencyCode,
                              )}
                            </td>
                            <td>{p.paymentMethodLabelAr}</td>
                            <td>
                              <span className={`p7-pill p7-status-${p.status}`}>
                                {p.statusLabelAr}
                              </span>
                            </td>
                            <td>
                              <div className="nowrap">
                                {p.reference && p.reference.trim() !== ''
                                  ? formatRef(p.reference)
                                  : '—'}
                              </div>
                              {isStaff && p.notes && (
                                <div className="field-hint">{p.notes}</div>
                              )}
                              {p.failureReason && (
                                <div className="field-hint">{p.failureReason}</div>
                              )}
                            </td>
                            {isStaff && <td>{p.processedByName ?? '—'}</td>}
                            <td className="nowrap">
                              {formatDateTime(p.paidAt ?? p.createdAt)}
                            </td>
                            {isManager && (
                              <td>
                                {p.status === 'succeeded' &&
                                p.refundableRemainingAmount > 0 ? (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger-outline"
                                    onClick={() => {
                                      setRefundTarget(p)
                                      setRefundAmount(
                                        p.refundableRemainingAmount.toFixed(2),
                                      )
                                      setRefundReason('')
                                      refundIdempotencyRef.current =
                                        makePaymentKey('ref')
                                    }}
                                  >
                                    استرجاع
                                  </button>
                                ) : (
                                  <span className="muted-text">—</span>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* معاينة PDF داخل الصفحة */}
              {pdfBlobUrl && (
                <div style={{ marginBottom: '1rem' }}>
                  <div className="surface-header">
                    <h2>معاينة الفاتورة (PDF)</h2>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() => {
                        URL.revokeObjectURL(pdfBlobUrl)
                        setPdfBlobUrl(null)
                      }}
                    >
                      إغلاق المعاينة
                    </button>
                  </div>
                  <iframe
                    src={pdfBlobUrl}
                    title={`فاتورة ${invoice.invoiceNumber}`}
                    className="invoice-pdf-frame"
                  />
                </div>
              )}

              {/* السجل التدقيقي المالي (للموظفين فقط — مرتب من الأحدث إلى الأقدم) */}
              {isStaff && (
                <div>
                  <h3>
                    السجل المالي ({arabicCount(invoice.auditEvents.length, {
                      one: 'حدث',
                      two: 'حدثان',
                      few: 'أحداث',
                      many: 'حدثاً',
                    })})
                  </h3>
                  <div className="alert-list-stack">
                    {invoice.auditEvents.map((ev) => (
                      <div key={ev.id} className="inventory-alert-card">
                        <div>
                          <strong>{ev.titleAr}</strong>
                          <div className="field-hint">{ev.messageAr}</div>
                          <div className="field-hint nowrap">
                            {formatDateTime(ev.createdAt)}
                            {ev.actorName ? ` • ${ev.actorName}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )
        )}
      </section>

      <ConfirmDialog
        open={confirmPayAmount !== null && Boolean(invoice)}
        title={recordAsFailed ? 'تأكيد توثيق محاولة دفع فاشلة' : 'تأكيد تسجيل الدفعة'}
        message={
          invoice && confirmPayAmount !== null
            ? recordAsFailed
              ? `هل تريد توثيق محاولة دفع فاشلة بمبلغ ${formatCurrencyAmount(confirmPayAmount, invoice.currencyCode)} على الفاتورة ${invoice.invoiceNumber}؟`
              : `تأكيد تسجيل دفعة بمبلغ ${formatCurrencyAmount(confirmPayAmount, invoice.currencyCode)} على الفاتورة ${invoice.invoiceNumber}؟`
            : ''
        }
        confirmLabel={recordAsFailed ? 'توثيق الفشل' : 'تأكيد التسجيل'}
        danger={recordAsFailed}
        isSubmitting={isActing}
        onConfirm={() => void executeRecordPayment()}
        onCancel={() => setConfirmPayAmount(null)}
      />

      {/* نافذة الاسترجاع المالي */}
      {refundTarget && isManager && invoice && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <h2 style={{ marginTop: 0 }}>استرجاع مالي بسجل مستقل</h2>
            <p className="muted-text">
              لن يُحذف أو يُعدَّل سجل الدفع الأصلي؛ سيُنشأ سجل استرجاع مستقل مرتبط بالدفعة #
              {refundTarget.attemptNumber}. الحد الأقصى المتاح للاسترجاع:{' '}
              <strong>
                {formatCurrencyAmount(
                  refundTarget.refundableRemainingAmount,
                  invoice.currencyCode,
                )}
              </strong>
              .
            </p>
            <form onSubmit={(e) => void handleRefundSubmit(e)} className="form-stack">
              <div className="field-group">
                <label htmlFor="ref-amt">مبلغ الاسترجاع *</label>
                <input
                  id="ref-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={refundTarget.refundableRemainingAmount}
                  required
                  className="field-input ltr-input"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="ref-reason">سبب الاسترجاع المالي *</label>
                <textarea
                  id="ref-reason"
                  rows={2}
                  required
                  minLength={5}
                  className="field-textarea"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-danger-outline"
                  disabled={isActing}
                >
                  {isActing ? 'جارٍ التسجيل…' : 'تأكيد تسجيل الاسترجاع'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setRefundTarget(null)}
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* نافذة الإلغاء المحاسبي (Void) */}
      {showVoidModal && isManager && invoice && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <h2 style={{ marginTop: 0 }}>
              إلغاء محاسبي (Void) للفاتورة {invoice.invoiceNumber}
            </h2>
            <p className="muted-text">
              تبقى الفاتورة محفوظة في السجل التاريخي بحالة «ملغاة محاسبياً» دون حذف.
            </p>
            <form onSubmit={(e) => void handleVoidSubmit(e)} className="form-stack">
              <div className="field-group">
                <label htmlFor="void-reason">سبب الإلغاء المحاسبي *</label>
                <textarea
                  id="void-reason"
                  rows={2}
                  required
                  minLength={5}
                  className="field-textarea"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-danger-outline"
                  disabled={isActing}
                >
                  تأكيد الإلغاء المحاسبي
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowVoidModal(false)}
                >
                  تراجع
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
