import { useState, type FormEvent } from 'react'
import { useAuth } from '../../context/useAuth'
import { ApiError } from '../../services/api'
import { updateMyProfileApi } from '../../services/authService'
import {
  ACCOUNT_STATUS_LABELS_AR,
  DEPARTMENT_LABELS_AR,
  ROLE_LABELS_AR,
  type TableZone,
} from '../../types/auth'

function parseTags(raw: string): string[] {
  return raw
    .split(/[،,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

export default function ProfilePage() {
  const { user, session, applyUpdatedUser, refreshSessionNow } = useAuth()

  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    user?.notificationsEnabled ?? true,
  )
  const [seatingZone, setSeatingZone] = useState<TableZone>(
    user?.customerProfile?.defaultSeatingZone ?? 'indoor',
  )
  const [dietaryText, setDietaryText] = useState(
    user?.customerProfile?.dietaryPreferences.join('، ') ?? '',
  )
  const [allergiesText, setAllergiesText] = useState(
    user?.customerProfile?.allergies.join('، ') ?? '',
  )
  const [notes, setNotes] = useState(user?.customerProfile?.notes ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [isRefreshingToken, setIsRefreshingToken] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!user) return null

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    setStatusMsg(null)
    setErrorMsg(null)
    setIsSaving(true)

    try {
      const updated = await updateMyProfileApi({
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        notificationsEnabled,
        ...(user.role === 'customer'
          ? {
              defaultSeatingZone: seatingZone,
              dietaryPreferences: parseTags(dietaryText),
              allergies: parseTags(allergiesText),
              notes: notes.trim() || null,
            }
          : {}),
      })
      applyUpdatedUser(updated)
      setStatusMsg('تم حفظ تغييرات الملف الشخصي بنجاح')
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'تعذّر تحديث الملف الشخصي',
      )
    } finally {
      setIsSaving(false)
    }
  }

  const handleManualTokenRefresh = async () => {
    setStatusMsg(null)
    setErrorMsg(null)
    setIsRefreshingToken(true)
    const ok = await refreshSessionNow()
    setIsRefreshingToken(false)
    if (ok) {
      setStatusMsg('تم تجديد رمز الجلسة (JWT Refresh) بنجاح مع الخادم')
    } else {
      setErrorMsg('تعذّر تجديد الجلسة؛ يرجى إعادة تسجيل الدخول')
    }
  }

  const expiresFormatted = session?.expiresAt
    ? new Date(session.expiresAt * 1000).toLocaleString('ar-SA')
    : 'غير محدد'

  return (
    <div className="workspace-container" dir="rtl">
      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>الملف الشخصي وإعدادات الجلسة</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              معرّف الحساب: <code>{user.id}</code> — البريد: <strong>{user.email}</strong>
            </p>
          </div>
          <div className="inline-controls">
            <span className="role-pill pill-brand">
              الدور المُعتمد: {ROLE_LABELS_AR[user.role]}
            </span>
            <span className="role-pill pill-success">
              الحالة: {ACCOUNT_STATUS_LABELS_AR[user.accountStatus]}
            </span>
          </div>
        </div>

        {statusMsg && (
          <div className="alert-banner alert-success" role="status">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}

        <form className="form-stack" onSubmit={(e) => void handleSave(e)}>
          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="prof-name">الاسم الكامل</label>
              <input
                id="prof-name"
                type="text"
                className="field-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="prof-phone">رقم الجوال</label>
              <input
                id="prof-phone"
                type="tel"
                className="field-input ltr-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="field-group">
            <label>
              <input
                type="checkbox"
                checked={notificationsEnabled}
                onChange={(e) => setNotificationsEnabled(e.target.checked)}
                style={{ marginLeft: '0.5rem' }}
              />
              تفعيل استلام الإشعارات الفورية والتنبيهات التشغيلية
            </label>
          </div>

          {user.role === 'customer' && (
            <>
              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="prof-zone">منطقة الجلوس المفضلة</label>
                  <select
                    id="prof-zone"
                    className="field-select"
                    value={seatingZone}
                    onChange={(e) => setSeatingZone(e.target.value as TableZone)}
                  >
                    <option value="indoor">صالة داخلية</option>
                    <option value="outdoor">شرفة خارجية</option>
                  </select>
                </div>

                <div className="field-group">
                  <label>نقاط الولاء وإجمالي الطلبات (للقراءة فقط — محمية بـ RLS)</label>
                  <input
                    type="text"
                    className="field-input"
                    readOnly
                    value={`${user.customerProfile?.loyaltyPoints ?? 0} نقطة — ${user.customerProfile?.totalOrdersCount ?? 0} طلب`}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="prof-diet">التفضيلات الغذائية</label>
                  <input
                    id="prof-diet"
                    type="text"
                    className="field-input"
                    value={dietaryText}
                    onChange={(e) => setDietaryText(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="prof-allergy">الحساسية الغذائية</label>
                  <input
                    id="prof-allergy"
                    type="text"
                    className="field-input"
                    value={allergiesText}
                    onChange={(e) => setAllergiesText(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="prof-notes">ملاحظات خاصة للخدمة</label>
                <textarea
                  id="prof-notes"
                  className="field-textarea"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </>
          )}

          {user.employeeProfile && (
            <div className="form-grid-2">
              <div className="field-group">
                <label>الرقم الوظيفي والقسم</label>
                <input
                  type="text"
                  className="field-input"
                  readOnly
                  value={`${user.employeeProfile.employeeCode} — ${DEPARTMENT_LABELS_AR[user.employeeProfile.department]}`}
                />
              </div>
              <div className="field-group">
                <label>المسمى الوظيفي</label>
                <input
                  type="text"
                  className="field-input"
                  readOnly
                  value={user.employeeProfile.jobTitle}
                />
              </div>
            </div>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'جارٍ الحفظ…' : 'حفظ التغييرات'}
            </button>
          </div>
        </form>
      </section>

      <section className="surface-card">
        <div className="surface-header">
          <h2>أمان الجلسة وتوكن المصادقة (JWT Session)</h2>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            disabled={isRefreshingToken}
            onClick={() => void handleManualTokenRefresh()}
          >
            {isRefreshingToken ? 'جارٍ التجديد…' : 'تجديد رمز الجلسة الآن'}
          </button>
        </div>
        <p className="muted-text" style={{ marginBottom: '0.5rem' }}>
          تاريخ انتهاء صلاحية رمز الوصول الحالي: <strong>{expiresFormatted}</strong>
        </p>
        <div>
          <strong>الصلاحيات الممنوحة لدورك من الخادم:</strong>
          <ul className="capabilities-list">
            {user.capabilities.map((cap) => (
              <li key={cap} className="capability-chip">
                {cap}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}
