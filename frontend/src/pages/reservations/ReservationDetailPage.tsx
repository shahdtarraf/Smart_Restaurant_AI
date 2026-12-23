import { formatDateTime, formatRef } from '../../utils/format'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import ReservationsSubnav from '../../components/ReservationsSubnav'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  assignReservationTableApi,
  cancelReservationApi,
  checkTableAvailabilityApi,
  completeReservationApi,
  confirmReservationApi,
  fetchReservationDetailApi,
  markReservationNoShowApi,
  seatReservationApi,
} from '../../services/phase7Service'
import {
  ORDER_PAYMENT_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  type OrderLifecycleStatus,
  type OrderPaymentStatus,
} from '../../types/orders'
import {
  RESERVATION_STATUS_LABELS_AR,
  type ReservationDetail,
  type ReservationStatus,
  type TableAvailabilityCandidate,
} from '../../types/phase7'

const FLOW_STEPS: ReservationStatus[] = [
  'pending',
  'confirmed',
  'seated',
  'completed',
]

export default function ReservationDetailPage({
  reservationId,
}: {
  reservationId: string
}) {
  const { user } = useAuth()
  const toast = useToast()
  const [confirmNoShow, setConfirmNoShow] = useState(false)
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [detail, setDetail] = useState<ReservationDetail | null>(null)
  const [suggestedTables, setSuggestedTables] = useState<
    TableAvailabilityCandidate[]
  >([])
  const [selectedTableId, setSelectedTableId] = useState('')
  const [showCancelBox, setShowCancelBox] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isActing, setIsActing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  useDomainRealtime({
    channelName: isStaff
      ? 'frontdesk-reservations-feed'
      : `customer-reservations:${user?.id ?? 'anon'}`,
    enabled: Boolean(user),
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    let cancelled = false
    void fetchReservationDetailApi(reservationId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res)
          setSelectedTableId(res.tableId ?? '')
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل تفاصيل الحجز',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reservationId, refreshTick])

  const loadAvailableTablesForSlot = async () => {
    if (!detail) return
    try {
      const avail = await checkTableAvailabilityApi({
        reservedFrom: detail.reservedFrom,
        reservedUntil: detail.reservedUntil,
        partySize: detail.partySize,
        zone: detail.preferredZone,
        excludeReservationId: detail.id,
      })
      setSuggestedTables(avail.availableTables)
      if (!selectedTableId && avail.recommendedTableId) {
        setSelectedTableId(avail.recommendedTableId)
      }
    } catch {
      // ignore helper error
    }
  }

  const runAction = async (
    action: () => Promise<ReservationDetail>,
    msg: string,
  ) => {
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await action()
      setDetail(updated)
      setSuccessMsg(msg)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تنفيذ الإجراء',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault()
    await runAction(
      () => cancelReservationApi(reservationId, cancelReason.trim()),
      'تم إلغاء الحجز وتحرير الطاولة المرتبطة بنجاح.',
    )
    setShowCancelBox(false)
    setCancelReason('')
  }

  const stepIndex = detail ? FLOW_STEPS.indexOf(detail.status) : -1

  return (
    <div className="workspace-container" dir="rtl">
      <ReservationsSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>
              {detail
                ? `تفاصيل الحجز: ${detail.confirmationCode}`
                : 'تفاصيل الحجز'}
            </h1>
            {detail && (
              <p className="muted-text" style={{ marginBottom: 0 }}>
                {detail.localDate} • {detail.localStartTime} – {detail.localEndTime}{' '}
                ({detail.durationMinutes} دقيقة)
                {detail.crossesMidnight ? ' • يمتد لما بعد منتصف الليل' : ''}
              </p>
            )}
          </div>
          <div className="inline-controls">
            {detail &&
              detail.status !== 'completed' &&
              detail.status !== 'cancelled' &&
              detail.status !== 'no_show' && (
                <AppLink
                  to={`/reservations/${detail.id}/edit`}
                  className="btn btn-sm btn-outline"
                >
                  تعديل الحجز
                </AppLink>
              )}
            <AppLink to="/reservations" className="btn btn-sm btn-outline">
              العودة إلى القائمة
            </AppLink>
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

        {isLoading && !detail ? (
          <p className="muted-text">جارٍ تحميل تفاصيل الحجز…</p>
        ) : (
          detail && (
            <>
              {detail.status === 'cancelled' || detail.status === 'no_show' ? (
                <div className="alert-banner alert-error">
                  <strong>{detail.statusLabelAr}</strong>
                  {detail.cancellationReason
                    ? ` — السبب: ${detail.cancellationReason}`
                    : ''}
                </div>
              ) : (
                <div className="order-stepper">
                  {FLOW_STEPS.map((st, idx) => (
                    <div
                      key={st}
                      className={`order-step-item ${
                        idx === stepIndex
                          ? 'current'
                          : idx < stepIndex
                            ? 'done'
                            : ''
                      }`}
                    >
                      {RESERVATION_STATUS_LABELS_AR[st]}
                    </div>
                  ))}
                </div>
              )}

              <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
                <div className="kpi-card">
                  <span className="kpi-label">الزبون / الضيف</span>
                  <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                    {detail.customerName}
                  </span>
                  <span className="kpi-sub ltr-input">
                    {detail.customerPhone ?? 'بدون هاتف'}{' '}
                    {detail.customerEmail ? `• ${detail.customerEmail}` : ''}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">عدد الضيوف والمنطقة</span>
                  <span className="kpi-value" style={{ fontSize: '1.25rem' }}>
                    {detail.partySize} ضيوف
                  </span>
                  <span className="kpi-sub">{detail.preferredZoneLabelAr}</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">الطاولة المخصصة</span>
                  <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                    {detail.tableLabel
                      ? `#${detail.tableNumber} ${detail.tableLabel}`
                      : 'غير مخصصة بعد'}
                  </span>
                  <span className="kpi-sub">
                    {detail.tableCapacity
                      ? `سعة ${detail.tableCapacity} مقاعد`
                      : 'يمكن التخصيص أدناه'}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">الحالة وفترة السماح</span>
                  <span className="kpi-value" style={{ fontSize: '1.15rem' }}>
                    {detail.statusLabelAr}
                  </span>
                  <span className="kpi-sub">
                    فترة سماح عدم الحضور: {detail.gracePeriodMinutes} دقيقة
                  </span>
                </div>
              </div>

              {(detail.specialRequests || detail.reservationNotes) && (
                <div className="kds-note-banner" style={{ marginBottom: '1rem' }}>
                  {detail.specialRequests && (
                    <div>
                      <strong>طلبات خاصة:</strong> {detail.specialRequests}
                    </div>
                  )}
                  {detail.reservationNotes && (
                    <div>
                      <strong>ملاحظات الحجز:</strong> {detail.reservationNotes}
                    </div>
                  )}
                </div>
              )}

              {/* إجراءات دورة حياة الحجز */}
              <div className="inline-controls" style={{ marginBottom: '1rem' }}>
                {isStaff && detail.status === 'pending' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={isActing}
                    onClick={() =>
                      void runAction(
                        () => confirmReservationApi(detail.id),
                        'تم تأكيد الحجز بنجاح.',
                      )
                    }
                  >
                    تأكيد الحجز
                  </button>
                )}

                {isStaff &&
                  (detail.status === 'confirmed' ||
                    detail.status === 'reminded') && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={isActing}
                      onClick={() =>
                        void runAction(
                          () =>
                            seatReservationApi(
                              detail.id,
                              selectedTableId || detail.tableId,
                            ),
                          'تم تسجيل جلوس الضيوف وتحديث حالة الطاولة إلى مشغولة.',
                        )
                      }
                    >
                      تسجيل الجلوس (Seat)
                    </button>
                  )}

                {isStaff && detail.status === 'seated' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={isActing}
                    onClick={() =>
                      void runAction(
                        () => completeReservationApi(detail.id),
                        'تم إكمال الحجز وتحويل الطاولة للتنظيف.',
                      )
                    }
                  >
                    إكمال الحجز (Complete)
                  </button>
                )}

                {isStaff &&
                  (detail.status === 'confirmed' ||
                    detail.status === 'reminded') && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-outline"
                      disabled={isActing}
                      onClick={() => setConfirmNoShow(true)}
                    >
                      تسجيل عدم حضور (No-Show)
                    </button>
                  )}

                {(detail.status === 'pending' ||
                  detail.status === 'confirmed' ||
                  detail.status === 'reminded') && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    disabled={isActing}
                    onClick={() => setShowCancelBox((v) => !v)}
                  >
                    {showCancelBox ? 'تراجع' : 'إلغاء الحجز'}
                  </button>
                )}
              </div>

              {/* تخصيص أو نقل الطاولة */}
              {isStaff &&
                detail.status !== 'completed' &&
                detail.status !== 'cancelled' &&
                detail.status !== 'no_show' && (
                  <div className="detail-drawer-panel" style={{ marginTop: 0, marginBottom: '1rem' }}>
                    <div className="surface-header" style={{ marginBottom: '0.5rem' }}>
                      <h3 style={{ margin: 0 }}>تخصيص أو نقل الطاولة</h3>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => void loadAvailableTablesForSlot()}
                      >
                        عرض الطاولات المتاحة للفترة
                      </button>
                    </div>
                    <div className="inline-controls">
                      <select
                        className="field-select"
                        style={{ maxWidth: '340px' }}
                        value={selectedTableId}
                        onChange={(e) => setSelectedTableId(e.target.value)}
                      >
                        <option value="">— اختر طاولة متاحة —</option>
                        {suggestedTables.map((t) => (
                          <option key={t.id} value={t.id}>
                            #{t.tableNumber} — {t.label} (سعة {t.capacity} • {t.zoneLabelAr})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={isActing || !selectedTableId}
                        onClick={() =>
                          void runAction(
                            () =>
                              assignReservationTableApi(
                                detail.id,
                                selectedTableId,
                              ),
                            'تم تخصيص / نقل الطاولة للحجز بنجاح.',
                          )
                        }
                      >
                        تعيين / نقل الطاولة
                      </button>
                    </div>
                  </div>
                )}

              {showCancelBox && (
                <form
                  className="detail-drawer-panel"
                  style={{ marginTop: 0, marginBottom: '1rem' }}
                  onSubmit={(e) => void handleCancelSubmit(e)}
                >
                  <h3 style={{ marginTop: 0 }}>تأكيد إلغاء الحجز</h3>
                  <div className="field-group">
                    <label htmlFor="res-cancel-reason">سبب الإلغاء *</label>
                    <input
                      id="res-cancel-reason"
                      type="text"
                      required
                      minLength={3}
                      className="field-input"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="اذكر سبب الإلغاء…"
                    />
                  </div>
                  <div className="form-actions">
                    <button
                      type="submit"
                      className="btn btn-sm btn-danger-outline"
                      disabled={isActing}
                    >
                      تأكيد الإلغاء النهائي
                    </button>
                  </div>
                </form>
              )}

              {/* السجل الزمني والطلبات المرتبطة */}
              <div className="inventory-split-grid">
                <div>
                  <h3>سجل أحداث الحجز ({detail.auditEvents.length})</h3>
                  {detail.auditEvents.length === 0 ? (
                    <p className="muted-text">لا توجد أحداث مسجلة بعد.</p>
                  ) : (
                    <div className="alert-list-stack">
                      {detail.auditEvents.map((ev) => (
                        <div key={ev.id} className="inventory-alert-card">
                          <div>
                            <strong>{ev.titleAr}</strong>
                            <div className="field-hint">{ev.messageAr}</div>
                            <div className="field-hint">
                              <span className="nowrap">{formatDateTime(ev.createdAt)}</span>
                              {isStaff && ev.actorName ? ` • ${ev.actorName}` : ''}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3>الطلبات المرتبطة بالحجز ({detail.linkedOrders.length})</h3>
                  {detail.linkedOrders.length === 0 ? (
                    <p className="muted-text">لا توجد طلبات مرتبطة بهذا الحجز.</p>
                  ) : (
                    <div className="alert-list-stack">
                      {detail.linkedOrders.map((o) => (
                        <div key={o.id} className="inventory-alert-card">
                          <div>
                            <AppLink to={`/orders/${o.id}`} className="nowrap">
                              <strong>{formatRef(o.orderNumber)}</strong>
                            </AppLink>
                            <div className="field-hint">
                              الحالة:{' '}
                              {ORDER_STATUS_LABELS_AR[o.orderStatus as OrderLifecycleStatus] ??
                                o.orderStatus}{' '}
                              • السداد:{' '}
                              {ORDER_PAYMENT_LABELS_AR[o.paymentStatus as OrderPaymentStatus] ??
                                o.paymentStatus}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )
        )}
      </section>

      <ConfirmDialog
        open={confirmNoShow}
        title="تأكيد تسجيل عدم الحضور"
        message="هل تريد تسجيل عدم حضور الضيوف بعد انقضاء فترة السماح وتحرير الطاولة المحجوزة؟"
        confirmLabel="تسجيل عدم حضور"
        danger
        isSubmitting={isActing}
        onConfirm={() => {
          if (!detail) return
          setConfirmNoShow(false)
          void runAction(
            () => markReservationNoShowApi(detail.id),
            'تم تسجيل عدم الحضور وتحرير الطاولة.',
          ).then(() => toast.info('تم تسجيل عدم الحضور وتحرير الطاولة.'))
        }}
        onCancel={() => setConfirmNoShow(false)}
      />
    </div>
  )
}
