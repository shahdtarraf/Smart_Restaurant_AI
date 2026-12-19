import { useCallback, useEffect, useState } from 'react'
import ReservationsSubnav from '../../components/ReservationsSubnav'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchReservationsApi,
  fetchReservationSummaryKpisApi,
  fetchTablesApi,
} from '../../services/phase7Service'
import {
  RESERVATION_STATUS_LABELS_AR,
  type ReservationStatus,
  type ReservationSummary,
  type ReservationSummaryKpis,
  type TableSummary,
} from '../../types/phase7'

type ReservationViewTab =
  | 'all'
  | 'daily'
  | 'upcoming'
  | 'cancelled'
  | 'no_show'
  | 'history'

const VIEW_TABS: Array<{ key: ReservationViewTab; label: string }> = [
  { key: 'all', label: 'كل الحجوزات' },
  { key: 'daily', label: 'حجوزات اليوم' },
  { key: 'upcoming', label: 'القادمة' },
  { key: 'cancelled', label: 'الملغاة' },
  { key: 'no_show', label: 'عدم الحضور' },
  { key: 'history', label: 'السجل التاريخي' },
]

const ALL_RES_STATUSES: ReservationStatus[] = [
  'pending',
  'confirmed',
  'reminded',
  'seated',
  'completed',
  'cancelled',
  'no_show',
]

