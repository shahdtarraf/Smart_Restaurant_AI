import { useEffect, useState, type FormEvent } from 'react'
import { UtensilsCrossed } from 'lucide-react'
import { resolvePasswordRecoveryTokenFromUrl } from '../../lib/supabase'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { resetPasswordApi } from '../../services/authService'

export default function ResetPasswordPage() {
  const [recoveryToken, setRecoveryToken] = useState('')
  const [detectedFromUrl, setDetectedFromUrl] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void resolvePasswordRecoveryTokenFromUrl().then((token) => {
      if (active && token) {
        setRecoveryToken(token)
        setDetectedFromUrl(true)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setErrorMessage(null)
    setSuccessMessage(null)

    if (!recoveryToken.trim()) {
      setErrorMessage(
        'رمز استعادة كلمة المرور مفقود؛ افتح الرابط المرسل إلى بريدك الإلكتروني أو الصق رمز الاستعادة.',
      )
      return
    }

    if (newPassword.length < 8 || !/(?=.*[A-Za-z])(?=.*\d)/.test(newPassword)) {
      setErrorMessage(
        'يجب أن تتكون كلمة المرور الجديدة من 8 محارف على الأقل وتحتوي على حرف ورقم',
      )
      return
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('كلمتا المرور غير متطابقتين')
      return
    }

    setIsSubmitting(true)
    try {
      const response = await resetPasswordApi({
        accessToken: recoveryToken.trim(),
        newPassword,
      })
      setSuccessMessage(response.message)
      setNewPassword('')
      setConfirmPassword('')
      setRecoveryToken('')
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('تعذّر تحديث كلمة المرور، يرجى طلب رابط استعادة جديد')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="auth-shell" dir="rtl">
      <div className="auth-card">
        <div className="auth-card-brand">
          <span className="brand-emblem">
            <UtensilsCrossed size={20} strokeWidth={2} aria-hidden="true" />
          </span>
          <div>
            <div className="brand-name-ar">مطعم الذكاء المتكامل</div>
            <div className="brand-name-en">Smart Restaurant AI</div>
          </div>
        </div>

        <h1>تعيين كلمة مرور جديدة</h1>
        <p className="muted-text">
          أدخل كلمة المرور الجديدة لإتمام استعادة حسابك وفك أي قفل مؤقت ناتج عن محاولات سابقة.
        </p>

        {detectedFromUrl && !successMessage && (
          <div className="alert-banner alert-success" role="status">
            تم التحقق من استلام رمز الاستعادة من رابط البريد الإلكتروني وتأمينه.
          </div>
        )}

        {errorMessage && (
          <div className="alert-banner alert-error" role="alert">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="alert-banner alert-success" role="status">
            <div>{successMessage}</div>
            <div style={{ marginTop: '0.6rem' }}>
              <AppLink to="/login" className="btn btn-sm btn-primary">
                الانتقال إلى تسجيل الدخول
              </AppLink>
            </div>
          </div>
        )}

        {!successMessage && (
          <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
            {!detectedFromUrl && (
              <div className="field-group">
                <label htmlFor="reset-token">رمز الاستعادة (Recovery Access Token)</label>
                <input
                  id="reset-token"
                  type="text"
                  className="field-input ltr-input"
                  placeholder="يُملأ تلقائياً عند فتح رابط البريد الإلكتروني"
                  value={recoveryToken}
                  onChange={(e) => setRecoveryToken(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="field-group">
              <label htmlFor="reset-new-password">كلمة المرور الجديدة</label>
              <input
                id="reset-new-password"
                type="password"
                className="field-input ltr-input"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <span className="field-hint">8 محارف على الأقل (حروف وأرقام)</span>
            </div>

            <div className="field-group">
              <label htmlFor="reset-confirm-password">تأكيد كلمة المرور الجديدة</label>
              <input
                id="reset-confirm-password"
                type="password"
                className="field-input ltr-input"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className={`btn btn-primary btn-lg btn-block ${isSubmitting ? 'is-loading' : ''}`}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'جارٍ التحديث…' : 'حفظ كلمة المرور الجديدة'}
            </button>
          </form>
        )}

        <div className="auth-footer-links">
          <AppLink to="/forgot-password">طلب رابط استعادة جديد</AppLink>
          <AppLink to="/login">تسجيل الدخول</AppLink>
        </div>
      </div>
    </section>
  )
}
