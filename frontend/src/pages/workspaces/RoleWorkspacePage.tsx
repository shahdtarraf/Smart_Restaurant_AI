import { useEffect, useState } from 'react'
import AppLink from '../../router/AppLink'
import { ApiError } from '../../services/api'
import {
  fetchCustomersApi,
  fetchWorkspaceAccessApi,
} from '../../services/authService'
import {
  ACCOUNT_STATUS_LABELS_AR,
  type UserDetail,
  type WorkspaceAccessResponse,
} from '../../types/auth'

export interface RoleWorkspacePageProps {
  endpoint:
    | 'customer'
    | 'front-desk'
    | 'kitchen'
    | 'inventory'
    | 'management'
    | 'executive'
  headingAr: string
  descriptionAr: string
  showCustomerDirectory?: boolean
}

export default function RoleWorkspacePage({
  endpoint,
  headingAr,
  descriptionAr,
  showCustomerDirectory = false,
}: RoleWorkspacePageProps) {
  const [accessData, setAccessData] = useState<WorkspaceAccessResponse | null>(null)
  const [customers, setCustomers] = useState<UserDetail[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const verifyBackendAuthorization = async () => {
      try {
        const verified = await fetchWorkspaceAccessApi(endpoint)
        if (cancelled) return
        setAccessData(verified)
        setErrorMessage(null)

        if (showCustomerDirectory) {
          const customerList = await fetchCustomersApi()
          if (!cancelled) {
            setCustomers(customerList)
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(
            err instanceof ApiError
              ? err.message
              : 'تعذّر التحقق من صلاحية الوصول عبر الخادم الخلفي',
          )
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void verifyBackendAuthorization()
    return () => {
      cancelled = true
    }
  }, [endpoint, showCustomerDirectory])

  return (
    <div className="workspace-container" dir="rtl">
      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h1>{headingAr}</h1>
            <p className="muted-text" style={{ marginBottom: 0 }}>
              {descriptionAr}
            </p>
          </div>
          {accessData && (
            <span className="role-pill pill-success">
              مصادق عبر الخادم: {accessData.verifiedRoleLabelAr}
            </span>
          )}
        </div>

        {isLoading && <p className="muted-text">جارٍ التحقق من تفويض الدور في NestJS…</p>}

        {errorMessage && (
          <div className="alert-banner alert-error" role="alert">
            {errorMessage}
          </div>
        )}

        {accessData && (
          <div>
            <p style={{ marginTop: 0 }}>
              تم التحقق من رمز JWT وصلاحيات الدور (RBAC Guard) بنجاح للمساحة{' '}
              <code>{accessData.workspace}</code>.
            </p>
            <ul className="capabilities-list">
              {accessData.capabilities.map((capability) => (
                <li key={capability} className="capability-chip">
                  {capability}
                </li>
              ))}
            </ul>
            <div className="form-actions" style={{ marginTop: '1rem' }}>
              {accessData.verifiedRole === 'customer' && (
                <>
                  <AppLink to="/orders/new" className="btn btn-primary">
                    إنشاء طلب جديد / السلة
                  </AppLink>
                  <AppLink to="/orders" className="btn btn-outline">
                    طلباتي ومتابعة التحضير
                  </AppLink>
                  <AppLink to="/reservations" className="btn btn-outline">
                    حجوزات الطاولات
                  </AppLink>
                  <AppLink to="/billing" className="btn btn-outline">
                    فواتيري ومدفوعاتي
                  </AppLink>
                  <AppLink to="/menu" className="btn btn-outline">
                    تصفح قائمة الطعام المتاحة
                  </AppLink>
                </>
              )}
              {accessData.verifiedRole === 'receptionist' && (
                <>
                  <AppLink to="/orders/new" className="btn btn-primary">
                    نقطة البيع وإنشاء طلب (POS)
                  </AppLink>
                  <AppLink to="/orders" className="btn btn-outline">
                    إدارة ومتابعة الطلبات
                  </AppLink>
                  <AppLink to="/tables" className="btn btn-outline">
                    خريطة الطاولات والصالة
                  </AppLink>
                  <AppLink to="/reservations" className="btn btn-outline">
                    إدارة الحجوزات والتقويم
                  </AppLink>
                  <AppLink to="/waitlist" className="btn btn-outline">
                    قائمة الانتظار (Waitlist)
                  </AppLink>
                  <AppLink to="/billing" className="btn btn-outline">
                    الفواتير والمدفوعات
                  </AppLink>
                  <AppLink to="/menu/items" className="btn btn-outline">
                    فتح سجل الأصناف المتاحة
                  </AppLink>
                </>
              )}
              {accessData.verifiedRole === 'kitchen_staff' && (
                <>
                  <AppLink to="/kds" className="btn btn-primary">
                    فتح شاشة المطبخ الحية (KDS)
                  </AppLink>
                  <AppLink to="/inventory/stock" className="btn btn-outline">
                    التوفر التشغيلي للمخزون وبلاغات النقص
                  </AppLink>
                  <AppLink to="/menu/items" className="btn btn-outline">
                    فتح سجل الأصناف والوصفات التشغيلية
                  </AppLink>
                </>
              )}
              {accessData.verifiedRole === 'inventory_officer' && (
                <>
                  <AppLink to="/inventory" className="btn btn-primary">
                    فتح لوحة قيادة المخزون والمستودع
                  </AppLink>
                  <AppLink to="/menu/ingredients" className="btn btn-outline">
                    فتح دليل المواد الأولية والمكونات
                  </AppLink>
                </>
              )}
              {(accessData.verifiedRole === 'manager' ||
                accessData.verifiedRole === 'owner') && (
                <>
                  <AppLink to="/orders" className="btn btn-primary">
                    إدارة الطلبات ونقطة البيع
                  </AppLink>
                  <AppLink to="/kds" className="btn btn-outline">
                    شاشة المطبخ الحية (KDS)
                  </AppLink>
                  <AppLink to="/tables" className="btn btn-outline">
                    الطاولات والحجوزات والانتظار
                  </AppLink>
                  <AppLink to="/billing" className="btn btn-outline">
                    الفواتير والمدفوعات والتقارير
                  </AppLink>
                  <AppLink to="/inventory" className="btn btn-outline">
                    لوحة إدارة المخزون والمستودع
                  </AppLink>
                  <AppLink to="/menu/manage" className="btn btn-outline">
                    لوحة إدارة القائمة والوصفات (BOM)
                  </AppLink>
                  <AppLink to="/admin/users" className="btn btn-outline">
                    إدارة المستخدمين والموظفين والأدوار
                  </AppLink>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {showCustomerDirectory && !errorMessage && !isLoading && (
        <section className="surface-card">
          <div className="surface-header">
            <h2>دليل الزبائن المسجلين ({customers.length})</h2>
            <span className="role-pill pill-neutral">
              صلاحية القراءة: الاستقبال والإدارة فقط
            </span>
          </div>
          <div className="data-table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>البريد الإلكتروني</th>
                  <th>الجوال</th>
                  <th>منطقة الجلوس</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {customers.length === 0 ? (
                  <tr>
                    <td colSpan={5}>لا يوجد زبائن مسجلون حالياً.</td>
                  </tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.id}>
                      <td>{c.fullName}</td>
                      <td className="ltr-input">{c.email}</td>
                      <td className="ltr-input">{c.phone ?? '—'}</td>
                      <td>
                        {c.customerProfile?.defaultSeatingZone === 'outdoor'
                          ? 'خارجية'
                          : 'داخلية'}
                      </td>
                      <td>{ACCOUNT_STATUS_LABELS_AR[c.accountStatus]}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
