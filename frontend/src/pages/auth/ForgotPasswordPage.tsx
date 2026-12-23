import { useState, type FormEvent } from 'react'
import { UtensilsCrossed } from 'lucide-react'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import { forgotPasswordApi } from '../../services/authService'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setErrorMessage(null)
    setSuccessMessage(null)

    if (!email.trim()) {
      setErrorMessage('يرجى إدخال البريد الإلكتروني المسجل')
      return
    }

    setIsSubmitting(true)
    try {
      const response = await forgotPasswordApi(email.trim())
      setSuccessMessage(response.message)
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('تعذّر إرسال طلب الاستعادة حالياً')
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

        <h1>استعادة كلمة المرور</h1>
        <p className="muted-text">
          أدخل بريدك الإلكتروني المسجل وسنرسل لك رابطاً آمناً لإعادة تعيين كلمة المرور.
        </p>

        {errorMessage && (
          <div className="alert-banner alert-error" role="alert">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="alert-banner alert-success" role="status">
            {successMessage}
          </div>
        )}

        <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="field-group">
            <label htmlFor="forgot-email">البريد الإلكتروني</label>
            <input
              id="forgot-email"
              type="email"
              className="field-input ltr-input"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <button
            type="submit"
            className={`btn btn-primary btn-lg btn-block ${isSubmitting ? 'is-loading' : ''}`}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'جارٍ الإرسال…' : 'إرسال رابط الاستعادة'}
          </button>
        </form>

        <div className="auth-footer-links">
          <AppLink to="/login">العودة إلى تسجيل الدخول</AppLink>
          <AppLink to="/reset-password">لديك رمز استعادة؟ أعد التعيين هنا</AppLink>
        </div>
      </div>
    </section>
  )
}
