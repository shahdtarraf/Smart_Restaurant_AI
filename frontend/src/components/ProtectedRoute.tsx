import { useEffect, type ReactNode } from 'react'
import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { navigateTo, useLocationPath } from '../router/navigation'
import {
  ACCOUNT_STATUS_LABELS_AR,
  ROLE_HOME_PATH,
  ROLE_LABELS_AR,
  type UserRole,
} from '../types/auth'
import { formatDateTime } from '../utils/format'

interface ProtectedRouteProps {
  allowedRoles?: UserRole[]
  children: ReactNode
}

export default function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps) {
  const { user, isInitializing, blockedNotice, logout } = useAuth()
  const { pathname, search } = useLocationPath()

  useEffect(() => {
    if (!isInitializing && !user && !blockedNotice) {
      const target = encodeURIComponent(`${pathname}${search}`)
      navigateTo(`/login?redirect=${target}`, { replace: true })
    }
  }, [isInitializing, user, blockedNotice, pathname, search])

  if (isInitializing) {
    return (
      <section className="auth-shell" aria-busy="true">
        <div className="auth-card">
          <h2>جارٍ التحقق من الجلسة والصلاحيات…</h2>
          <p className="muted-text">
            يتم التحقق من رمز المصادقة وحالة الحساب عبر الخادم الخلفي.
          </p>
        </div>
      </section>
    )
  }

  if (blockedNotice || (user && user.accountStatus !== 'active')) {
    const status = blockedNotice?.accountStatus ?? user?.accountStatus ?? 'locked'
    const lockedUntil = blockedNotice?.lockedUntil ?? user?.lockedUntil ?? null
    const formattedLockTime = lockedUntil ? formatDateTime(lockedUntil) : null

    return (
      <section className="auth-shell">
        <div className="auth-card alert-card-danger">
          <span className="role-pill pill-danger">
            حالة الحساب: {ACCOUNT_STATUS_LABELS_AR[status]}
          </span>
          <h2>تعذّر الوصول إلى الحساب</h2>
          <p>
            {blockedNotice?.message ??
              'هذا الحساب غير مؤهل للوصول إلى النظام في الوقت الحالي.'}
          </p>
          {formattedLockTime && (
            <>
              <p className="lockout-timer">
                ينتهي القفل الأمني المؤقت في: <strong>{formattedLockTime}</strong>
              </p>
              <div className="support-help-box">
                للمساعدة الفورية أو فك القفل قبل انتهاء المدة، تواصل مع مدير
                المطعم أو استخدم خيار{' '}
                <AppLink to="/forgot-password">
                  <strong>استعادة كلمة المرور</strong>
                </AppLink>
                .
              </div>
            </>
          )}
          <div className="form-actions">
            <AppLink to="/login" className="btn btn-primary">
              العودة إلى تسجيل الدخول
            </AppLink>
            {user && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => void logout()}
              >
                تسجيل الخروج
              </button>
            )}
          </div>
        </div>
      </section>
    )
  }

  if (!user) {
    return null
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    const allowedLabels = allowedRoles.map((r) => ROLE_LABELS_AR[r]).join('، ')
    return (
      <section className="auth-shell">
        <div className="auth-card alert-card-warning">
          <span className="role-pill pill-warning">خطأ صلاحيات — 403</span>
          <h2>غير مصرّح لك بالوصول إلى هذه المساحة</h2>
          <p>
            دورك الحالي المُعتمد من الخادم هو{' '}
            <strong>{ROLE_LABELS_AR[user.role]}</strong>، بينما تتطلب هذه الصفحة أحد
            الأدوار التالية: <strong>{allowedLabels}</strong>.
          </p>
          <div className="form-actions">
            <AppLink to={ROLE_HOME_PATH[user.role]} className="btn btn-primary">
              الانتقال إلى مساحتك المخصصة
            </AppLink>
            <AppLink to="/profile" className="btn btn-outline">
              عرض الملف الشخصي
            </AppLink>
          </div>
        </div>
      </section>
    )
  }

  return <>{children}</>
}
