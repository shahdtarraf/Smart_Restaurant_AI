import { formatDateTime, formatFraction, formatTime } from '../../utils/format'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import ReservationsSubnav from '../../components/ReservationsSubnav'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import { ApiError } from '../../services/api'
import { fetchCustomersApi } from '../../services/authService'
import {
  assignWaitlistTableApi,
  cancelWaitlistEntryApi,
  createWaitlistEntryApi,
  fetchTablesApi,
  fetchWaitlistApi,
  fetchWaitlistCandidatesForTableApi,
  fetchWaitlistDetailApi,
  fetchWaitlistSummaryApi,
  markWaitlistNoShowApi,
  notifyWaitlistEntryApi,
  seatWaitlistEntryApi,
  updateWaitlistEntryApi,
} from '../../services/phase7Service'
import type { UserDetail } from '../../types/auth'
import {
  TABLE_ZONE_LABELS_AR,
  WAITLIST_STATUS_LABELS_AR,
  type TableSummary,
  type TableZone,
  type WaitlistCandidatesForTable,
  type WaitlistDetail,
  type WaitlistEffectiveStatus,
  type WaitlistEntry,
  type WaitlistSummary,
} from '../../types/phase7'

function makeWaitlistKey(): string {
  return `wl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export default function WaitlistDashboardPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [noShowTarget, setNoShowTarget] = useState<WaitlistEntry | null>(null)
  const [cancelTarget, setCancelTarget] = useState<WaitlistEntry | null>(null)
  const [cancelReason, setCancelReason] = useState('غادر الزبون قبل الجلوس')
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'
  const isManager = user?.role === 'manager' || user?.role === 'owner'

  const [summary, setSummary] = useState<WaitlistSummary | null>(null)
  const [entries, setEntries] = useState<WaitlistEntry[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [activeOnly, setActiveOnly] = useState(true)
  const [statusFilter, setStatusFilter] = useState<WaitlistEffectiveStatus | ''>('')
  const [search, setSearch] = useState('')
  const [tables, setTables] = useState<TableSummary[]>([])
  const [customers, setCustomers] = useState<UserDetail[]>([])

  // نموذج إضافة إلى قائمة الانتظار
  const [guestMode, setGuestMode] = useState<'guest' | 'registered'>(
    isStaff ? 'guest' : 'registered',
  )
  const [customerId, setCustomerId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [partySize, setPartySize] = useState('4')
  const [preferredZone, setPreferredZone] = useState<TableZone>('indoor')
  const [preferredArea, setPreferredArea] = useState('')
  const [notes, setNotes] = useState('')
  const idempotencyKeyRef = useRef(makeWaitlistKey())

  // اختيار طاولة لكل سجل في الواجهة
  const [selectedTableByEntry, setSelectedTableByEntry] = useState<
    Record<string, string>
  >({})

  // مطابقة طاولة متاحة مع المرشحين
  const [matchTableId, setMatchTableId] = useState('')
  const [candidatesResult, setCandidatesResult] =
    useState<WaitlistCandidatesForTable | null>(null)

  // تفاصيل سجل انتظار
  const [selectedDetail, setSelectedDetail] = useState<WaitlistDetail | null>(null)

  // تعديل الأولوية (للمدير / المالك فقط مع سبب إلزامي)
  const [priorityTarget, setPriorityTarget] = useState<WaitlistEntry | null>(null)
  const [priorityReason, setPriorityReason] = useState('')

  const [isLoading, setIsLoading] = useState(true)
  const [isActing, setIsActing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useDomainRealtime({
    channelName: isStaff
      ? 'frontdesk-waitlist-feed'
      : `customer-waitlist:${user?.id ?? 'anon'}`,
    enabled: Boolean(user),
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    if (!isStaff) return
    void Promise.all([fetchTablesApi({ isActive: true }), fetchCustomersApi()])
      .then(([tbls, custs]) => {
        setTables(tbls)
        setCustomers(custs)
      })
      .catch(() => undefined)
  }, [isStaff, refreshTick])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetchWaitlistApi({
        activeOnly: statusFilter ? undefined : activeOnly,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        page,
        pageSize: 15,
      }),
      isStaff ? fetchWaitlistSummaryApi() : Promise.resolve(null),
    ])
      .then(([listRes, sumRes]) => {
        if (!cancelled) {
          setEntries(listRes.items)
          setTotal(listRes.total)
          setTotalPages(listRes.totalPages)
          if (sumRes) setSummary(sumRes)
          setErrorMsg(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل قائمة الانتظار',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeOnly, statusFilter, search, page, isStaff, refreshTick])

  const handleAddEntry = async (e: FormEvent) => {
    e.preventDefault()
    if (isActing) return
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const created = await createWaitlistEntryApi({
        ...(isStaff && guestMode === 'registered' && customerId
          ? { customerId }
          : {}),
        ...(isStaff && guestMode === 'guest'
          ? {
              customerName: customerName.trim(),
              customerPhone: customerPhone.trim(),
            }
          : {}),
        partySize: Number(partySize),
        preferredZone,
        preferredArea: preferredArea.trim() || null,
        notes: notes.trim() || null,
        idempotencyKey: idempotencyKeyRef.current,
      })
      setSuccessMsg(
        `أُضيف "${created.customerName}" إلى قائمة الانتظار في المركز #${created.queuePosition ?? 1} (وقت تقديري: ${created.estimatedWaitMinutes ?? 15} دقيقة).`,
      )
      setCustomerName('')
      setCustomerPhone('')
      setPreferredArea('')
      setNotes('')
      idempotencyKeyRef.current = makeWaitlistKey()
      triggerRefresh()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر التسجيل في قائمة الانتظار',
      )
      idempotencyKeyRef.current = makeWaitlistKey()
    } finally {
      setIsActing(false)
    }
  }

  const runEntryAction = async (
    work: () => Promise<WaitlistDetail>,
    msg: string,
  ) => {
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await work()
      setSuccessMsg(msg)
      triggerRefresh()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تنفيذ الإجراء',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleFindCandidates = async (tid: string) => {
    setMatchTableId(tid)
    if (!tid) {
      setCandidatesResult(null)
      return
    }
    try {
      const res = await fetchWaitlistCandidatesForTableApi(tid)
      setCandidatesResult(res)
    } catch {
      setCandidatesResult(null)
    }
  }

  const handlePrioritySubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!priorityTarget) return
    const nextLevel: 0 | 1 = priorityTarget.priorityLevel === 1 ? 0 : 1
    await runEntryAction(
      () =>
        updateWaitlistEntryApi(priorityTarget.id, {
          priorityLevel: nextLevel,
          priorityReason: nextLevel === 1 ? priorityReason.trim() : null,
        }),
      nextLevel === 1
        ? 'تم منح أولوية استثنائية موثقة وإعادة حساب ترتيب الطابور.'
        : 'تمت إعادة الدور إلى الأولوية العادية.',
    )
    setPriorityTarget(null)
    setPriorityReason('')
  }

  const availableTables = tables.filter((t) => t.status === 'available')

  return (
    <div className="workspace-container" dir="rtl">
      <ReservationsSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>إدارة قائمة الانتظار (Waitlist Queue)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              تنظيم عادل لدور الزبائن مع حساب وقت انتظار تقديري وتخصيص ذري للطاولات يمنع منح الطاولة لمجموعتين.
            </p>
          </div>
          <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
            <span className="kds-live-dot" />
            {realtime.connectionState === 'connected' ? 'بث لحظي متصل' : 'مزامنة تلقائية'}
          </span>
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

        {isStaff && summary && (
          <div className="kpi-grid" style={{ marginBottom: '1.1rem' }}>
            <div className="kpi-card">
              <span className="kpi-label">في الانتظار الآن</span>
              <span className="kpi-value" style={{ color: '#b45309' }}>
                {summary.waitingCount}
              </span>
              <span className="kpi-sub">تم استدعاؤهم: {summary.notifiedCount}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">متوسط الانتظار التقديري</span>
              <span className="kpi-value" style={{ color: '#0f766e' }}>
                ~{summary.averageEstimatedWaitMinutes} د
              </span>
              <span className="kpi-sub">تقديري (غير مضمون)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">تم إجلاسهم اليوم</span>
              <span className="kpi-value" style={{ color: '#166534' }}>
                {summary.seatedTodayCount}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">ملغي / عدم حضور اليوم</span>
              <span className="kpi-value num" style={{ color: '#dc2626' }}>
                {formatFraction(summary.cancelledTodayCount, summary.noShowTodayCount)}
              </span>
            </div>
          </div>
        )}

        {/* نموذج الإضافة إلى قائمة الانتظار */}
        <form
          onSubmit={(e) => void handleAddEntry(e)}
          className="detail-drawer-panel"
          style={{ marginTop: 0, marginBottom: '1.2rem' }}
        >
          <h3 style={{ marginTop: 0 }}>إضافة زبون إلى قائمة الانتظار</h3>
          {isStaff && (
            <div className="inline-controls" style={{ marginBottom: '0.75rem' }}>
              <button
                type="button"
                className={`op-tab-btn ${guestMode === 'guest' ? 'active' : ''}`}
                onClick={() => setGuestMode('guest')}
              >
                ضيف حضوري (بدون حساب)
              </button>
              <button
                type="button"
                className={`op-tab-btn ${guestMode === 'registered' ? 'active' : ''}`}
                onClick={() => setGuestMode('registered')}
              >
                زبون مسجل
              </button>
            </div>
          )}

          <div className="form-grid-3">
            {isStaff && guestMode === 'registered' && (
              <div className="field-group">
                <label htmlFor="wl-cust">الزبون المسجل *</label>
                <select
                  id="wl-cust"
                  className="field-select"
                  required
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                >
                  <option value="">— اختر الزبون —</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isStaff && guestMode === 'guest' && (
              <>
                <div className="field-group">
                  <label htmlFor="wl-name">اسم الضيف *</label>
                  <input
                    id="wl-name"
                    type="text"
                    required
                    minLength={2}
                    className="field-input"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="wl-phone">رقم الهاتف *</label>
                  <input
                    id="wl-phone"
                    type="tel"
                    required
                    className="field-input ltr-input"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+9639XXXXXXXX"
                  />
                </div>
              </>
            )}

            <div className="field-group">
              <label htmlFor="wl-guests">عدد الضيوف *</label>
              <input
                id="wl-guests"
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
              <label htmlFor="wl-zone">المنطقة المفضلة</label>
              <select
                id="wl-zone"
                className="field-select"
                value={preferredZone}
                onChange={(e) => setPreferredZone(e.target.value as TableZone)}
              >
                <option value="indoor">{TABLE_ZONE_LABELS_AR.indoor}</option>
                <option value="outdoor">{TABLE_ZONE_LABELS_AR.outdoor}</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="wl-area">القسم المفضل (اختياري)</label>
              <input
                id="wl-area"
                type="text"
                className="field-input"
                value={preferredArea}
                onChange={(e) => setPreferredArea(e.target.value)}
                placeholder="مثل: قرب النافذة / قسم العائلات"
              />
            </div>
            <div className="field-group">
              <label htmlFor="wl-notes">ملاحظات</label>
              <input
                id="wl-notes"
                type="text"
                className="field-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="form-actions" style={{ marginTop: '0.8rem' }}>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={isActing}
            >
              {isActing ? 'جارٍ الإضافة…' : '+ تسجيل في قائمة الانتظار'}
            </button>
          </div>
        </form>

        {/* مطابقة طاولة متاحة مع المرشحين المناسبين */}
        {isStaff && (
          <div className="wait-estimate-box" style={{ marginBottom: '1rem' }}>
            <div className="inline-controls" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>اقتراح الزبون الأنسب عند توفر طاولة:</strong> اختر طاولة متاحة لعرض المرشحين المناسبين حسب السعة والترتيب العادل.
              </div>
              <select
                className="field-select"
                style={{ maxWidth: '280px' }}
                value={matchTableId}
                onChange={(e) => void handleFindCandidates(e.target.value)}
              >
                <option value="">— اختر طاولة متاحة ({availableTables.length}) —</option>
                {availableTables.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.tableNumber} {t.label} (سعة {t.capacity} • {t.zoneLabelAr})
                  </option>
                ))}
              </select>
            </div>
            {candidatesResult && (
              <div style={{ marginTop: '0.65rem' }}>
                {candidatesResult.candidates.length === 0 ? (
                  <span>لا توجد مجموعات منتظرة تتناسب مع سعة هذه الطاولة حالياً.</span>
                ) : (
                  <div className="inline-controls">
                    {candidatesResult.candidates.slice(0, 4).map((c) => (
                      <button
                        key={c.entry.id}
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={isActing}
                        onClick={() =>
                          void runEntryAction(
                            () =>
                              assignWaitlistTableApi(
                                c.entry.id,
                                candidatesResult.table.id,
                              ),
                            `تم استدعاء "${c.entry.customerName}" وتخصيص "${candidatesResult.table.label}" ذرياً.`,
                          )
                        }
                      >
                        تخصيص لـ #{c.entry.queuePosition} {c.entry.customerName} (
                        {c.entry.partySize} ضيوف)
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* الفلاتر */}
        <div className="filter-toolbar">
          <div className="inline-controls">
            <button
              type="button"
              className={`op-tab-btn ${activeOnly && !statusFilter ? 'active' : ''}`}
              onClick={() => {
                setActiveOnly(true)
                setStatusFilter('')
                setPage(1)
              }}
            >
              الطابور النشط
            </button>
            <button
              type="button"
              className={`op-tab-btn ${!activeOnly && !statusFilter ? 'active' : ''}`}
              onClick={() => {
                setActiveOnly(false)
                setStatusFilter('')
                setPage(1)
              }}
            >
              السجل الكامل
            </button>
          </div>
          <select
            className="field-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as WaitlistEffectiveStatus | '')
              setPage(1)
            }}
          >
            <option value="">كل الحالات</option>
            {(
              Object.keys(WAITLIST_STATUS_LABELS_AR) as WaitlistEffectiveStatus[]
            ).map((st) => (
              <option key={st} value={st}>
                {WAITLIST_STATUS_LABELS_AR[st]}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="field-input"
            placeholder="بحث بالاسم أو الهاتف…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل طابور الانتظار…</p>
        ) : entries.length === 0 ? (
          <div className="empty-state-box">
            <h3>قائمة الانتظار فارغة</h3>
            <p>لا توجد طلبات انتظار مطابقة للعرض الحالي.</p>
          </div>
        ) : (
          <>
            <div className="alert-list-stack">
              {entries.map((entry) => {
                const chosenTable =
                  selectedTableByEntry[entry.id] ??
                  entry.assignedTableId ??
                  ''
                const compatibleTables = tables.filter(
                  (t) =>
                    t.capacity >= entry.partySize &&
                    (t.status === 'available' ||
                      t.id === entry.assignedTableId),
                )

                return (
                  <div key={entry.id} className="inventory-alert-card">
                    <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start' }}>
                      {entry.queuePosition !== null && (
                        <span
                          className={`queue-position-badge ${
                            entry.priorityLevel === 1 ? 'priority' : ''
                          }`}
                        >
                          #{entry.queuePosition}
                        </span>
                      )}
                      <div>
                        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <strong>{entry.customerName}</strong>
                          <span className={`p7-pill p7-status-${entry.effectiveStatus}`}>
                            {entry.statusLabelAr}
                          </span>
                          {entry.priorityLevel === 1 && (
                            <span className="p7-pill p7-status-pending">
                              أولوية معتمدة: {entry.priorityReason}
                            </span>
                          )}
                        </div>
                        <div className="field-hint">
                          {entry.partySize} ضيوف • {entry.preferredZoneLabelAr}
                          {entry.preferredArea ? ` (${entry.preferredArea})` : ''}
                          {entry.customerPhone ? ` • ${entry.customerPhone}` : ''}
                        </div>
                        {entry.estimatedWaitMinutes !== null &&
                          (entry.effectiveStatus === 'waiting' ||
                            entry.effectiveStatus === 'notified') && (
                            <div className="field-hint" style={{ color: '#075985' }}>
                              <strong>
                                وقت انتظار تقديري (Estimated): ~
                                {entry.estimatedWaitMinutes} دقيقة
                              </strong>
                              {entry.estimationBasisAr
                                ? ` — ${entry.estimationBasisAr}`
                                : ''}
                            </div>
                          )}
                        {entry.assignedTableLabel && (
                          <div className="field-hint" style={{ color: '#166534' }}>
                            <strong>
                              الطاولة المخصصة: #{entry.assignedTableNumber}{' '}
                              {entry.assignedTableLabel}
                            </strong>
                            {entry.expiresAt
                              ? ` (تنتهي مهلة الاستدعاء ${formatTime(entry.expiresAt)})`
                              : ''}
                          </div>
                        )}
                        {entry.notes && (
                          <div className="field-hint">ملاحظات: {entry.notes}</div>
                        )}
                      </div>
                    </div>

                    <div className="inline-controls">
                      {isStaff &&
                        (entry.effectiveStatus === 'waiting' ||
                          entry.effectiveStatus === 'notified') && (
                          <>
                            <select
                              className="field-select"
                              style={{ minWidth: '175px', padding: '0.35rem 0.5rem' }}
                              value={chosenTable}
                              onChange={(e) =>
                                setSelectedTableByEntry((prev) => ({
                                  ...prev,
                                  [entry.id]: e.target.value,
                                }))
                              }
                            >
                              <option value="">— اختر طاولة مناسبة —</option>
                              {compatibleTables.map((t) => (
                                <option key={t.id} value={t.id}>
                                  #{t.tableNumber} {t.label} (سعة {t.capacity})
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              disabled={isActing}
                              onClick={() =>
                                void runEntryAction(
                                  () =>
                                    notifyWaitlistEntryApi(entry.id, {
                                      tableId: chosenTable || null,
                                    }),
                                  `تم استدعاء "${entry.customerName}" بنجاح.`,
                                )
                              }
                            >
                              استدعاء
                            </button>

                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={isActing || !chosenTable}
                              onClick={() =>
                                void runEntryAction(
                                  () => seatWaitlistEntryApi(entry.id, chosenTable),
                                  `تم إجلاس "${entry.customerName}" وتحديث حالة الطاولة إلى مشغولة.`,
                                )
                              }
                            >
                              إجلاس (Seat)
                            </button>

                            {isManager && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                disabled={isActing}
                                onClick={() => {
                                  setPriorityTarget(entry)
                                  setPriorityReason(entry.priorityReason ?? '')
                                }}
                              >
                                {entry.priorityLevel === 1
                                  ? 'إلغاء الأولوية'
                                  : 'أولوية موثقة'}
                              </button>
                            )}

                            <button
                              type="button"
                              className="btn btn-sm btn-danger-outline"
                              disabled={isActing}
                              onClick={() => setNoShowTarget(entry)}
                            >
                              عدم حضور
                            </button>
                          </>
                        )}

                      {(entry.effectiveStatus === 'waiting' ||
                        entry.effectiveStatus === 'notified') && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-outline"
                          disabled={isActing}
                          onClick={() => {
                            setCancelTarget(entry)
                            setCancelReason('غادر الزبون قبل الجلوس')
                          }}
                        >
                          إلغاء
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() =>
                          void fetchWaitlistDetailApi(entry.id)
                            .then((d) => setSelectedDetail(d))
                            .catch(() => undefined)
                        }
                      >
                        السجل
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="pagination-bar">
              <span>
                إجمالي السجلات: <strong>{total}</strong> — صفحة {page} من {totalPages}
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

      {/* نافذة تفاصيل وتدقيق سجل الانتظار */}
      {selectedDetail && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <div className="surface-header">
              <h2 style={{ margin: 0 }}>سجل وتفاصيل: {selectedDetail.customerName}</h2>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setSelectedDetail(null)}
              >
                إغلاق
              </button>
            </div>
            <p className="muted-text">{selectedDetail.estimationDisclaimerAr}</p>
            <div className="alert-list-stack">
              {selectedDetail.auditEvents.map((ev) => (
                <div key={ev.id} className="inventory-alert-card">
                  <div>
                    <strong>{ev.titleAr}</strong>
                    <div className="field-hint">{ev.messageAr}</div>
                    <div className="field-hint">
                      {formatDateTime(ev.createdAt)}
                      {ev.actorName ? ` • ${ev.actorName}` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* نافذة تعديل الأولوية الموثقة (المدير والمالك فقط) */}
      {priorityTarget && isManager && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <h2 style={{ marginTop: 0 }}>
              {priorityTarget.priorityLevel === 1
                ? 'إلغاء الأولوية الاستثنائية'
                : 'منح أولوية استثنائية موثّقة'}
            </h2>
            <p className="muted-text">
              سيُوثَّق هذا الإجراء في سجل التدقيق باسم المدير/المالك لضمان عدالة الطابور.
            </p>
            <form onSubmit={(e) => void handlePrioritySubmit(e)} className="form-stack">
              {priorityTarget.priorityLevel === 0 && (
                <div className="field-group">
                  <label htmlFor="prio-reason">سبب منح الأولوية *</label>
                  <input
                    id="prio-reason"
                    type="text"
                    required
                    minLength={3}
                    className="field-input"
                    value={priorityReason}
                    onChange={(e) => setPriorityReason(e.target.value)}
                    placeholder="مثل: ذوي احتياجات خاصة / تأخر حجز مسبق"
                  />
                </div>
              )}
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={isActing}
                >
                  تأكيد التحديث
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setPriorityTarget(null)}
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(noShowTarget)}
        title="تأكيد تسجيل عدم الحضور"
        message={
          noShowTarget
            ? `هل تريد تسجيل عدم حضور "${noShowTarget.customerName}" وتحرير أي طاولة محجوزة له؟`
            : ''
        }
        confirmLabel="تسجيل عدم حضور"
        danger
        isSubmitting={isActing}
        onConfirm={() => {
          if (!noShowTarget) return
          const target = noShowTarget
          setNoShowTarget(null)
          void runEntryAction(
            () => markWaitlistNoShowApi(target.id),
            'تم تسجيل عدم الحضور وإعادة ترتيب القائمة.',
          ).then(() => toast.info('تم تسجيل عدم الحضور وإعادة ترتيب القائمة.'))
        }}
        onCancel={() => setNoShowTarget(null)}
      />

      {cancelTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!isActing) setCancelTarget(null)
          }}
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>إلغاء دور الانتظار</h2>
            <p className="muted-text">
              إلغاء دور <strong>{cancelTarget.customerName}</strong> وتحديث ترتيب القائمة.
            </p>
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault()
                const trimmed = cancelReason.trim()
                if (trimmed.length < 3) {
                  toast.warning('يرجى إدخال سبب لا يقل عن 3 أحرف.')
                  return
                }
                const target = cancelTarget
                setCancelTarget(null)
                void runEntryAction(
                  () => cancelWaitlistEntryApi(target.id, trimmed),
                  'تم إلغاء دور الانتظار وتحديث الترتيب.',
                ).then(() => toast.success('تم إلغاء دور الانتظار وتحديث الترتيب.'))
              }}
            >
              <div className="field-group">
                <label htmlFor="wl-cancel-reason">سبب الإلغاء *</label>
                <input
                  id="wl-cancel-reason"
                  type="text"
                  required
                  minLength={3}
                  className="field-input"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className={`btn btn-danger btn-sm ${isActing ? 'is-loading' : ''}`}
                  disabled={isActing}
                >
                  تأكيد الإلغاء
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={isActing}
                  onClick={() => setCancelTarget(null)}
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
