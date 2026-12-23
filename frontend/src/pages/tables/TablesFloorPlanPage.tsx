import { formatTime } from '../../utils/format'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { Building2, Trees } from 'lucide-react'
import ReservationsSubnav from '../../components/ReservationsSubnav'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../context/useAuth'
import { useDomainRealtime } from '../../hooks/useDomainRealtime'
import { TableLabel } from '../orders/orderDisplay'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  checkTableAvailabilityApi,
  createTableApi,
  deactivateTableApi,
  fetchTableDetailApi,
  fetchTablesApi,
  saveFloorPlanLayoutApi,
  updateTableApi,
  updateTableStatusApi,
} from '../../services/phase7Service'
import {
  TABLE_SHAPE_LABELS_AR,
  TABLE_STATUS_LABELS_AR,
  TABLE_ZONE_LABELS_AR,
  type TableAvailabilityResponse,
  type TableDetail,
  type TableShape,
  type TableStatus,
  type TableSummary,
  type TableZone,
} from '../../types/phase7'

const ALL_STATUSES: TableStatus[] = [
  'available',
  'reserved',
  'occupied',
  'cleaning',
  'out_of_service',
]

function todayDateInput(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export default function TablesFloorPlanPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [deactivateTarget, setDeactivateTarget] = useState<TableSummary | null>(null)
  const isManager = user?.role === 'manager' || user?.role === 'owner'
  const isStaff =
    user?.role === 'receptionist' ||
    user?.role === 'manager' ||
    user?.role === 'owner'

  const [tables, setTables] = useState<TableSummary[]>([])
  const [viewMode, setViewMode] = useState<'floor' | 'list'>('floor')
  const [zoneFilter, setZoneFilter] = useState<TableZone | ''>('')
  const [statusFilter, setStatusFilter] = useState<TableStatus | ''>('')
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isActing, setIsActing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  // تفاصيل الطاولة المحددة
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null)
  const [selectedDetail, setSelectedDetail] = useState<TableDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  // تعديل مخطط الصالة بصرياً دون الحفظ التلقائي حتى الضغط الصريح على "حفظ المخطط"
  const [editLayoutMode, setEditLayoutMode] = useState(false)
  const [draftPositions, setDraftPositions] = useState<
    Record<string, { floorX: number; floorY: number; shape: TableShape; section: string | null }>
  >({})
  const [hasUnsavedLayout, setHasUnsavedLayout] = useState(false)

  // إنشاء / تعديل طاولة
  const [showTableModal, setShowTableModal] = useState(false)
  const [editingTable, setEditingTable] = useState<TableSummary | null>(null)
  const [formNumber, setFormNumber] = useState('')
  const [formLabel, setFormLabel] = useState('')
  const [formCapacity, setFormCapacity] = useState('4')
  const [formZone, setFormZone] = useState<TableZone>('indoor')
  const [formShape, setFormShape] = useState<TableShape>('rectangle')
  const [formSection, setFormSection] = useState('')
  const [formDesc, setFormDesc] = useState('')

  // فحص توفر الطاولات الزمني
  const [availDate, setAvailDate] = useState(todayDateInput)
  const [availTime, setAvailTime] = useState('19:30')
  const [availDuration, setAvailDuration] = useState('90')
  const [availGuests, setAvailGuests] = useState('4')
  const [availZone, setAvailZone] = useState<TableZone | ''>('')
  const [availResult, setAvailResult] =
    useState<TableAvailabilityResponse | null>(null)
  const [checkingAvail, setCheckingAvail] = useState(false)

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const realtime = useDomainRealtime({
    channelName: 'frontdesk-tables-feed',
    enabled: isStaff,
    onAuthoritativeRefresh: triggerRefresh,
  })

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const list = await fetchTablesApi({
          zone: zoneFilter || undefined,
          status: statusFilter || undefined,
          search: search.trim() || undefined,
        })
        if (!cancelled) {
          setTables(list)
          setErrorMsg(null)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بيانات الطاولات',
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
  }, [zoneFilter, statusFilter, search, refreshTick])

  useEffect(() => {
    if (!selectedTableId) {
      return
    }
    let cancelled = false
    void fetchTableDetailApi(selectedTableId)
      .then((detail) => {
        if (!cancelled) setSelectedDetail(detail)
      })
      .catch(() => {
        if (!cancelled) setSelectedDetail(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedTableId, refreshTick])

  const enterLayoutEditMode = () => {
    const initial: typeof draftPositions = {}
    for (const t of tables) {
      initial[t.id] = {
        floorX: t.floorX,
        floorY: t.floorY,
        shape: t.shape,
        section: t.section,
      }
    }
    setDraftPositions(initial)
    setHasUnsavedLayout(false)
    setEditLayoutMode(true)
  }

  const nudgeSelectedTable = (dx: number, dy: number) => {
    if (!selectedTableId || !editLayoutMode) return
    setDraftPositions((prev) => {
      const curr = prev[selectedTableId]
      if (!curr) return prev
      return {
        ...prev,
        [selectedTableId]: {
          ...curr,
          floorX: Math.max(0, Math.min(1000, curr.floorX + dx)),
          floorY: Math.max(0, Math.min(640, curr.floorY + dy)),
        },
      }
    })
    setHasUnsavedLayout(true)
  }

  const handleSaveFloorPlan = async () => {
    const items = Object.entries(draftPositions).map(([tableId, pos]) => ({
      tableId,
      floorX: pos.floorX,
      floorY: pos.floorY,
      shape: pos.shape,
      section: pos.section,
    }))
    if (items.length === 0) return

    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await saveFloorPlanLayoutApi(items)
      setTables(updated)
      setHasUnsavedLayout(false)
      setEditLayoutMode(false)
      setSuccessMsg('تم حفظ تخطيط ومواقع الطاولات في قاعدة البيانات بنجاح.')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ مخطط الصالة',
      )
    } finally {
      setIsActing(false)
    }
  }

  const openCreateModal = () => {
    setEditingTable(null)
    const maxNum = tables.reduce((m, t) => Math.max(m, t.tableNumber), 0)
    setFormNumber(String(maxNum + 1))
    setFormLabel(`طاولة ${maxNum + 1}`)
    setFormCapacity('4')
    setFormZone('indoor')
    setFormShape('rectangle')
    setFormSection('')
    setFormDesc('')
    setShowTableModal(true)
  }

  const openEditModal = (t: TableSummary) => {
    setEditingTable(t)
    setFormNumber(String(t.tableNumber))
    setFormLabel(t.label)
    setFormCapacity(String(t.capacity))
    setFormZone(t.zone)
    setFormShape(t.shape)
    setFormSection(t.section ?? '')
    setFormDesc(t.description ?? '')
    setShowTableModal(true)
  }

  const handleSubmitTable = async (e: FormEvent) => {
    e.preventDefault()
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const payload = {
        tableNumber: Number(formNumber),
        label: formLabel.trim(),
        capacity: Number(formCapacity),
        zone: formZone,
        shape: formShape,
        section: formSection.trim() || null,
        description: formDesc.trim() || null,
      }
      if (editingTable) {
        await updateTableApi(editingTable.id, payload)
        setSuccessMsg(`تم تحديث بيانات الطاولة "${payload.label}" بنجاح.`)
      } else {
        await createTableApi(payload)
        setSuccessMsg(`تمت إضافة الطاولة "${payload.label}" بنجاح.`)
      }
      setShowTableModal(false)
      triggerRefresh()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر حفظ بيانات الطاولة',
      )
    } finally {
      setIsActing(false)
    }
  }

  const handleStatusChange = async (tableId: string, nextStatus: TableStatus) => {
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await updateTableStatusApi(tableId, nextStatus)
      const msg = `تم تحديث حالة "${updated.label}" إلى (${updated.statusLabelAr}).`
      setSuccessMsg(msg)
      toast.success(msg)
      triggerRefresh()
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'تعذّر تغيير حالة الطاولة'
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setIsActing(false)
    }
  }

  const handleDeactivate = (table: TableSummary) => {
    setDeactivateTarget(table)
  }

  const confirmDeactivate = async () => {
    if (!deactivateTarget) return
    const table = deactivateTarget
    setIsActing(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await deactivateTableApi(table.id)
      const msg = `تم تعطيل الطاولة "${table.label}" بنجاح.`
      setSuccessMsg(msg)
      toast.success(msg)
      setDeactivateTarget(null)
      triggerRefresh()
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'تعذّر تعطيل الطاولة'
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setIsActing(false)
    }
  }

  const handleCheckAvailability = async (e: FormEvent) => {
    e.preventDefault()
    setCheckingAvail(true)
    setErrorMsg(null)
    try {
      const res = await checkTableAvailabilityApi({
        date: availDate,
        startTime: availTime,
        durationMinutes: Number(availDuration),
        partySize: Number(availGuests),
        zone: availZone || undefined,
      })
      setAvailResult(res)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر فحص توفر الطاولات',
      )
    } finally {
      setCheckingAvail(false)
    }
  }

  const counts = ALL_STATUSES.reduce(
    (acc, st) => {
      acc[st] = tables.filter((t) => t.status === st).length
      return acc
    },
    {} as Record<TableStatus, number>,
  )

  return (
    <div className="workspace-container" dir="rtl">
      <ReservationsSubnav />

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>الطاولات وخريطة الصالة (Floor Plan)</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              متابعة حية لحالات الطاولات في الصالة الداخلية والتراس مع فحص التوفر الزمني.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {isStaff && (
              <span className={`kds-live-badge kds-live-${realtime.connectionState}`}>
                <span className="kds-live-dot" />
                {realtime.connectionState === 'connected'
                  ? 'مزامنة لحظية نشطة'
                  : 'تحديث دوري'}
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={triggerRefresh}
            >
              تحديث الآن
            </button>
            {isManager && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={openCreateModal}
              >
                + إضافة طاولة جديدة
              </button>
            )}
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

        <div className="kpi-grid" style={{ marginBottom: '1rem' }}>
          <div className="kpi-card">
            <span className="kpi-label">متاحة الآن</span>
            <span className="kpi-value" style={{ color: '#166534' }}>
              {counts.available ?? 0}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">محجوزة</span>
            <span className="kpi-value" style={{ color: '#b45309' }}>
              {counts.reserved ?? 0}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">مشغولة</span>
            <span className="kpi-value" style={{ color: '#dc2626' }}>
              {counts.occupied ?? 0}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">قيد التنظيف</span>
            <span className="kpi-value" style={{ color: '#0284c7' }}>
              {counts.cleaning ?? 0}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">غير متاحة / موقوفة</span>
            <span className="kpi-value" style={{ color: '#475569' }}>
              {counts.out_of_service ?? 0}
            </span>
          </div>
        </div>

        <div className="filter-toolbar">
          <div className="inline-controls">
            <button
              type="button"
              className={`op-tab-btn ${viewMode === 'floor' ? 'active' : ''}`}
              onClick={() => setViewMode('floor')}
            >
              خريطة الصالة المرئية
            </button>
            <button
              type="button"
              className={`op-tab-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              جدول الطاولات ({tables.length})
            </button>
          </div>

          <select
            className="field-select"
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value as TableZone | '')}
          >
            <option value="">كل المناطق</option>
            <option value="indoor">الصالة الداخلية</option>
            <option value="outdoor">التراس / الخارجية</option>
          </select>

          <select
            className="field-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TableStatus | '')}
          >
            <option value="">كل الحالات</option>
            {ALL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {TABLE_STATUS_LABELS_AR[st]}
              </option>
            ))}
          </select>

          <input
            type="text"
            className="field-input"
            placeholder="بحث برقم أو اسم الطاولة…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {isManager && viewMode === 'floor' && !editLayoutMode && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={enterLayoutEditMode}
            >
              تعديل ترتيب المخطط
            </button>
          )}
          {isManager && editLayoutMode && (
            <div className="inline-controls">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={isActing || !hasUnsavedLayout}
                onClick={() => void handleSaveFloorPlan()}
              >
                حفظ مخطط الصالة
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                disabled={isActing}
                onClick={() => {
                  setEditLayoutMode(false)
                  setHasUnsavedLayout(false)
                }}
              >
                إلغاء التعديل
              </button>
            </div>
          )}
        </div>

        <div className="floor-plan-legend">
          {ALL_STATUSES.map((st) => (
            <span key={st} className="floor-legend-item">
              <span className={`floor-dot floor-dot-${st}`} />
              {TABLE_STATUS_LABELS_AR[st]}
            </span>
          ))}
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل خريطة الطاولات…</p>
        ) : tables.length === 0 ? (
          <div className="empty-state-box">
            <h3>لا توجد طاولات مطابقة</h3>
            <p>عدّل فلاتر البحث أو أضف طاولة جديدة من زر الإدارة.</p>
          </div>
        ) : viewMode === 'floor' ? (
          <>
            {editLayoutMode && (
              <div className="alert-banner alert-warning">
                <strong>وضع تعديل المخطط مفعل:</strong> انقر على أي طاولة ثم حرّك موقعها عبر أزرار التحريك أدناه. لن يُعدَّل أي موقع في قاعدة البيانات إلا بعد الضغط على <strong>«حفظ مخطط الصالة»</strong>.
                {selectedTableId && (
                  <div className="inline-controls" style={{ marginTop: '0.5rem' }}>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => nudgeSelectedTable(25, 0)}>
                      يمين +25
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => nudgeSelectedTable(-25, 0)}>
                      يسار -25
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => nudgeSelectedTable(0, -25)}>
                      أعلى -25
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => nudgeSelectedTable(0, 25)}>
                      أسفل +25
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="floor-canvas-shell">
              <div className="floor-canvas-stage">
                <div className="floor-zone-divider">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Building2 size={14} strokeWidth={2} aria-hidden="true" />
                    الصالة الداخلية (Indoor)
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Trees size={14} strokeWidth={2} aria-hidden="true" />
                    الجلسة الخارجية / التراس (Outdoor)
                  </span>
                </div>
                {tables.map((t) => {
                  const pos =
                    editLayoutMode && draftPositions[t.id]
                      ? draftPositions[t.id]
                      : { floorX: t.floorX, floorY: t.floorY, shape: t.shape }
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`floor-table-node status-${t.status} shape-${pos.shape} ${
                        selectedTableId === t.id ? 'selected' : ''
                      }`}
                      style={{ left: `${pos.floorX}px`, top: `${pos.floorY}px` }}
                      onClick={() => setSelectedTableId(t.id)}
                    >
                      <div>
                        <div className="floor-node-num">
                          <span className="num">#{t.tableNumber}</span> •{' '}
                          <TableLabel label={t.label} />
                        </div>
                        <div className="floor-node-meta">
                          سعة {t.capacity} • {t.section || t.zoneLabelAr}
                        </div>
                      </div>
                      <div>
                        <span className={`p7-pill p7-status-${t.status}`}>
                          {t.statusLabelAr}
                        </span>
                        {t.activeOrderNumber && (
                          <div className="floor-node-meta">
                            طلب نشط: {t.activeOrderNumber}
                          </div>
                        )}
                        {!t.activeOrderNumber && t.nextReservationCode && (
                          <div className="floor-node-meta">
                            حجز قادم: {t.nextReservationCode}
                          </div>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الرقم</th>
                  <th>الاسم والقسم</th>
                  <th>المنطقة</th>
                  <th>السعة</th>
                  <th>الحالة</th>
                  <th>النشاط الحالي</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {tables.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>#{t.tableNumber}</strong>
                    </td>
                    <td>
                      <strong>{t.label}</strong>
                      {t.section && <div className="field-hint">{t.section}</div>}
                      {t.description && (
                        <div className="field-hint">{t.description}</div>
                      )}
                    </td>
                    <td>{t.zoneLabelAr}</td>
                    <td>{t.capacity} مقاعد</td>
                    <td>
                      <span className={`p7-pill p7-status-${t.status}`}>
                        {t.statusLabelAr}
                      </span>
                      {!t.isActive && (
                        <div className="field-hint">معطلة إدارياً</div>
                      )}
                    </td>
                    <td>
                      {t.activeOrderNumber
                        ? `طلب ${t.activeOrderNumber}`
                        : t.nextReservationCode
                          ? `حجز ${t.nextReservationCode}`
                          : 'لا يوجد'}
                    </td>
                    <td>
                      <div className="inline-controls">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => setSelectedTableId(t.id)}
                        >
                          التفاصيل
                        </button>
                        {isManager && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => openEditModal(t)}
                          >
                            تعديل
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* لوحة تفاصيل الطاولة المختارة */}
        {selectedTableId && (
          <div className="detail-drawer-panel">
            <div className="surface-header" style={{ marginBottom: '0.5rem' }}>
              <h2 style={{ margin: 0 }}>
                {selectedDetail
                  ? `تفاصيل الطاولة #${selectedDetail.tableNumber} — ${selectedDetail.label}`
                  : 'تفاصيل الطاولة'}
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setSelectedTableId(null)}
              >
                إغلاق
              </button>
            </div>

            {loadingDetail && selectedDetail?.id !== selectedTableId ? (
              <p className="muted-text">جارٍ تحميل التفاصيل…</p>
            ) : (
              selectedDetail &&
              selectedDetail.id === selectedTableId && (
                <>
                  <p className="muted-text" style={{ marginBottom: '0.75rem' }}>
                    المنطقة: <strong>{selectedDetail.zoneLabelAr}</strong> • السعة القصوى:{' '}
                    <strong>{selectedDetail.capacity} مقاعد</strong> • الشكل:{' '}
                    {selectedDetail.shapeLabelAr}
                    {selectedDetail.section ? ` • القسم: ${selectedDetail.section}` : ''}
                    {selectedDetail.description ? ` • ${selectedDetail.description}` : ''}
                  </p>

                  {isStaff && (
                    <div className="inline-controls" style={{ marginBottom: '0.9rem' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        تغيير حالة الطاولة:
                      </span>
                      {ALL_STATUSES.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`btn btn-sm ${
                            selectedDetail.status === st
                              ? 'btn-primary'
                              : 'btn-outline'
                          }`}
                          disabled={isActing || selectedDetail.status === st}
                          onClick={() => void handleStatusChange(selectedDetail.id, st)}
                        >
                          {TABLE_STATUS_LABELS_AR[st]}
                        </button>
                      ))}
                      {isManager && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => openEditModal(selectedDetail)}
                          >
                            تعديل البيانات
                          </button>
                          {selectedDetail.isActive && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger-outline"
                              disabled={isActing}
                              onClick={() => void handleDeactivate(selectedDetail)}
                            >
                              تعطيل الطاولة
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {isStaff && (
                    <div className="inventory-split-grid">
                      <div>
                        <h3 style={{ marginTop: 0 }}>
                          حجوزات اليوم على هذه الطاولة ({selectedDetail.todayReservations.length})
                        </h3>
                        {selectedDetail.todayReservations.length === 0 ? (
                          <p className="muted-text">لا توجد حجوزات اليوم على هذه الطاولة.</p>
                        ) : (
                          <div className="alert-list-stack">
                            {selectedDetail.todayReservations.map((r) => (
                              <div key={r.id} className="inventory-alert-card">
                                <div>
                                  <AppLink to={`/reservations/${r.id}`}>
                                    <strong>{r.confirmationCode}</strong>
                                  </AppLink>{' '}
                                  — {r.customerName} ({r.partySize} ضيوف)
                                  <div className="field-hint">
                                    <span className="num">{formatTime(r.reservedFrom)}</span>{' '}
                                    ←{' '}
                                    <span className="num">{formatTime(r.reservedUntil)}</span>
                                  </div>
                                </div>
                                <span className={`p7-pill p7-status-${r.status}`}>
                                  {r.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <h3 style={{ marginTop: 0 }}>
                          الطلبات المفتوحة ({selectedDetail.activeOrders.length})
                        </h3>
                        {selectedDetail.activeOrders.length === 0 ? (
                          <p className="muted-text">لا توجد طلبات صالة مفتوحة حالياً.</p>
                        ) : (
                          <div className="alert-list-stack">
                            {selectedDetail.activeOrders.map((o) => (
                              <div key={o.id} className="inventory-alert-card">
                                <div>
                                  <AppLink to={`/orders/${o.id}`}>
                                    <strong>{o.orderNumber}</strong>
                                  </AppLink>
                                  <div className="field-hint">
                                    حالة الطلب: {o.orderStatus} • الدفع: {o.paymentStatus}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </div>
        )}
      </section>

      {/* فحص توفر الطاولات الزمني (Table Availability) */}
      <section className="surface-card">
        <h2 style={{ marginTop: 0 }}>حساب وفحص توفر الطاولات حسب الوقت وعدد الضيوف</h2>
        <form onSubmit={(e) => void handleCheckAvailability(e)} className="form-grid-3">
          <div className="field-group">
            <label htmlFor="av-date">التاريخ</label>
            <input
              id="av-date"
              type="date"
              className="field-input ltr-input"
              required
              value={availDate}
              onChange={(e) => setAvailDate(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label htmlFor="av-time">وقت البداية (بتوقيت المطعم)</label>
            <input
              id="av-time"
              type="time"
              className="field-input ltr-input"
              required
              value={availTime}
              onChange={(e) => setAvailTime(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label htmlFor="av-dur">المدة (بالدقائق)</label>
            <input
              id="av-dur"
              type="number"
              min={30}
              max={240}
              step={15}
              className="field-input ltr-input"
              required
              value={availDuration}
              onChange={(e) => setAvailDuration(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label htmlFor="av-guests">عدد الضيوف</label>
            <input
              id="av-guests"
              type="number"
              min={1}
              max={30}
              className="field-input ltr-input"
              required
              value={availGuests}
              onChange={(e) => setAvailGuests(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label htmlFor="av-zone">المنطقة المفضلة</label>
            <select
              id="av-zone"
              className="field-select"
              value={availZone}
              onChange={(e) => setAvailZone(e.target.value as TableZone | '')}
            >
              <option value="">أي منطقة</option>
              <option value="indoor">الصالة الداخلية</option>
              <option value="outdoor">الجلسة الخارجية</option>
            </select>
          </div>
          <div className="field-group" style={{ justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={checkingAvail}
            >
              {checkingAvail ? 'جارٍ الفحص…' : 'فحص التوفر'}
            </button>
          </div>
        </form>

        {availResult && (
          <div style={{ marginTop: '1rem' }}>
            <p className="muted-text">
              النافذة الزمنية ({availResult.restaurantTimezone}):{' '}
              <strong>
                {availResult.localDate} ({availResult.localStartTime} ←{' '}
                {availResult.localEndTime}
                {availResult.crossesMidnight ? ' اليوم التالي' : ''})
              </strong>{' '}
              — متاح <strong>{availResult.availableTables.length}</strong> طاولة مناسبة.
            </p>
            {availResult.availableTables.length === 0 ? (
              <div className="alert-banner alert-warning">
                لا توجد طاولات متاحة لهذه الفترة وعدد الضيوف. يمكنك توجيه الضيف إلى{' '}
                <AppLink to="/waitlist">قائمة الانتظار</AppLink>.
              </div>
            ) : (
              <div className="calendar-slot-grid">
                {availResult.availableTables.map((t) => (
                  <div key={t.id} className="calendar-slot-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <strong>
                        #{t.tableNumber} — {t.label}
                      </strong>
                      {availResult.recommendedTableId === t.id && (
                        <span className="p7-pill p7-status-available">الأنسب</span>
                      )}
                    </div>
                    <div className="field-hint">
                      السعة: {t.capacity} • {t.zoneLabelAr}
                    </div>
                    <AppLink
                      to={`/reservations/new?tableId=${t.id}&date=${availDate}&startTime=${availTime}&duration=${availDuration}&partySize=${availGuests}&zone=${t.zone}`}
                      className="btn btn-sm btn-primary"
                    >
                      حجز هذه الطاولة
                    </AppLink>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* نافذة إنشاء / تعديل الطاولة */}
      {showTableModal && isManager && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <h2 style={{ marginTop: 0 }}>
              {editingTable
                ? `تعديل الطاولة #${editingTable.tableNumber}`
                : 'إضافة طاولة جديدة'}
            </h2>
            <form onSubmit={(e) => void handleSubmitTable(e)} className="form-stack">
              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="tbl-num">رقم الطاولة *</label>
                  <input
                    id="tbl-num"
                    type="number"
                    min={1}
                    max={9999}
                    required
                    className="field-input ltr-input"
                    value={formNumber}
                    onChange={(e) => setFormNumber(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="tbl-cap">السعة القصوى (ضيوف) *</label>
                  <input
                    id="tbl-cap"
                    type="number"
                    min={1}
                    max={30}
                    required
                    className="field-input ltr-input"
                    value={formCapacity}
                    onChange={(e) => setFormCapacity(e.target.value)}
                  />
                </div>
              </div>
              <div className="field-group">
                <label htmlFor="tbl-label">اسم / وصف مختصر للطاولة *</label>
                <input
                  id="tbl-label"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  className="field-input"
                  value={formLabel}
                  onChange={(e) => setFormLabel(e.target.value)}
                />
              </div>
              <div className="form-grid-3">
                <div className="field-group">
                  <label htmlFor="tbl-zone">المنطقة</label>
                  <select
                    id="tbl-zone"
                    className="field-select"
                    value={formZone}
                    onChange={(e) => setFormZone(e.target.value as TableZone)}
                  >
                    <option value="indoor">{TABLE_ZONE_LABELS_AR.indoor}</option>
                    <option value="outdoor">{TABLE_ZONE_LABELS_AR.outdoor}</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="tbl-shape">الشكل على الخريطة</label>
                  <select
                    id="tbl-shape"
                    className="field-select"
                    value={formShape}
                    onChange={(e) => setFormShape(e.target.value as TableShape)}
                  >
                    {(['rectangle', 'round', 'square', 'booth'] as TableShape[]).map(
                      (sh) => (
                        <option key={sh} value={sh}>
                          {TABLE_SHAPE_LABELS_AR[sh]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="tbl-sec">القسم الفرعي</label>
                  <input
                    id="tbl-sec"
                    type="text"
                    maxLength={60}
                    className="field-input"
                    placeholder="مثل: VIP / العائلات"
                    value={formSection}
                    onChange={(e) => setFormSection(e.target.value)}
                  />
                </div>
              </div>
              <div className="field-group">
                <label htmlFor="tbl-desc">ملاحظات ووصف الطاولة</label>
                <textarea
                  id="tbl-desc"
                  rows={2}
                  className="field-textarea"
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isActing}
                >
                  {isActing ? 'جارٍ الحفظ…' : 'حفظ الطاولة'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowTableModal(false)}
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="تأكيد تعطيل الطاولة"
        message={
          deactivateTarget
            ? `هل أنت متأكد من تعطيل "${deactivateTarget.label}" وتحويلها إلى خارج الخدمة؟`
            : ''
        }
        confirmLabel="تعطيل الطاولة"
        danger
        isSubmitting={isActing}
        onConfirm={() => void confirmDeactivate()}
        onCancel={() => setDeactivateTarget(null)}
      />
    </div>
  )
}
