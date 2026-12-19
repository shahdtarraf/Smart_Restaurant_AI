import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { navigateTo, useLocationPath } from '../router/navigation'
import { ROLE_HOME_PATH, ROLE_LABELS_AR, type UserRole } from '../types/auth'

interface NavItem {
  to: string
  label: string
  roles: UserRole[]
}

const PROTECTED_NAV_ITEMS: NavItem[] = [
  {
    to: '/workspace/customer',
    label: 'بوابة الزبون',
    roles: ['customer'],
  },
  {
    to: '/menu',
    label: 'قائمة الطعام',
    roles: ['customer'],
  },
  {
    to: '/orders/new',
    label: 'طلب جديد / السلة',
    roles: ['customer', 'receptionist'],
  },
  {
    to: '/orders',
    label: 'الطلبات',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/tables',
    label: 'الطاولات والخريطة',
    roles: ['receptionist', 'manager', 'owner'],
  },
  {
    to: '/reservations',
    label: 'الحجوزات',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/waitlist',
    label: 'قائمة الانتظار',
    roles: ['receptionist', 'manager', 'owner'],
  },
  {
    to: '/billing',
    label: 'الفواتير والدفع',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/kds',
    label: 'شاشة المطبخ (KDS)',
    roles: ['kitchen_staff', 'manager', 'owner'],
  },
  {
    to: '/workspace/reception',
    label: 'الاستقبال والصالة',
    roles: ['receptionist', 'manager', 'owner'],
  },
  {
    to: '/workspace/kitchen',
    label: 'مساحة المطبخ',
    roles: ['kitchen_staff'],
  },
  {
    to: '/inventory/stock',
    label: 'توفر المكونات والبلاغات',
    roles: ['kitchen_staff'],
  },
  {
    to: '/inventory',
    label: 'إدارة المخزون والمستودع',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/menu/items',
    label: 'الأصناف والوصفات',
    roles: ['receptionist', 'kitchen_staff'],
  },
  {
    to: '/menu/ingredients',
    label: 'دليل المكونات',
    roles: ['inventory_officer'],
  },
  {
    to: '/menu/manage',
    label: 'إدارة القائمة والوصفات',
    roles: ['manager', 'owner'],
  },
  {
    to: '/workspace/management',
    label: 'إدارة التشغيل',
    roles: ['manager', 'owner'],
  },
  {
    to: '/workspace/owner',
    label: 'حوكمة المالك',
    roles: ['owner'],
  },
  {
    to: '/admin/users',
    label: 'إدارة المستخدمين والأدوار',
    roles: ['manager', 'owner'],
  },
]

export default function AppNavbar() {
  const { user, logout } = useAuth()
  const { pathname } = useLocationPath()

  const handleLogout = async () => {
    await logout()
    navigateTo('/login', { replace: true })
  }

  return (
    <header className="top-navbar" dir="rtl">
      <div className="top-navbar-inner">
        <div className="brand-group">
          <AppLink
            to={user ? ROLE_HOME_PATH[user.role] : '/login'}
            className="brand-title"
          >
            مطعم الذكاء المتكامل
          </AppLink>
          <span className="brand-tag">Smart Restaurant AI</span>
        </div>

        <nav className="nav-links" aria-label="التنقل الرئيسي">
          {user ? (
            <>
              {PROTECTED_NAV_ITEMS.filter((item) =>
                item.roles.includes(user.role),
              ).map((item) => (
                <AppLink
                  key={item.to}
                  to={item.to}
                  className={`nav-link ${
                    pathname === item.to ||
                    (item.to === '/inventory' &&
                      pathname.startsWith('/inventory')) ||
                    (item.to === '/orders' &&
                      pathname.startsWith('/orders') &&
                      pathname !== '/orders/new') ||
                    (item.to === '/reservations' &&
                      pathname.startsWith('/reservations')) ||
                    (item.to === '/billing' && pathname.startsWith('/billing'))
                      ? 'active'
                      : ''
                  }`}
                >
                  {item.label}
                </AppLink>
              ))}
              <AppLink
                to="/profile"
                className={`nav-link ${pathname === '/profile' ? 'active' : ''}`}
              >
                ملفي الشخصي
              </AppLink>
            </>
          ) : (
            <>
              <AppLink
                to="/menu"
                className={`nav-link ${pathname === '/menu' ? 'active' : ''}`}
              >
                قائمة الطعام
              </AppLink>
              <AppLink
                to="/login"
                className={`nav-link ${pathname === '/login' ? 'active' : ''}`}
              >
                تسجيل الدخول
              </AppLink>
              <AppLink
                to="/register"
                className={`nav-link ${pathname === '/register' ? 'active' : ''}`}
              >
                إنشاء حساب زبون
              </AppLink>
            </>
          )}
          <AppLink
            to="/health"
            className={`nav-link ${pathname === '/health' ? 'active' : ''}`}
          >
            صحة النظام
          </AppLink>
        </nav>

        {user && (
          <div className="user-session-chip">
            <div className="user-chip-meta">
              <span className="user-chip-name">{user.fullName}</span>
              <span className="role-pill pill-brand">
                {ROLE_LABELS_AR[user.role]}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-danger-outline"
              onClick={() => void handleLogout()}
            >
              خروج
            </button>
          </div>
        )}
      </div>
    </header>
  )
}