export default function ReservationsDashboardPage() {
  const { user } = useAuth()
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [viewTab, setViewTab] = useState<ReservationViewTab>('upcoming')
  const [dateFilter, setDateFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<ReservationStatus | ''>('')
  const [tableFilter, setTableFilter] = useState('')
  const [partySizeFilter, setPartySizeFilter] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [kpis, setKpis] = useState<ReservationSummaryKpis | null>(null)
  const [tables, setTables] = useState<TableSummary[]>([])
  const [items, setItems] = useState<ReservationSummary[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useDomainRealtime({
    channelName: isStaff
      ? 'frontdesk-reservations-feed'
      : `customer-reservations:${user?.id ?? 'anon'}`,
    enabled: Boolean(user),
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    if (!isStaff) return
    void fetchTablesApi()
      .then((t) => setTables(t))
      .catch(() => undefined)
  }, [isStaff])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setIsLoading(true)
      try {
        const [pageRes, kpiRes] = await Promise.all([
          fetchReservationsApi({
            view: viewTab,
            date: dateFilter || undefined,
            status: statusFilter || undefined,
            tableId: tableFilter || undefined,
            partySize: partySizeFilter ? Number(partySizeFilter) : undefined,
            search: search.trim() || undefined,
            page,
            pageSize: 15,
          }),
          isStaff ? fetchReservationSummaryKpisApi() : Promise.resolve(null),
        ])
        if (!cancelled) {
          setItems(pageRes.items)
          setTotal(pageRes.total)
          setTotalPages(pageRes.totalPages)
          if (kpiRes) setKpis(kpiRes)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل سجل الحجوزات',
          )
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [
    viewTab,
    dateFilter,
    statusFilter,
    tableFilter,
    partySizeFilter,
    search,
    page,
    isStaff,
    refreshTick,
  ])

  return (
    <div className="workspace-container" dir="rtl">
      <ReservationsSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{isStaff ? 'لوحة إدارة الحجوزات' : 'حجوزاتي'}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isStaff
                ? 'متابعة وإدارة حجوزات الزبائن والضيوف ومنع تضارب الطاولات لحظياً.'
                : 'عرض وإدارة حجوزاتك الخاصة مع حماية كاملة للخصوصية.'}
            </p>
          </div>
          <div className="inline-controls">
            <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
              <span className="kds-live-dot" />
              {realtime.connectionState === 'connected' ? 'بث لحظي متصل' : 'مزامنة تلقائية'}
            </span>
            <AppLink to="/reservations/new" className="btn btn-sm btn-primary">
              + حجز طاولة جديد
            </AppLink>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        {isStaff && kpis && (
          <div className="kpi-grid" style={{ marginBottom: '1.1rem' }}>
            <div className="kpi-card">
              <span className="kpi-label">حجوزات اليوم</span>
              <span className="kpi-value">{kpis.todayTotal}</span>
              <span className="kpi-sub">إجمالي الضيوف اليوم: {kpis.totalGuestsToday}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">الحجوزات القادمة</span>
              <span className="kpi-value" style={{ color: '#0f766e' }}>
                {kpis.upcomingCount}
              </span>
              <span className="kpi-sub">قيد الانتظار: {kpis.pendingCount}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">جالسون حالياً</span>
              <span className="kpi-value" style={{ color: '#5b21b6' }}>
                {kpis.seatedCount}
              </span>
              <span className="kpi-sub">مكتملة اليوم: {kpis.completedTodayCount}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">الملغاة / عدم الحضور</span>
              <span className="kpi-value" style={{ color: '#dc2626' }}>
                {kpis.cancelledCount} / {kpis.noShowCount}
              </span>
              <span className="kpi-sub">نسبة عدم الحضور: {kpis.noShowRatePct}%</span>
            </div>
          </div>
        )}

        <div className="op-tabs-bar">
          {VIEW_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`op-tab-btn ${viewTab === t.key ? 'active' : ''}`}
              onClick={() => {
                setViewTab(t.key)
                setPage(1)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="filter-toolbar">
          <input
            type="text"
            className="field-input"
            placeholder="بحث بالاسم أو الهاتف أو رمز الحجز…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <input
            type="date"
            className="field-input ltr-input"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value)
              setPage(1)
            }}
          />
          <select
            className="field-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as ReservationStatus | '')
              setPage(1)
            }}
          >
            <option value="">كل الحالات</option>
            {ALL_RES_STATUSES.map((st) => (
              <option key={st} value={st}>
                {RESERVATION_STATUS_LABELS_AR[st]}
              </option>
            ))}
          </select>
          {isStaff && (
            <select
              className="field-select"
              value={tableFilter}
              onChange={(e) => {
                setTableFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="">كل الطاولات</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.tableNumber} — {t.label}
                </option>
              ))}
            </select>
          )}
          <input
            type="number"
            min={1}
            max={30}
            className="field-input ltr-input"
            placeholder="عدد الضيوف"
            value={partySizeFilter}
            onChange={(e) => {
              setPartySizeFilter(e.target.value)
              setPage(1)
            }}
          />
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل الحجوزات…</p>
        ) : items.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد حجوزات مطابقة</h3>
            <p>يمكنك تغيير معايير التصفية أو إنشاء حجز جديد.</p>
          </div>
        ) : (
          <>
            <div className="data-table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>رمز الحجز</th>
                    <th>الزبون / الضيف</th>
                    <th>التاريخ والوقت</th>
                    <th>الضيوف</th>
                    <th>الطاولة / المنطقة</th>
                    <th>الحالة</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong className="ltr-input">{r.confirmationCode}</strong>
                      </td>
                      <td>
                        <strong>{r.customerName}</strong>
                        {r.isGuestReservation && (
                          <span className="tag-chip" style={{ marginRight: '0.35rem' }}>
                            ضيف مباشر
                          </span>
                        )}
                        {r.customerPhone && (
                          <div className="field-hint ltr-input">{r.customerPhone}</div>
                        )}
                      </td>
                      <td>
                        <strong className="ltr-input">{r.localDate}</strong>
                        <div className="field-hint ltr-input">
                          {r.localStartTime} – {r.localEndTime} ({r.durationMinutes} د)
                          {r.crossesMidnight ? ' • بعد منتصف الليل' : ''}
                        </div>
                      </td>
                      <td>
                        <strong>{r.partySize}</strong>
                      </td>
                      <td>
                        {r.tableLabel ? (
                          <>
                            <strong>
                              #{r.tableNumber} {r.tableLabel}
                            </strong>
                            <div className="field-hint">{r.preferredZoneLabelAr}</div>
                          </>
                        ) : (
                          <span className="muted-text">
                            غير مخصصة ({r.preferredZoneLabelAr})
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`p7-pill p7-status-${r.status}`}>
                          {r.statusLabelAr}
                        </span>
                      </td>
                      <td>
                        <div className="inline-controls">
                          <AppLink
                            to={`/reservations/${r.id}`}
                            className="btn btn-sm btn-primary"
                          >
                            التفاصيل
                          </AppLink>
                          {r.status !== 'completed' &&
                            r.status !== 'cancelled' &&
                            r.status !== 'no_show' && (
                              <AppLink
                                to={`/reservations/${r.id}/edit`}
                                className="btn btn-sm btn-outline"
                              >
                                تعديل
                              </AppLink>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span>
                إجمالي النتائج: <strong>{total}</strong> — صفحة {page} من {totalPages}
              </span>
              <div className="inline-controls">
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  السابق
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  التالي
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
