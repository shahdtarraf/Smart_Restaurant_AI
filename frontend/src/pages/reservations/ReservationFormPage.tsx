import { type FormEvent, useEffect, useRef, useState } from 'react'
import ReservationsSubnav from '../../components/ReservationsSubnav'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { navigateTo } from '../../router/navigation'
import { ApiError } from '../../services/api'
import { fetchCustomersApi } from '../../services/authService'
import {
  checkTableAvailabilityApi,
  createReservationApi,
  fetchReservationDetailApi,
  updateReservationApi,
} from '../../services/phase7Service'
import type { UserDetail } from '../../types/auth'
import {
  TABLE_ZONE_LABELS_AR,
  type TableAvailabilityResponse,
  type TableZone,
} from '../../types/phase7'

function getTodayDate(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function createClientIdempotencyKey(): string {
  return `res_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export default function ReservationFormPage({
  reservationId,
}: {
  reservationId?: string
}) {
  const { user } = useAuth()
  const isEdit = Boolean(reservationId)
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const urlParams = new URLSearchParams(window.location.search)

  const [bookingMode, setBookingMode] = useState<'registered' | 'guest'>(
    isStaff ? 'guest' : 'registered',
  )
  const [customers, setCustomers] = useState<UserDetail[]>([])
  const [customerId, setCustomerId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [partySize, setPartySize] = useState(
    urlParams.get('partySize') || '4',
  )
  const [preferredZone, setPreferredZone] = useState<TableZone>(
    (urlParams.get('zone') as TableZone) || 'indoor',
  )
  const [reservationDate, setReservationDate] = useState(
    urlParams.get('date') || getTodayDate(),
  )
  const [startTime, setStartTime] = useState(
    urlParams.get('startTime') || '20:00',
  )
  const [durationMinutes, setDurationMinutes] = useState(
    urlParams.get('duration') || '90',
  )
  const [gracePeriodMinutes, setGracePeriodMinutes] = useState('15')
  const [tableId, setTableId] = useState(urlParams.get('tableId') || '')
  const [autoAssignTable, setAutoAssignTable] = useState(true)
  const [initialStatus, setInitialStatus] = useState<'pending' | 'confirmed'>(
    'confirmed',
  )
  const [specialRequests, setSpecialRequests] = useState('')
  const [reservationNotes, setReservationNotes] = useState('')

  const [availability, setAvailability] =
    useState<TableAvailabilityResponse | null>(null)
  const [checkingAvail, setCheckingAvail] = useState(false)
  const [isLoading, setIsLoading] = useState(isEdit)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const idempotencyKeyRef = useRef<string>(createClientIdempotencyKey())

  useEffect(() => {
    if (!isStaff) return
    void fetchCustomersApi()
      .then((list) => setCustomers(list))
      .catch(() => undefined)
  }, [isStaff])

  useEffect(() => {
    if (!reservationId) return
    let cancelled = false
    void fetchReservationDetailApi(reservationId)
      .then((res) => {
        if (cancelled) return
        setBookingMode(res.isGuestReservation ? 'guest' : 'registered')
        setCustomerId(res.customerId ?? '')
        setCustomerName(res.customerName)
        setCustomerPhone(res.customerPhone ?? '')
        setCustomerEmail(res.customerEmail ?? '')
        setPartySize(String(res.partySize))
        setPreferredZone(res.preferredZone)
        setReservationDate(res.localDate)
        setStartTime(res.localStartTime)
        setDurationMinutes(String(res.durationMinutes))
        setGracePeriodMinutes(String(res.gracePeriodMinutes))
        setTableId(res.tableId ?? '')
        setSpecialRequests(res.specialRequests ?? '')
        setReservationNotes(res.reservationNotes ?? '')
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل بيانات الحجز',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reservationId])

  const handleCheckTables = async () => {
    setCheckingAvail(true)
    setErrorMsg(null)
    try {
      const res = await checkTableAvailabilityApi({
        date: reservationDate,
        startTime,
        durationMinutes: Number(durationMinutes),
        partySize: Number(partySize),
        zone: preferredZone,
        excludeReservationId: reservationId,
      })
      setAvailability(res)
      if (!tableId && res.recommendedTableId) {
        setTableId(res.recommendedTableId)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'تعذّر فحص الطاولات المتاحة للفترة المختارة',
      )
    } finally {
      setCheckingAvail(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      if (isEdit && reservationId) {
        const updated = await updateReservationApi(reservationId, {
          ...(bookingMode === 'guest'
            ? {
                customerName: customerName.trim(),
                customerPhone: customerPhone.trim() || null,
                customerEmail: customerEmail.trim() || null,
              }
            : {
                customerPhone: customerPhone.trim() || null,
              }),
          partySize: Number(partySize),
          preferredZone,
          tableId: tableId || null,
          reservationDate,
          startTime,
          durationMinutes: Number(durationMinutes),
          gracePeriodMinutes: isStaff ? Number(gracePeriodMinutes) : undefined,
          specialRequests: specialRequests.trim() || null,
          reservationNotes: reservationNotes.trim() || null,
        })
        navigateTo(`/reservations/${updated.id}`)
      } else {
        const created = await createReservationApi({
          ...(isStaff && bookingMode === 'registered' && customerId
            ? { customerId }
            : {}),
          ...(isStaff && bookingMode === 'guest'
            ? {
                customerName: customerName.trim(),
                customerPhone: customerPhone.trim(),
                customerEmail: customerEmail.trim() || null,
              }
            : {
                customerPhone: customerPhone.trim() || null,
              }),
          partySize: Number(partySize),
          preferredZone,
          tableId: tableId || null,
          autoAssignTable: !tableId && autoAssignTable,
          reservationDate,
          startTime,
          durationMinutes: Number(durationMinutes),
          gracePeriodMinutes: isStaff ? Number(gracePeriodMinutes) : undefined,
          initialStatus: isStaff ? initialStatus : undefined,
          specialRequests: specialRequests.trim() || null,
          reservationNotes: reservationNotes.trim() || null,
          idempotencyKey: idempotencyKeyRef.current,
        })
        navigateTo(`/reservations/${created.id}`)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ الحجز',
      )
      // نجدد المفتاح فقط عند رفض منطقي حتى يمكن إعادة المحاولة بعد التصحيح
      idempotencyKeyRef.current = createClientIdempotencyKey()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <ReservationsSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{isEdit ? 'تعديل بيانات الحجز' : 'إنشاء حجز طاولة جديد'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              يدعم الحجز لزبون مسجل أو لضيف هاتفي / حضوري دون إنشاء حساب إجباري، مع فحص ذري لمنع تضارب الطاولات.
            </p>
          </div>
          <AppLink to="/reservations" className="btn btn-sm btn-outline">
            العودة إلى الحجوزات
          </AppLink>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل بيانات الحجز…</p>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="form-stack">
            {isStaff && !isEdit && (
              <div className="op-tabs-bar" style={{ marginBottom: '0.25rem' }}>
                <button
                  type="button"
                  className={`op-tab-btn ${bookingMode === 'guest' ? 'active' : ''}`}
                  onClick={() => setBookingMode('guest')}
                >
                  حجز هاتفي / حضوري لضيف (بدون حساب)
                </button>
                <button
                  type="button"
                  className={`op-tab-btn ${bookingMode === 'registered' ? 'active' : ''}`}
                  onClick={() => setBookingMode('registered')}
                >
                  حجز لزبون مسجل في النظام
                </button>
              </div>
            )}

            {isStaff && bookingMode === 'registered' && !isEdit && (
              <div className="field-group">
                <label htmlFor="res-cust-id">اختيار الزبون المسجل *</label>
                <select
                  id="res-cust-id"
                  className="field-select"
                  required
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                >
                  <option value="">— اختر الزبون —</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.email}) {c.phone ? `• ${c.phone}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isStaff && bookingMode === 'guest' && (
              <div className="form-grid-3">
                <div className="field-group">
                  <label htmlFor="res-g-name">اسم الضيف *</label>
                  <input
                    id="res-g-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    className="field-input"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="الاسم الكامل للضيف"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="res-g-phone">رقم الهاتف *</label>
                  <input
                    id="res-g-phone"
                    type="tel"
                    required
                    className="field-input ltr-input"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+9639XXXXXXXX"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="res-g-email">البريد الإلكتروني (اختياري)</label>
                  <input
                    id="res-g-email"
                    type="email"
                    className="field-input ltr-input"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="guest@example.com"
                  />
                </div>
              </div>
            )}

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="res-date">تاريخ الحجز *</label>
                <input
                  id="res-date"
                  type="date"
                  required
                  className="field-input ltr-input"
                  value={reservationDate}
                  onChange={(e) => setReservationDate(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="res-time">وقت البداية (توقيت المطعم) *</label>
                <input
                  id="res-time"
                  type="time"
                  required
                  className="field-input ltr-input"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="res-dur">المدة (دقيقة) *</label>
                <input
                  id="res-dur"
                  type="number"
                  min={30}
                  max={240}
                  step={15}
                  required
                  className="field-input ltr-input"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field-group">
                <label htmlFor="res-guests">عدد الضيوف *</label>
                <input
                  id="res-guests"
                  type="number"
                  min={1}
                  max={30}
                  required
                  className="field-input ltr-input"
                  value={partySize}
                  onChange={(e) => setPartySize(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="res-zone">المنطقة المفضلة</label>
                <select
                  id="res-zone"
                  className="field-select"
                  value={preferredZone}
                  onChange={(e) => setPreferredZone(e.target.value as TableZone)}
                >
                  <option value="indoor">{TABLE_ZONE_LABELS_AR.indoor}</option>
                  <option value="outdoor">{TABLE_ZONE_LABELS_AR.outdoor}</option>
                </select>
              </div>
              {isStaff && (
                <div className="field-group">
                  <label htmlFor="res-grace">فترة السماح لعدم الحضور (دقيقة)</label>
                  <input
                    id="res-grace"
                    type="number"
                    min={5}
                    max={60}
                    className="field-input ltr-input"
                    value={gracePeriodMinutes}
                    onChange={(e) => setGracePeriodMinutes(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* فحص الطاولات المتاحة واقتراح الأنسب */}
            <div className="detail-drawer-panel" style={{ marginTop: 0 }}>
              <div className="surface-header" style={{ marginBottom: '0.6rem' }}>
                <h3 style={{ margin: 0 }}>اختيار الطاولة واقتراحات التوفر</h3>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  disabled={checkingAvail}
                  onClick={() => void handleCheckTables()}
                >
                  {checkingAvail
                    ? 'جارٍ فحص التوفر…'
                    : 'فحص الطاولات المتاحة لهذه الفترة'}
                </button>
              </div>

              <div className="field-group">
                <label htmlFor="res-table">الطاولة المخصصة (اختياري)</label>
                <select
                  id="res-table"
                  className="field-select"
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                >
                  <option value="">
                    {autoAssignTable && !isEdit
                      ? 'تخصيص تلقائي لأفضل طاولة متاحة'
                      : 'دون تحديد طاولة الآن'}
                  </option>
                  {availability?.availableTables.map((t) => (
                    <option key={t.id} value={t.id}>
                      #{t.tableNumber} — {t.label} (سعة {t.capacity} • {t.zoneLabelAr})
                      {availability.recommendedTableId === t.id ? ' ★ الأنسب' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {!isEdit && !tableId && (
                <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', marginTop: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={autoAssignTable}
                    onChange={(e) => setAutoAssignTable(e.target.checked)}
                  />
                  <span>تخصيص أفضل طاولة متاحة تلقائياً عند الحفظ</span>
                </label>
              )}

              {availability && (
                <div className="stack-sm" style={{ marginTop: '0.65rem' }}>
                  <p className="field-hint" style={{ margin: 0 }}>
                    الفترة المحسوبة: {availability.localDate} ({availability.localStartTime} ←{' '}
                    {availability.localEndTime}) — الطاولات المتاحة:{' '}
                    <strong>{availability.availableTables.length}</strong> | غير المتاحة:{' '}
                    {availability.unavailableTables.length}
                  </p>

                  {availability.availableTables.length === 0 && (
                    <div className="alert-banner alert-warning" style={{ marginBottom: 0 }}>
                      <strong>لا توجد طاولات متاحة في هذا التوقيت تحديداً.</strong>
                      {availability.nearestAvailableSlots &&
                        availability.nearestAvailableSlots.length > 0 && (
                          <div className="stack-sm" style={{ marginTop: '0.5rem' }}>
                            <span>أقرب الأوقات المتاحة المقترحة لنفس عدد الضيوف:</span>
                            <div className="inline-actions">
                              {availability.nearestAvailableSlots.map((slot) => (
                                <button
                                  key={`${slot.localDate}-${slot.localStartTime}`}
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  onClick={() => {
                                    setReservationDate(slot.localDate)
                                    setStartTime(slot.localStartTime)
                                    setTableId(slot.recommendedTableId ?? '')
                                  }}
                                >
                                  {slot.localDate} • {slot.localStartTime}–{slot.localEndTime} ({slot.availableCount} طاولة)
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      <div className="inline-actions" style={{ marginTop: '0.6rem' }}>
                        <AppLink to="/waitlist" className="btn btn-sm btn-gold">
                          الانضمام إلى قائمة الانتظار الذكية
                        </AppLink>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {isStaff && !isEdit && (
              <div className="field-group">
                <label htmlFor="res-init-status">الحالة الأولية للحجز</label>
                <select
                  id="res-init-status"
                  className="field-select"
                  value={initialStatus}
                  onChange={(e) =>
                    setInitialStatus(e.target.value as 'pending' | 'confirmed')
                  }
                >
                  <option value="confirmed">مؤكد مباشرة (Confirmed)</option>
                  <option value="pending">قيد الانتظار للمراجعة (Pending)</option>
                </select>
              </div>
            )}

            <div className="form-grid-2">
              <div className="field-group">
                <label htmlFor="res-special">طلبات خاصة للضيوف</label>
                <textarea
                  id="res-special"
                  rows={2}
                  className="field-textarea"
                  value={specialRequests}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  placeholder="مثل: كرسي أطفال، مناسبة خاصة، بعيد عن المدخل…"
                />
              </div>
              <div className="field-group">
                <label htmlFor="res-notes">ملاحظات الحجز</label>
                <textarea
                  id="res-notes"
                  rows={2}
                  className="field-textarea"
                  value={reservationNotes}
                  onChange={(e) => setReservationNotes(e.target.value)}
                  placeholder="ملاحظات تشغيلية للاستقبال…"
                />
              </div>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? 'جارٍ الحفظ والتحقق الذري…'
                  : isEdit
                    ? 'حفظ تعديلات الحجز'
                    : 'تأكيد وإنشاء الحجز'}
              </button>
              <AppLink to="/reservations" className="btn btn-outline">
                إلغاء
              </AppLink>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
