import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { navigateTo, useLocationPath } from '../../router/navigation'
import { ApiError } from '../../services/api'
import { ROLE_HOME_PATH } from '../../types/auth'

export default function LoginPage() {
  const { user, login, blockedNotice, clearBlockedNotice } = useAuth()
  const { search } = useLocationPath()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [lockedUntilText, setLockedUntilText] = useState<string | null>(null)

  const redirectParam = new URLSearchParams(search).get('redirect')

  useEffect(() => {
    if (user && user.accountStatus === 'active') {
      const safeRedirect =
        redirectParam &&
        redirectParam.startsWith('/') &&
        !redirectParam.startsWith('//')
          ? redirectParam
          : ROLE_HOME_PATH[user.role]
      navigateTo(safeRedirect, { replace: true })
    }
  }, [user, redirectParam])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    clearBlockedNotice()
    setErrorMessage(null)
    setLockedUntilText(null)

    if (!email.trim() || !password) {
      setErrorMessage('يرجى إدخال البريد الإلكتروني وكلمة المرور')
      return
    }

    setIsSubmitting(true)
    try {
      const loggedInUser = await login({
        email: email.trim(),
        password,
      })
      const target =
        redirectParam &&
        redirectParam.startsWith('/') &&
        !redirectParam.startsWith('//')
          ? redirectParam
          : ROLE_HOME_PATH[loggedInUser.role]
      navigateTo(target, { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
        if (err.lockedUntil) {
          setLockedUntilText(new Date(err.lockedUntil).toLocaleString('ar-SA'))
        }
      } else {
        setErrorMessage('تعذّر الاتصال بخادم المصادقة، يرجى المحاولة مرة أخرى')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const activeError = errorMessage ?? blockedNotice?.message ?? null
  const activeLockTime =
    lockedUntilText ??
    (blockedNotice?.lockedUntil
      ? new Date(blockedNotice.lockedUntil).toLocaleString('ar-SA')
      : null)

  return (
    <section className="auth-shell" dir="rtl">
      <div className="auth-card">
        <div className="auth-card-brand">
          <span className="brand-emblem">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
              <path d="M7 2v20" />
              <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
            </svg>
          </span>
          <div>
            <div className="brand-name-ar">مطعم الذكاء المتكامل</div>
            <div className="brand-name-en">Smart Restaurant AI</div>
          </div>
        </div>

        <h1>تسجيل الدخول</h1>
        <p className="muted-text">
          أدخل بيانات حسابك للوصول إلى بوابة الزبون أو لوحة العمليات حسب دورك
          الوظيفي.
        </p>

        {activeError && (
          <div className="alert-banner alert-error" role="alert">
            <div>{activeError}</div>
            {activeLockTime && (
              <div style={{ marginTop: '0.45rem' }}>
                وقت انتهاء القفل المؤقت: <strong>{activeLockTime}</strong>
              </div>
            )}
          </div>
        )}

        {activeLockTime && (
          <div className="support-help-box" role="note">
            <strong>تم تفعيل الحماية المؤقتة بعد 5 محاولات دخول خاطئة:</strong>
            <div style={{ marginTop: '0.3rem' }}>
              يمكنك الانتظار حتى انتهاء مدة القفل، أو استخدام{' '}
              <AppLink to="/forgot-password">
                <strong>استعادة كلمة المرور</strong>
              </AppLink>
              ، أو التواصل مع إدارة المطعم لفك القفل الفوري.
            </div>
          </div>
        )}

        <form
          className="form-stack"
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
        >
          <div className="field-group">
            <label htmlFor="login-email">البريد الإلكتروني</label>
            <input
              id="login-email"
              type="email"
              className="field-input ltr-input"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="login-password">كلمة المرور</label>
            <div className="password-input-wrap">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                className="field-input ltr-input"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showPassword ? 'إخفاء' : 'إظهار'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'جارٍ التحقق من الهوية…' : 'دخول إلى النظام'}
          </button>
        </form>

        <div className="auth-footer-links">
          <AppLink to="/forgot-password">نسيت كلمة المرور؟</AppLink>
          <AppLink to="/register">ليس لديك حساب؟ سجّل كزبون جديد</AppLink>
        </div>
      </div>
    </section>
  )
}
