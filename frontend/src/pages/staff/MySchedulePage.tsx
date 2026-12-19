import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/useAuth'
import { ApiError } from '../../services/api'
import { staffApi } from '../../services/phase8Service'
import { DEPARTMENT_LABELS_AR } from '../../types/auth'
import type { MyScheduleData, StaffPeerSummary } from '../../types/phase8'

export default function MySchedulePage() {
  const { user } = useAuth()
  const [data, setData] = useState<MyScheduleData | null>(null)
  const [peers, setPeers] = useState<StaffPeerSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [swapShiftId, setSwapShiftId] = useState('')
  const [swapTargetEmpId, setSwapTargetEmpId] = useState('')
  const [swapReason, setSwapReason] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [mine, activePeers] = await Promise.all([
        staffApi.getMySchedule(),
        staffApi.listActivePeers(),
      ])
      setData(mine)
      setPeers(
        activePeers.filter(
          (p) => p.employeeId !== mine.employee?.employeeId,
        ),
      )
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذّر تحميل جدول وردياتي الشخصية',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      staffApi.getMySchedule(),
      staffApi.listActivePeers(),
    ])
      .then(([mine, activePeers]) => {
        if (cancelled) return
        setData(mine)
        setPeers(
          activePeers.filter(
            (p) => p.employeeId !== mine.employee?.employeeId,
          ),
        )
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'تعذّر تحميل جدول وردياتي الشخصية',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleRequestSwap = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!swapShiftId || !swapTargetEmpId) {
      setError('يرجى اختيار الوردية والزميل البديل.')
      return
    }
    setError(null)
    setFeedback(null)
    try {
      await staffApi.createSwap({
        requesterShiftId: swapShiftId,
        targetEmployeeId: swapTargetEmpId,
        reason: swapReason.trim(),
      })
      setSwapReason('')
      setFeedback('تم إرسال طلب تبديل الوردية إلى الزميل بنجاح.')
      await loadData()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'فشل إرسال طلب التبديل',
      )
    }
  }

  const handlePeerResponse = async (
    swapId: string,
    decision: 'accept' | 'reject',
  ) => {
    setError(null)
    setFeedback(null)
    try {
      await staffApi.respondAsPeer(swapId, { decision })
      setFeedback(
        decision === 'accept'
          ? 'تم قبول طلب التبديل ورفعه لاعتماد المدير.'
          : 'تم رفض طلب التبديل.',
      )
      await loadData()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر إرسال الرد')
    }
  }

  return (
    <section className="phase8-shell" dir="rtl">
      <div className="phase8-header">
        <div>
          <h1>جدول وردياتي (My Schedule)</h1>
          <p className="muted-text">
            عرض وردياتك الشخصية فقط وإدارة طلبات تبديل الورديات مع الزملاء
            والإدارة.
          </p>
        </div>
        {data?.employee && (
          <div className="inline-actions">
            <span className="role-pill pill-brand">
              {DEPARTMENT_LABELS_AR[data.employee.department]} —{' '}
              {data.employee.jobTitle}
            </span>
            <span className="role-pill">
              ساعات قادمة: {data.upcomingHoursTotal} س
            </span>
          </div>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}
      {feedback && <div className="alert-success">{feedback}</div>}
      {loading && <p className="muted-text">جارٍ تحميل جدولك الشخصي…</p>}

      {!loading && data && !data.employee && (
        <div className="card">
          <p className="muted-text">
            لا يوجد ملف وظيفي مرتبط بحسابك حالياً؛ يرجى مراجعة المدير لربط حسابك
            بقسم الجدولة.
          </p>
        </div>
      )}

      {!loading && data?.employee && (
        <div className="stack-md">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>وردياتي المجدولة</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>الجدول</th>
                    <th>الوقت</th>
                    <th>المدة</th>
                    <th>المحطة</th>
                    <th>الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {data.shifts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted-text">
                        لا توجد ورديات مخصصة لك حالياً.
                      </td>
                    </tr>
                  ) : (
                    data.shifts.map((sh) => (
                      <tr key={sh.id}>
                        <td>{sh.shiftDate}</td>
                        <td>{sh.scheduleTitle}</td>
                        <td>
                          {new Date(sh.startAt).toLocaleTimeString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          –{' '}
                          {new Date(sh.endAt).toLocaleTimeString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td>{sh.durationHours} ساعة</td>
                        <td>{sh.station ?? '—'}</td>
                        <td>{sh.statusLabelAr}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form
            className="card stack-sm"
            onSubmit={(e) => void handleRequestSwap(e)}
          >
            <h2 style={{ marginTop: 0 }}>طلب تبديل وردية</h2>
            <div className="filters-row">
              <select
                required
                value={swapShiftId}
                onChange={(e) => setSwapShiftId(e.target.value)}
              >
                <option value="">اختر ورديتك…</option>
                {data.shifts
                  .filter((s) => ['scheduled', 'confirmed'].includes(s.status))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shiftDate} ({s.durationHours} س)
                    </option>
                  ))}
              </select>
              <select
                required
                value={swapTargetEmpId}
                onChange={(e) => setSwapTargetEmpId(e.target.value)}
              >
                <option value="">اختر الزميل البديل…</option>
                {peers.map((p) => (
                  <option key={p.employeeId} value={p.employeeId}>
                    {p.fullName} ({DEPARTMENT_LABELS_AR[p.department]})
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                minLength={4}
                placeholder="سبب طلب التبديل…"
                value={swapReason}
                onChange={(e) => setSwapReason(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                إرسال الطلب
              </button>
            </div>
          </form>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>طلبات التبديل المرتبطة بي</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>مقدم الطلب</th>
                    <th>الزميل المستهدف</th>
                    <th>السبب</th>
                    <th>الحالة</th>
                    <th>إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {data.swapRequests.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted-text">
                        لا توجد طلبات تبديل حالياً.
                      </td>
                    </tr>
                  ) : (
                    data.swapRequests.map((sw) => (
                      <tr key={sw.id}>
                        <td>{sw.requesterShiftDate}</td>
                        <td>{sw.requesterName}</td>
                        <td>{sw.targetName}</td>
                        <td>{sw.reason}</td>
                        <td>{sw.statusLabelAr}</td>
                        <td>
                          {sw.status === 'pending_peer' &&
                          sw.targetUserId === user?.id ? (
                            <div className="inline-actions">
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() =>
                                  void handlePeerResponse(sw.id, 'accept')
                                }
                              >
                                موافقة
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger-outline"
                                onClick={() =>
                                  void handlePeerResponse(sw.id, 'reject')
                                }
                              >
                                رفض
                              </button>
                            </div>
                          ) : (
                            <span className="muted-text">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
