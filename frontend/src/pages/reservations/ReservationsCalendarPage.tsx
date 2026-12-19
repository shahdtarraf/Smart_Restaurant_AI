import { useEffect, useMemo, useState } from 'react'
import ReservationsSubnav from '../../components/ReservationsSubnav'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { fetchReservationCalendarApi } from '../../services/phase7Service'
import {
  RESERVATION_STATUS_LABELS_AR,
  type ReservationStatus,
  type ReservationSummary,
  type TableZone,
} from '../../types/phase7'

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function getTodayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export default function ReservationsCalendarPage() {
  const [fromDate, setFromDate] = useState(getTodayIso)
  const [toDate, setToDate] = useState(() => addDays(getTodayIso(), 6))
  const [zone, setZone] = useState<TableZone | ''>('')
  const [status, setStatus] = useState<ReservationStatus | ''>('')
  const [items, setItems] = useState<ReservationSummary[]>([])
  const [timeZone, setTimeZone] = useState('Asia/Damascus')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchReservationCalendarApi({
      fromDate,
      toDate,
      zone: zone || undefined,
      status: status || undefined,
    })
      .then((res) => {
        if (!cancelled) {
          setItems(res.items)
          setTimeZone(res.restaurantTimezone)
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل تقويم الحجوزات',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [fromDate, toDate, zone, status])

  const groupedByDay = useMemo(() => {
    const map = new Map<string, ReservationSummary[]>()
    for (const r of items) {
      const arr = map.get(r.localDate) ?? []
      arr.push(r)
      map.set(r.localDate, arr)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [items])

  const shiftRange = (days: number) => {
    setFromDate((d) => addDays(d, days))
    setToDate((d) => addDays(d, days))
  }

  return (
    <div className="workspace-container" dir="rtl">
      <ReservationsSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>تقويم الحجوزات (نطاق زمني محدد)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              عرض جدول الحجوزات وفق المنطقة الزمنية للمطعم ({timeZone}) دون تحميل السجلات التاريخية غير المحدودة.
            </p>
          </div>
          <div className="inline-controls">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => shiftRange(-7)}
            >
              الأسبوع السابق
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => {
                const t = getTodayIso()
                setFromDate(t)
                setToDate(addDays(t, 6))
              }}
            >
              هذا الأسبوع
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => shiftRange(7)}
            >
              الأسبوع القادم
            </button>
            <AppLink to="/reservations/new" className="btn btn-sm btn-primary">
              + حجز جديد
            </AppLink>
          </div>
        </div>

        <div className="filter-toolbar">
          <div className="field-group">
            <label htmlFor="cal-from">من تاريخ</label>
            <input
              id="cal-from"
              type="date"
              className="field-input ltr-input"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label htmlFor="cal-to">إلى تاريخ (حد أقصى 62 يوماً)</label>
            <input
              id="cal-to"
              type="date"
              className="field-input ltr-input"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label htmlFor="cal-zone">المنطقة</label>
            <select
              id="cal-zone"
              className="field-select"
              value={zone}
              onChange={(e) => setZone(e.target.value as TableZone | '')}
            >
              <option value="">كل المناطق</option>
              <option value="indoor">الصالة الداخلية</option>
              <option value="outdoor">الجلسة الخارجية</option>
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="cal-status">الحالة</label>
            <select
              id="cal-status"
              className="field-select"
              value={status}
              onChange={(e) => setStatus(e.target.value as ReservationStatus | '')}
            >
              <option value="">كل الحالات</option>
              {(Object.keys(RESERVATION_STATUS_LABELS_AR) as ReservationStatus[]).map(
                (st) => (
                  <option key={st} value={st}>
                    {RESERVATION_STATUS_LABELS_AR[st]}
                  </option>
                ),
              )}
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل جدول التقويم…</p>
        ) : groupedByDay.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد حجوزات في هذه الفترة</h3>
            <p>
              النطاق المحدد ({fromDate} ← {toDate}) خالٍ من الحجوزات المطابقة للفلاتر.
            </p>
          </div>
        ) : (
          <div className="alert-list-stack">
            {groupedByDay.map(([day, dayItems]) => (
              <div key={day} className="calendar-day-section">
                <div className="calendar-day-header">
                  <strong className="ltr-input" style={{ fontSize: '1.05rem' }}>
                    {day}
                  </strong>
                  <span className="role-pill pill-brand">
                    {dayItems.length} حجز •{' '}
                    {dayItems
                      .filter(
                        (x) => x.status !== 'cancelled' && x.status !== 'no_show',
                      )
                      .reduce((s, x) => s + x.partySize, 0)}{' '}
                    ضيف
                  </span>
                </div>
                <div className="calendar-slot-grid">
                  {dayItems.map((r) => (
                    <AppLink
                      key={r.id}
                      to={`/reservations/${r.id}`}
                      className="calendar-slot-card"
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.4rem' }}>
                        <strong className="ltr-input">
                          {r.localStartTime} – {r.localEndTime}
                        </strong>
                        <span className={`p7-pill p7-status-${r.status}`}>
                          {r.statusLabelAr}
                        </span>
                      </div>
                      <div>
                        <strong>{r.customerName}</strong> ({r.partySize} ضيوف)
                      </div>
                      <div className="field-hint">
                        {r.tableLabel
                          ? `طاولة #${r.tableNumber} (${r.tableLabel})`
                          : `دون طاولة محددة • ${r.preferredZoneLabelAr}`}{' '}
                        • {r.confirmationCode}
                      </div>
                    </AppLink>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
