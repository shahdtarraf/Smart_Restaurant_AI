import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError } from '../../services/api'
import { staffApi } from '../../services/phase8Service'
import {
  DEPARTMENT_LABELS_AR,
  ROLE_LABELS_AR,
  type StaffDepartment,
} from '../../types/auth'
import type {
  EmployeeAvailabilitySlot,
  ShiftRecord,
  ShiftSwapRequest,
  ShiftTemplate,
  StaffMember,
  StaffSchedule,
} from '../../types/phase8'

const DAY_LABELS_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
]

export default function StaffSchedulingPage() {
  const [tab, setTab] = useState<'schedule' | 'staff' | 'swaps' | 'templates'>(
    'schedule',
  )
  const [employees, setEmployees] = useState<StaffMember[]>([])
  const [schedules, setSchedules] = useState<StaffSchedule[]>([])
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>('')
  const [shifts, setShifts] = useState<ShiftRecord[]>([])
  const [swaps, setSwaps] = useState<ShiftSwapRequest[]>([])
  const [templates, setTemplates] = useState<ShiftTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // إنشاء جدول جديد
  const [newSchedTitle, setNewSchedTitle] = useState('')
  const [newSchedStart, setNewSchedStart] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [newSchedEnd, setNewSchedEnd] = useState(() =>
    new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10),
  )
  const [newSchedType, setNewSchedType] = useState<
    'daily' | 'weekly' | 'monthly'
  >('weekly')

  // تعيين وردية
  const [shiftEmpId, setShiftEmpId] = useState('')
  const [shiftDate, setShiftDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [shiftStartTime, setShiftStartTime] = useState('08:00')
  const [shiftEndTime, setShiftEndTime] = useState('16:00')
  const [shiftStation, setShiftStation] = useState('')
  const [shiftNotes, setShiftNotes] = useState('')

  // توفر موظف
  const [availEmpId, setAvailEmpId] = useState('')
  const [availSlots, setAvailSlots] = useState<EmployeeAvailabilitySlot[]>([])

  // قالب جديد
  const [tplName, setTplName] = useState('')
  const [tplStart, setTplStart] = useState('09:00')
  const [tplEnd, setTplEnd] = useState('17:00')
  const [tplDept, setTplDept] = useState<StaffDepartment>('kitchen')
  const [tplStation, setTplStation] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [emps, scheds, swp, tpls] = await Promise.all([
        staffApi.listEmployees(),
        staffApi.listSchedules(),
        staffApi.listSwaps(),
        staffApi.listTemplates(),
      ])
      setEmployees(emps)
      setSchedules(scheds)
      setSwaps(swp)
      setTemplates(tpls)

      const targetSched =
        selectedScheduleId && scheds.some((s) => s.id === selectedScheduleId)
          ? selectedScheduleId
          : scheds[0]?.id ?? ''
      setSelectedScheduleId(targetSched)

      const loadedShifts = await staffApi.listShifts(
        targetSched ? { scheduleId: targetSched } : {},
      )
      setShifts(loadedShifts)

      if (!shiftEmpId && emps[0]) {
        setShiftEmpId(emps[0].employeeId)
      }
      if (!availEmpId && emps[0]) {
        setAvailEmpId(emps[0].employeeId)
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل بيانات الموظفين والورديات',
      )
    } finally {
      setLoading(false)
    }
  }, [selectedScheduleId, shiftEmpId, availEmpId])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      staffApi.listEmployees(),
      staffApi.listSchedules(),
      staffApi.listSwaps(),
      staffApi.listTemplates(),
    ])
      .then(async ([emps, scheds, swp, tpls]) => {
        if (cancelled) return
        setEmployees(emps)
        setSchedules(scheds)
        setSwaps(swp)
        setTemplates(tpls)

        const targetSched =
          selectedScheduleId && scheds.some((s) => s.id === selectedScheduleId)
            ? selectedScheduleId
            : scheds[0]?.id ?? ''
        setSelectedScheduleId(targetSched)

        const loadedShifts = await staffApi.listShifts(
          targetSched ? { scheduleId: targetSched } : {},
        )
        if (cancelled) return
        setShifts(loadedShifts)
        setShiftEmpId((prev) => prev || emps[0]?.employeeId || '')
        setAvailEmpId((prev) => prev || emps[0]?.employeeId || '')
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل بيانات الموظفين والورديات',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedScheduleId])

  useEffect(() => {
    if (!availEmpId) return
    void staffApi
      .getAvailability(availEmpId)
      .then(setAvailSlots)
      .catch(() => setAvailSlots([]))
  }, [availEmpId])

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, ShiftRecord[]>()
    for (const sh of shifts) {
      const list = map.get(sh.shiftDate) ?? []
      list.push(sh)
      map.set(sh.shiftDate, list)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [shifts])

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    try {
      const created = await staffApi.createSchedule({
        title: newSchedTitle.trim(),
        periodStart: newSchedStart,
        periodEnd: newSchedEnd,
        scheduleType: newSchedType,
      })
      setNewSchedTitle('')
      setSelectedScheduleId(created.id)
      setFeedback(`تم إنشاء جدول الورديات "${created.title}" بنجاح.`)
      await loadAll()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'فشل إنشاء الجدول')
    }
  }

  const handlePublishSchedule = async (scheduleId: string) => {
    setError(null)
    setFeedback(null)
    try {
      const published = await staffApi.publishSchedule(scheduleId)
      setFeedback(
        `تم نشر الجدول "${published.title}" وإرسال الإشعارات لجميع الموظفين المعنيين.`,
      )
      await loadAll()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'فشل نشر الجدول')
    }
  }

  const handleApplyTemplate = (tpl: ShiftTemplate) => {
    setShiftStartTime(tpl.startTime)
    setShiftEndTime(tpl.endTime)
    setShiftStation(tpl.station ?? '')
  }

  const handleCreateShift = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedScheduleId || !shiftEmpId) {
      setError('يرجى اختيار جدول الورديات والموظف أولاً.')
      return
    }
    setError(null)
    setFeedback(null)
    try {
      await staffApi.createShift({
        scheduleId: selectedScheduleId,
        employeeId: shiftEmpId,
        shiftDate,
        startTime: shiftStartTime,
        endTime: shiftEndTime,
        crossesMidnight: shiftEndTime <= shiftStartTime,
        station: shiftStation.trim() || null,
        notes: shiftNotes.trim() || null,
      })
      setFeedback('تم تعيين الوردية بنجاح وإشعار الموظف.')
      setShiftNotes('')
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تعيين الوردية (تحقق من عدم وجود تداخل أو تجاوز ساعات العمل)',
      )
    }
  }

  const handleCancelShift = async (shiftId: string) => {
    setError(null)
    setFeedback(null)
    try {
      await staffApi.cancelShift(shiftId, 'إلغاء إداري من لوحة الجدولة')
      setFeedback('تم إلغاء الوردية وإشعار الموظف.')
      await loadAll()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'فشل إلغاء الوردية')
    }
  }

  const handleToggleEmployeeActive = async (emp: StaffMember) => {
    setError(null)
    setFeedback(null)
    try {
      await staffApi.updateEmployeeProfile(emp.employeeId, {
        isActive: !emp.isActive,
      })
      setFeedback(
        `تم تحديث حالة الموظف ${emp.fullName} إلى ${!emp.isActive ? 'فعّال' : 'غير فعّال'}.`,
      )
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة الموظف',
      )
    }
  }

  const handleSaveAvailability = async () => {
    if (!availEmpId) return
    setError(null)
    setFeedback(null)
    try {
      const saved = await staffApi.replaceAvailability(
        availEmpId,
        availSlots.map((s) => ({
          dayOfWeek: s.dayOfWeek,
          specificDate: s.specificDate,
          startTime: s.startTime,
          endTime: s.endTime,
          isAvailable: s.isAvailable,
          preferenceWeight: s.preferenceWeight,
          notes: s.notes,
        })),
      )
      setAvailSlots(saved)
      setFeedback('تم حفظ أوقات توفر الموظف بنجاح.')
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر حفظ أوقات التوفر',
      )
    }
  }

  const handleManagerSwapDecision = async (
    swapId: string,
    decision: 'approve' | 'reject',
  ) => {
    setError(null)
    setFeedback(null)
    try {
      await staffApi.reviewAsManager(swapId, {
        decision,
        reviewNotes:
          decision === 'approve'
            ? 'اعتماد إداري من لوحة الجدولة'
            : 'رفض إداري لعدم الملاءمة التشغيلية',
      })
      setFeedback(
        decision === 'approve'
          ? 'تم اعتماد طلب التبديل وتحديث الورديات ذرياً.'
          : 'تم رفض طلب التبديل وإشعار الأطراف.',
      )
      await loadAll()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذّر معالجة طلب التبديل',
      )
    }
  }

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    try {
      await staffApi.createTemplate({
        nameAr: tplName.trim(),
        startTime: tplStart,
        endTime: tplEnd,
        crossesMidnight: tplEnd <= tplStart,
        department: tplDept,
        defaultRole:
          tplDept === 'kitchen'
            ? 'kitchen_staff'
            : tplDept === 'inventory'
              ? 'inventory_officer'
              : 'receptionist',
        station: tplStation.trim() || null,
      })
      setTplName('')
      setTplStation('')
      setFeedback('تم حفظ قالب الوردية الجديد.')
      await loadAll()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'فشل حفظ القالب')
    }
  }

  const activeSchedule = schedules.find((s) => s.id === selectedScheduleId)

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>إدارة الموظفين وجدولة الورديات (Staff Scheduling)</h1>
          <p className="muted-text">
            جداول أسبوعية وشهرية متصلة بحسابات الموظفين الحالية مع منع التداخل
            الذري في قاعدة البيانات (GiST) واعتماد طلبات التبديل.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadAll()}
        >
          تحديث البيانات
        </button>
      </div>

      <div className="phase8-tabs">
        <button
          type="button"
          className={`phase8-tab ${tab === 'schedule' ? 'active' : ''}`}
          onClick={() => setTab('schedule')}
        >
          جداول الورديات والتقويم ({shifts.length})
        </button>
        <button
          type="button"
          className={`phase8-tab ${tab === 'staff' ? 'active' : ''}`}
          onClick={() => setTab('staff')}
        >
          ملفات الموظفين والتوفر ({employees.length})
        </button>
        <button
          type="button"
          className={`phase8-tab ${tab === 'swaps' ? 'active' : ''}`}
          onClick={() => setTab('swaps')}
        >
          طلبات تبديل الورديات (
          {swaps.filter((s) => s.status === 'pending_manager').length} بانتظار
          المدير)
        </button>
        <button
          type="button"
          className={`phase8-tab ${tab === 'templates' ? 'active' : ''}`}
          onClick={() => setTab('templates')}
        >
          قوالب الورديات ({templates.length})
        </button>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {feedback && <div className="alert-success">{feedback}</div>}
      {loading && <p className="muted-text">جارٍ التحميل…</p>}

      {!loading && tab === 'schedule' && (
        <div className="stack-md">
          <div className="card stack-sm">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>
              إنشاء جدول ورديات جديد
            </h2>
            <form
              className="filters-row"
              onSubmit={(e) => void handleCreateSchedule(e)}
            >
              <input
                type="text"
                required
                minLength={3}
                placeholder="عنوان الجدول (مثال: جدول الأسبوع الرابع)"
                value={newSchedTitle}
                onChange={(e) => setNewSchedTitle(e.target.value)}
              />
              <select
                value={newSchedType}
                onChange={(e) =>
                  setNewSchedType(
                    e.target.value as 'daily' | 'weekly' | 'monthly',
                  )
                }
              >
                <option value="weekly">أسبوعي</option>
                <option value="monthly">شهري</option>
                <option value="daily">يومي</option>
              </select>
              <input
                type="date"
                required
                value={newSchedStart}
                onChange={(e) => setNewSchedStart(e.target.value)}
              />
              <input
                type="date"
                required
                value={newSchedEnd}
                onChange={(e) => setNewSchedEnd(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                إنشاء الجدول
              </button>
            </form>
          </div>

          <div className="card stack-sm">
            <div className="notif-card-head">
              <div className="inline-actions">
                <label>
                  الجدول المعروض:
                  <select
                    value={selectedScheduleId}
                    onChange={(e) => setSelectedScheduleId(e.target.value)}
                    style={{ marginRight: '0.5rem' }}
                  >
                    {schedules.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.periodStart} → {s.periodEnd}) [
                        {s.statusLabelAr}]
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {activeSchedule && activeSchedule.status === 'draft' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handlePublishSchedule(activeSchedule.id)}
                >
                  نشر الجدول وإشعار الموظفين
                </button>
              )}
            </div>

            {selectedScheduleId && (
              <form
                className="stack-sm"
                onSubmit={(e) => void handleCreateShift(e)}
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: '0.75rem',
                }}
              >
                <div className="inline-actions" style={{ flexWrap: 'wrap' }}>
                  <span className="muted-text" style={{ fontSize: '0.84rem' }}>
                    تعبئة سريعة من قالب:
                  </span>
                  {templates.slice(0, 5).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => handleApplyTemplate(tpl)}
                    >
                      {tpl.nameAr} ({tpl.startTime}–{tpl.endTime})
                    </button>
                  ))}
                </div>
                <div className="filters-row">
                  <select
                    required
                    value={shiftEmpId}
                    onChange={(e) => setShiftEmpId(e.target.value)}
                  >
                    <option value="">اختر الموظف…</option>
                    {employees
                      .filter((e) => e.isActive)
                      .map((e) => (
                        <option key={e.employeeId} value={e.employeeId}>
                          {e.fullName} ({DEPARTMENT_LABELS_AR[e.department]})
                        </option>
                      ))}
                  </select>
                  <input
                    type="date"
                    required
                    value={shiftDate}
                    onChange={(e) => setShiftDate(e.target.value)}
                  />
                  <input
                    type="time"
                    required
                    value={shiftStartTime}
                    onChange={(e) => setShiftStartTime(e.target.value)}
                  />
                  <input
                    type="time"
                    required
                    value={shiftEndTime}
                    onChange={(e) => setShiftEndTime(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="المحطة / القسم"
                    value={shiftStation}
                    onChange={(e) => setShiftStation(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">
                    تعيين الوردية
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>
              تقويم الورديات (Shift Calendar)
            </h2>
            {shiftsByDate.length === 0 ? (
              <p className="muted-text">لا توجد ورديات مجدولة في هذا الجدول بعد.</p>
            ) : (
              <div className="shift-calendar-grid">
                {shiftsByDate.map(([dateStr, dayShifts]) => (
                  <div key={dateStr} className="shift-day-column">
                    <div className="shift-day-header">{dateStr}</div>
                    {dayShifts.map((sh) => (
                      <div
                        key={sh.id}
                        className={`shift-pill-card ${
                          sh.status === 'cancelled' ? 'cancelled' : ''
                        }`}
                      >
                        <strong>{sh.employeeName}</strong>
                        <div className="muted-text">
                          {new Date(sh.startAt).toLocaleTimeString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          –{' '}
                          {new Date(sh.endAt).toLocaleTimeString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          ({sh.durationHours} س)
                        </div>
                        <div className="muted-text">
                          {sh.station ?? DEPARTMENT_LABELS_AR[sh.department]} •{' '}
                          {sh.statusLabelAr}
                        </div>
                        {sh.status !== 'cancelled' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-outline"
                            style={{ marginTop: '0.35rem' }}
                            onClick={() => void handleCancelShift(sh.id)}
                          >
                            إلغاء
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {!loading && tab === 'staff' && (
        <div className="stack-md">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>دليل الموظفين المرتبط بحسابات النظام</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>الرمز</th>
                    <th>الاسم</th>
                    <th>الدور</th>
                    <th>القسم</th>
                    <th>المسمى الوظيفي</th>
                    <th>الحد الأسبوعي</th>
                    <th>الحالة</th>
                    <th>إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((emp) => (
                    <tr key={emp.employeeId}>
                      <td>
                        <code>{emp.employeeCode}</code>
                      </td>
                      <td>{emp.fullName}</td>
                      <td>{ROLE_LABELS_AR[emp.role]}</td>
                      <td>{DEPARTMENT_LABELS_AR[emp.department]}</td>
                      <td>{emp.jobTitle}</td>
                      <td>{emp.maxWeeklyHours} س</td>
                      <td>{emp.isActive ? 'فعّال' : 'غير فعّال'}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => void handleToggleEmployeeActive(emp)}
                        >
                          {emp.isActive ? 'تعطيل' : 'تفعيل'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card stack-sm">
            <h2 style={{ marginTop: 0 }}>إدارة التوفر الأسبوعي للموظف</h2>
            <div className="inline-actions">
              <select
                value={availEmpId}
                onChange={(e) => setAvailEmpId(e.target.value)}
              >
                {employees.map((e) => (
                  <option key={e.employeeId} value={e.employeeId}>
                    {e.fullName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() =>
                  setAvailSlots((prev) => [
                    ...prev,
                    {
                      dayOfWeek: 0,
                      specificDate: null,
                      startTime: '08:00',
                      endTime: '16:00',
                      isAvailable: true,
                      preferenceWeight: 3,
                      notes: null,
                    },
                  ])
                }
              >
                + إضافة نافذة توفر
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void handleSaveAvailability()}
              >
                حفظ التوفر
              </button>
            </div>
            {availSlots.map((slot, idx) => (
              <div key={idx} className="filters-row">
                <select
                  value={slot.dayOfWeek ?? 0}
                  onChange={(e) =>
                    setAvailSlots((prev) =>
                      prev.map((s, i) =>
                        i === idx
                          ? { ...s, dayOfWeek: Number(e.target.value) }
                          : s,
                      ),
                    )
                  }
                >
                  {DAY_LABELS_AR.map((d, dIdx) => (
                    <option key={dIdx} value={dIdx}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="time"
                  value={slot.startTime}
                  onChange={(e) =>
                    setAvailSlots((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, startTime: e.target.value } : s,
                      ),
                    )
                  }
                />
                <input
                  type="time"
                  value={slot.endTime}
                  onChange={(e) =>
                    setAvailSlots((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, endTime: e.target.value } : s,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="btn btn-sm btn-danger-outline"
                  onClick={() =>
                    setAvailSlots((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  حذف
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && tab === 'swaps' && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>طلبات تبديل الورديات وسجل القرارات</h2>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>مقدم الطلب</th>
                  <th>البديل المستهدف</th>
                  <th>تاريخ الوردية</th>
                  <th>السبب</th>
                  <th>الحالة</th>
                  <th>قرار الإدارة</th>
                </tr>
              </thead>
              <tbody>
                {swaps.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="muted-text">
                      لا توجد طلبات تبديل ورديات حالياً.
                    </td>
                  </tr>
                ) : (
                  swaps.map((sw) => (
                    <tr key={sw.id}>
                      <td>{sw.requesterName}</td>
                      <td>{sw.targetName}</td>
                      <td>{sw.requesterShiftDate}</td>
                      <td>{sw.reason}</td>
                      <td>{sw.statusLabelAr}</td>
                      <td>
                        {sw.status === 'pending_manager' ? (
                          <div className="inline-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() =>
                                void handleManagerSwapDecision(sw.id, 'approve')
                              }
                            >
                              اعتماد
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger-outline"
                              onClick={() =>
                                void handleManagerSwapDecision(sw.id, 'reject')
                              }
                            >
                              رفض
                            </button>
                          </div>
                        ) : (
                          <span className="muted-text">
                            {sw.reviewerName
                              ? `${sw.reviewerName} — ${sw.reviewNotes ?? ''}`
                              : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && tab === 'templates' && (
        <div className="stack-md">
          <form
            className="card filters-row"
            onSubmit={(e) => void handleCreateTemplate(e)}
          >
            <input
              type="text"
              required
              placeholder="اسم القالب الجديد"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
            />
            <select
              value={tplDept}
              onChange={(e) => setTplDept(e.target.value as StaffDepartment)}
            >
              <option value="front_desk">الاستقبال والصالة</option>
              <option value="kitchen">المطبخ</option>
              <option value="inventory">المستودع</option>
              <option value="management">الإدارة</option>
            </select>
            <input
              type="time"
              required
              value={tplStart}
              onChange={(e) => setTplStart(e.target.value)}
            />
            <input
              type="time"
              required
              value={tplEnd}
              onChange={(e) => setTplEnd(e.target.value)}
            />
            <input
              type="text"
              placeholder="المحطة (اختياري)"
              value={tplStation}
              onChange={(e) => setTplStation(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              حفظ القالب
            </button>
          </form>

          <div className="workflow-card-grid">
            {templates.map((tpl) => (
              <div key={tpl.id} className="card">
                <strong>{tpl.nameAr}</strong>
                <p className="muted-text">
                  {tpl.startTime} – {tpl.endTime} |{' '}
                  {DEPARTMENT_LABELS_AR[tpl.department]}
                  {tpl.station ? ` | ${tpl.station}` : ''}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
