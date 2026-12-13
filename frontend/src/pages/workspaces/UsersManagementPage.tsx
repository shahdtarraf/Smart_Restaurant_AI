import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../context/useAuth'
import { ApiError } from '../../services/api'
import {
  createStaffApi,
  fetchUsersListApi,
  updateAccountStatusApi,
  updateUserRoleApi,
} from '../../services/authService'
import {
  ACCOUNT_STATUS_LABELS_AR,
  OPERATIONAL_STAFF_ROLES,
  ROLE_LABELS_AR,
  STAFF_ROLES,
  USER_ROLES,
  type AccountStatus,
  type StaffRole,
  type UserDetail,
  type UserRole,
} from '../../types/auth'

export default function UsersManagementPage() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<UserDetail[]>([])
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('')
  const [statusFilter, setStatusFilter] = useState<AccountStatus | ''>('')
  const [refreshTick, setRefreshTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // نموذج إنشاء / دعوة موظف جديد
  const [staffName, setStaffName] = useState('')
  const [staffEmail, setStaffEmail] = useState('')
  const [staffPhone, setStaffPhone] = useState('')
  const [staffRole, setStaffRole] = useState<StaffRole>('receptionist')
  const [provisioningMode, setProvisioningMode] = useState<'password' | 'invite'>('password')
  const [staffPassword, setStaffPassword] = useState('')
  const [staffJobTitle, setStaffJobTitle] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  const isOwner = currentUser?.role === 'owner'
  const creatableRoles: readonly StaffRole[] = isOwner
    ? STAFF_ROLES
    : OPERATIONAL_STAFF_ROLES

  const triggerReload = () => {
    setIsLoading(true)
    setErrorMsg(null)
    setRefreshTick((t) => t + 1)
  }

  useEffect(() => {
    let cancelled = false

    const fetchList = async () => {
      try {
        const list = await fetchUsersListApi({
          role: roleFilter || undefined,
          accountStatus: statusFilter || undefined,
        })
        if (!cancelled) {
          setUsers(list)
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof ApiError ? err.message : 'تعذّر تحميل قائمة المستخدمين',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void fetchList()
    return () => {
      cancelled = true
    }
  }, [roleFilter, statusFilter, refreshTick])

  const handleCreateStaff = async (event: FormEvent) => {
    event.preventDefault()
    setFeedback(null)
    setErrorMsg(null)
    setIsCreating(true)

    try {
      const created = await createStaffApi({
        fullName: staffName.trim(),
        email: staffEmail.trim(),
        phone: staffPhone.trim() || null,
        role: staffRole,
        provisioningMode,
        ...(provisioningMode === 'password' ? { password: staffPassword } : {}),
        jobTitle: staffJobTitle.trim() || undefined,
      })
      setFeedback(
        `تم إنشاء حساب الموظف "${created.fullName}" بدور (${ROLE_LABELS_AR[created.role]}) بنجاح`,
      )
      setStaffName('')
      setStaffEmail('')
      setStaffPhone('')
      setStaffPassword('')
      setStaffJobTitle('')
      triggerReload()
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر إنشاء حساب الموظف',
      )
    } finally {
      setIsCreating(false)
    }
  }

  const handleStatusChange = async (
    target: UserDetail,
    nextStatus: AccountStatus,
  ) => {
    setFeedback(null)
    setErrorMsg(null)
    try {
      const updated = await updateAccountStatusApi(target.id, {
        accountStatus: nextStatus,
        lockDurationMinutes: nextStatus === 'locked' ? 15 : null,
      })
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      setFeedback(
        `تم تحديث حالة حساب "${updated.fullName}" إلى (${ACCOUNT_STATUS_LABELS_AR[updated.accountStatus]})`,
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحديث حالة الحساب',
      )
    }
  }

  const handleRoleChange = async (target: UserDetail, nextRole: UserRole) => {
    if (target.role === nextRole) return
    setFeedback(null)
    setErrorMsg(null)
    try {
      const updated = await updateUserRoleApi(target.id, { role: nextRole })
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      setFeedback(
        `تم تعديل دور "${updated.fullName}" إلى (${ROLE_LABELS_AR[updated.role]})`,
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تعديل الدور الوظيفي',
      )
    }
  }

  return (
    <div className="workspace-container" dir="rtl">
      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>إدارة المستخدمين وتفعيل الحسابات والأدوار</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {isOwner
                ? 'صلاحية المالك الكاملة: إنشاء جميع الكوادر، تعيين الأدوار الستة، وتفعيل أو قفل الحسابات.'
                : 'صلاحية المدير: إنشاء وإدارة الموظفين التشغيليين وتفعيل/فك قفل الحسابات (تعيين المدير والمالك محصور بالمالك).'}
            </p>
          </div>
        </div>

        {feedback && (
          <div className="alert-banner alert-success" role="status">
            {feedback}
          </div>
        )}
        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        <form className="form-stack" onSubmit={(e) => void handleCreateStaff(e)}>
          <h2 style={{ fontSize: '1.05rem', marginBottom: 0 }}>
            إضافة أو دعوة موظف جديد
          </h2>
          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="st-name">الاسم الكامل *</label>
              <input
                id="st-name"
                type="text"
                className="field-input"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="st-email">البريد الإلكتروني *</label>
              <input
                id="st-email"
                type="email"
                className="field-input ltr-input"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="st-role">الدور الوظيفي *</label>
              <select
                id="st-role"
                className="field-select"
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as StaffRole)}
              >
                {creatableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS_AR[r]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="st-mode">آلية تفعيل الحساب</label>
              <select
                id="st-mode"
                className="field-select"
                value={provisioningMode}
                onChange={(e) =>
                  setProvisioningMode(e.target.value as 'password' | 'invite')
                }
              >
                <option value="password">تعيين كلمة مرور مبدئية مباشرة</option>
                <option value="invite">إرسال دعوة بريدية عبر Supabase Auth</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            {provisioningMode === 'password' && (
              <div className="field-group">
                <label htmlFor="st-pass">كلمة المرور المبدئية *</label>
                <input
                  id="st-pass"
                  type="password"
                  className="field-input ltr-input"
                  placeholder="8 محارف على الأقل (حروف وأرقام)"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="field-group">
              <label htmlFor="st-title">المسمى الوظيفي (اختياري)</label>
              <input
                id="st-title"
                type="text"
                className="field-input"
                placeholder="يُشتق تلقائياً من الدور إن تُرك فارغاً"
                value={staffJobTitle}
                onChange={(e) => setStaffJobTitle(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="st-phone">رقم الجوال (اختياري)</label>
              <input
                id="st-phone"
                type="tel"
                className="field-input ltr-input"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={isCreating}>
              {isCreating ? 'جارٍ الإنشاء…' : 'إنشاء حساب الموظف'}
            </button>
          </div>
        </form>
      </section>

      <section className="surface-card">
        <div className="surface-header">
          <h2>سجل الحسابات ({users.length})</h2>
          <div className="inline-controls">
            <select
              aria-label="تصفية حسب الدور"
              className="field-select"
              style={{ width: 'auto' }}
              value={roleFilter}
              onChange={(e) => {
                setIsLoading(true)
                setRoleFilter(e.target.value as UserRole | '')
              }}
            >
              <option value="">كل الأدوار (6)</option>
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS_AR[r]}
                </option>
              ))}
            </select>

            <select
              aria-label="تصفية حسب حالة الحساب"
              className="field-select"
              style={{ width: 'auto' }}
              value={statusFilter}
              onChange={(e) => {
                setIsLoading(true)
                setStatusFilter(e.target.value as AccountStatus | '')
              }}
            >
              <option value="">كل الحالات</option>
              <option value="active">نشط</option>
              <option value="locked">مقفول مؤقتاً</option>
              <option value="suspended">موقوف إدارياً</option>
              <option value="inactive">غير نشط</option>
            </select>

            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={triggerReload}
            >
              تحديث
            </button>
          </div>
        </div>

        {isLoading ? (
          <p className="muted-text">جارٍ تحميل الحسابات…</p>
        ) : (
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>المستخدم</th>
                  <th>البريد الإلكتروني</th>
                  <th>الدور</th>
                  <th>حالة الحساب</th>
                  <th>محاولات فاشلة</th>
                  <th>إجراءات التفعيل والقفل</th>
                </tr>
              </thead>
              <tbody>
                {users.map((item) => {
                  const isSelf = item.id === currentUser?.id
                  const managerBlockedTarget =
                    !isOwner && (item.role === 'manager' || item.role === 'owner')

                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.fullName}</strong>
                        {isSelf && (
                          <span
                            className="role-pill pill-neutral"
                            style={{ marginRight: '0.4rem' }}
                          >
                            أنت
                          </span>
                        )}
                      </td>
                      <td className="ltr-input">{item.email}</td>
                      <td>
                        {isOwner && !isSelf ? (
                          <select
                            aria-label={`تغيير دور ${item.fullName}`}
                            className="field-select"
                            style={{ minWidth: '140px', padding: '0.3rem 0.5rem' }}
                            value={item.role}
                            onChange={(e) =>
                              void handleRoleChange(item, e.target.value as UserRole)
                            }
                          >
                            {USER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS_AR[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="role-pill pill-brand">
                            {ROLE_LABELS_AR[item.role]}
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`role-pill ${
                            item.accountStatus === 'active'
                              ? 'pill-success'
                              : item.accountStatus === 'locked'
                                ? 'pill-warning'
                                : 'pill-danger'
                          }`}
                        >
                          {ACCOUNT_STATUS_LABELS_AR[item.accountStatus]}
                        </span>
                      </td>
                      <td>{item.failedLoginAttempts}</td>
                      <td>
                        {isSelf || managerBlockedTarget ? (
                          <span className="field-hint">محمي</span>
                        ) : (
                          <div className="inline-controls">
                            {item.accountStatus !== 'active' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => void handleStatusChange(item, 'active')}
                              >
                                تفعيل / فك القفل
                              </button>
                            )}
                            {item.accountStatus === 'active' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={() => void handleStatusChange(item, 'locked')}
                              >
                                قفل مؤقت
                              </button>
                            )}
                            {item.accountStatus !== 'suspended' && (
                              <button
                                type="button"
                                className="btn btn-sm btn-danger-outline"
                                onClick={() =>
                                  void handleStatusChange(item, 'suspended')
                                }
                              >
                                إيقاف
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
