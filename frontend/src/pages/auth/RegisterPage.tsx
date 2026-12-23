import { useEffect, useState, type FormEvent } from 'react'
import { UtensilsCrossed } from 'lucide-react'
import { useAuth } from '../../context/useAuth'
import AppLink from '../../router/AppLink'
import { navigateTo } from '../../router/navigation'
import { ApiError } from '../../services/api'
import { ROLE_HOME_PATH, type TableZone } from '../../types/auth'

function splitCommaTags(raw: string): string[] {
  return raw
    .split(/[،,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export default function RegisterPage() {
  const { user, register } = useAuth()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [defaultSeatingZone, setDefaultSeatingZone] = useState<TableZone>('indoor')
  const [dietaryText, setDietaryText] = useState('')
  const [allergiesText, setAllergiesText] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (user && user.accountStatus === 'active') {
      navigateTo(ROLE_HOME_PATH[user.role], { replace: true })
    }
  }, [user])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setErrorMessage(null)

    if (fullName.trim().length < 2) {
      setErrorMessage('يرجى إدخال الاسم الكامل (حرفين على الأقل)')
      return
    }
    if (password.length < 8 || !/(?=.*[A-Za-z])(?=.*\d)/.test(password)) {
      setErrorMessage(
        'يجب أن تتكون كلمة المرور من 8 محارف على الأقل وتحتوي على حرف ورقم',
      )
      return
    }
    if (password !== confirmPassword) {
      setErrorMessage('كلمتا المرور غير متطابقتين')
      return
    }

    setIsSubmitting(true)
    try {
      const created = await register({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        password,
        preferredLanguage: 'ar',
        defaultSeatingZone,
        dietaryPreferences: splitCommaTags(dietaryText),
        allergies: splitCommaTags(allergiesText),
      })
      navigateTo(ROLE_HOME_PATH[created.role], { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('تعذّر إتمام التسجيل حالياً، يرجى المحاولة لاحقاً')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="auth-shell" dir="rtl">
      <div className="auth-card auth-card-wide">
        <div className="auth-card-brand">
          <span className="brand-emblem">
            <UtensilsCrossed size={20} strokeWidth={2} aria-hidden="true" />
          </span>
          <div>
            <div className="brand-name-ar">مطعم الذكاء المتكامل</div>
            <div className="brand-name-en">Smart Restaurant AI</div>
          </div>
        </div>

        <h1>إنشاء حساب زبون جديد</h1>
        <p className="muted-text">
          سجّل حسابك للاستفادة من الحجز الذكي، التوصيات المخصصة، وتتبع الطلبات لحظياً.
        </p>

        {errorMessage && (
          <div className="alert-banner alert-error" role="alert">
            {errorMessage}
          </div>
        )}

        <form className="form-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="reg-fullname">الاسم الكامل *</label>
              <input
                id="reg-fullname"
                type="text"
                className="field-input"
                placeholder="مثال: سارة الأحمد"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="reg-phone">رقم الجوال (اختياري)</label>
              <input
                id="reg-phone"
                type="tel"
                className="field-input ltr-input"
                placeholder="+963 9XX XXX XXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="reg-email">البريد الإلكتروني *</label>
            <input
              id="reg-email"
              type="email"
              className="field-input ltr-input"
              autoComplete="email"
              placeholder="customer@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="reg-password">كلمة المرور *</label>
              <input
                id="reg-password"
                type="password"
                className="field-input ltr-input"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <span className="field-hint">8 محارف على الأقل (حروف وأرقام)</span>
            </div>

            <div className="field-group">
              <label htmlFor="reg-confirm-password">تأكيد كلمة المرور *</label>
              <input
                id="reg-confirm-password"
                type="password"
                className="field-input ltr-input"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="reg-zone">منطقة الجلوس المفضلة</label>
            <select
              id="reg-zone"
              className="field-select"
              value={defaultSeatingZone}
              onChange={(e) => setDefaultSeatingZone(e.target.value as TableZone)}
            >
              <option value="indoor">صالة داخلية (Indoor)</option>
              <option value="outdoor">شرفة خارجية (Outdoor)</option>
            </select>
          </div>

          <div className="form-grid-2">
            <div className="field-group">
              <label htmlFor="reg-dietary">التفضيلات الغذائية (مفصولة بفاصلة)</label>
              <input
                id="reg-dietary"
                type="text"
                className="field-input"
                placeholder="مثال: مشاوي، قليل الدسم"
                value={dietaryText}
                onChange={(e) => setDietaryText(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="reg-allergies">الحساسية الغذائية (مفصولة بفاصلة)</label>
              <input
                id="reg-allergies"
                type="text"
                className="field-input"
                placeholder="مثال: مكسرات، غلوتين"
                value={allergiesText}
                onChange={(e) => setAllergiesText(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            className={`btn btn-primary btn-lg btn-block ${isSubmitting ? 'is-loading' : ''}`}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'جارٍ إنشاء الحساب…' : 'إنشاء الحساب وتسجيل الدخول'}
          </button>
        </form>

        <div className="auth-footer-links">
          <AppLink to="/login">لديك حساب بالفعل؟ سجّل الدخول</AppLink>
        </div>
      </div>
    </section>
  )
}
