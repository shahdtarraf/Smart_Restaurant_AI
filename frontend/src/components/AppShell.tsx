import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../context/useAuth'
import { useDomainRealtime } from '../hooks/useDomainRealtime'
import AppLink from '../router/AppLink'
import { navigateTo, useLocationPath } from '../router/navigation'
import { getSharedCartCount } from '../services/cartStorage'
import { notificationsApi } from '../services/phase8Service'
import { ROLE_HOME_PATH, ROLE_LABELS_AR, type UserRole } from '../types/auth'

interface SidebarItem {
  to: string
  label: string
  roles: UserRole[]
  icon: IconKey
  matchPrefix?: string
  excludePrefix?: string
  showUnreadBadge?: boolean
  showCartBadge?: boolean
}

interface SidebarGroup {
  id: string
  title: string
  items: SidebarItem[]
}

type IconKey =
  | 'dashboard'
  | 'menu'
  | 'cart'
  | 'orders'
  | 'kitchen'
  | 'tables'
  | 'calendar'
  | 'waitlist'
  | 'billing'
  | 'inventory'
  | 'analytics'
  | 'ai'
  | 'automation'
  | 'staff'
  | 'reports'
  | 'users'
  | 'bell'
  | 'health'
  | 'reception'

function NavIcon({ name }: { name: IconKey }) {
  const common = {
    width: 19,
    height: 19,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (name) {
    case 'dashboard':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="8" height="8" rx="2" />
          <rect x="13" y="3" width="8" height="5" rx="2" />
          <rect x="13" y="10" width="8" height="11" rx="2" />
          <rect x="3" y="13" width="8" height="8" rx="2" />
        </svg>
      )
    case 'menu':
      return (
        <svg {...common}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <line x1="8" y1="7" x2="16" y2="7" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
      )
    case 'cart':
      return (
        <svg {...common}>
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6" />
        </svg>
      )
    case 'orders':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      )
    case 'kitchen':
      return (
        <svg {...common}>
          <path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 1.05-1.54 5 5 0 0 1 7.08 0A5.11 5.11 0 0 1 16.59 6 4 4 0 0 1 18 13.87V21H6Z" />
          <line x1="6" y1="17" x2="18" y2="17" />
        </svg>
      )
    case 'tables':
      return (
        <svg {...common}>
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <line x1="6" y1="12" x2="6" y2="20" />
          <line x1="18" y1="12" x2="18" y2="20" />
          <line x1="12" y1="12" x2="12" y2="20" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      )
    case 'waitlist':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 15" />
        </svg>
      )
    case 'billing':
      return (
        <svg {...common}>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      )
    case 'inventory':
      return (
        <svg {...common}>
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      )
    case 'analytics':
      return (
        <svg {...common}>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      )
    case 'ai':
      return (
        <svg {...common}>
          <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2z" />
        </svg>
      )
    case 'automation':
      return (
        <svg {...common}>
          <polyline points="16 3 21 3 21 8" />
          <line x1="4" y1="20" x2="21" y2="3" />
          <polyline points="21 16 21 21 16 21" />
          <line x1="15" y1="15" x2="21" y2="21" />
          <line x1="4" y1="4" x2="9" y2="9" />
        </svg>
      )
    case 'staff':
      return (
        <svg {...common}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      )
    case 'reports':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M9 15l2 2 4-4" />
        </svg>
      )
    case 'users':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 4-6 8-6s8 2 8 6" />
        </svg>
      )
    case 'bell':
      return (
        <svg {...common}>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      )
    case 'health':
      return (
        <svg {...common}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      )
    case 'reception':
      return (
        <svg {...common}>
          <path d="M2 18h20" />
          <path d="M4 18a8 8 0 0 1 16 0" />
          <line x1="12" y1="6" x2="12" y2="10" />
          <line x1="9" y1="6" x2="15" y2="6" />
        </svg>
      )
  }
}

function BrandEmblem({ sidebar = false }: { sidebar?: boolean }) {
  return (
    <span className={`brand-emblem ${sidebar ? 'brand-emblem--sidebar' : ''}`}>
      <svg
        width="22"
        height="22"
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
  )
}

const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    id: 'overview',
    title: 'لوحة القيادة',
    items: [
      {
        to: '/workspace/owner',
        label: 'لوحة المالك التنفيذية',
        roles: ['owner'],
        icon: 'dashboard',
      },
      {
        to: '/workspace/management',
        label: 'لوحة مدير التشغيل',
        roles: ['manager', 'owner'],
        icon: 'dashboard',
      },
      {
        to: '/workspace/customer',
        label: 'بوابة الزبون',
        roles: ['customer'],
        icon: 'dashboard',
      },
      {
        to: '/workspace/reception',
        label: 'لوحة الاستقبال والصالة',
        roles: ['receptionist'],
        icon: 'reception',
      },
      {
        to: '/workspace/kitchen',
        label: 'لوحة عمليات المطبخ',
        roles: ['kitchen_staff'],
        icon: 'kitchen',
      },
      {
        to: '/inventory',
        label: 'لوحة المخزون والمستودع',
        roles: ['inventory_officer'],
        icon: 'inventory',
      },
    ],
  },
  {
    id: 'operations',
    title: 'العمليات والخدمة',
    items: [
      {
        to: '/menu',
        label: 'قائمة الطعام',
        roles: ['customer'],
        icon: 'menu',
      },
      {
        to: '/orders/new',
        label: 'طلب جديد / السلة',
        roles: ['customer', 'receptionist'],
        icon: 'cart',
        showCartBadge: true,
      },
      {
        to: '/orders',
        label: 'الطلبات والتتبع',
        roles: ['customer', 'receptionist', 'manager', 'owner'],
        icon: 'orders',
        matchPrefix: '/orders',
        excludePrefix: '/orders/new',
      },
      {
        to: '/kds',
        label: 'شاشة المطبخ (KDS)',
        roles: ['kitchen_staff', 'manager', 'owner'],
        icon: 'kitchen',
      },
      {
        to: '/tables',
        label: 'خريطة الطاولات',
        roles: ['receptionist', 'manager', 'owner'],
        icon: 'tables',
      },
      {
        to: '/reservations',
        label: 'الحجوزات والتقويم',
        roles: ['customer', 'receptionist', 'manager', 'owner'],
        icon: 'calendar',
        matchPrefix: '/reservations',
      },
      {
        to: '/waitlist',
        label: 'قائمة الانتظار',
        roles: ['receptionist', 'manager', 'owner'],
        icon: 'waitlist',
      },
      {
        to: '/billing',
        label: 'الفواتير والمدفوعات',
        roles: ['customer', 'receptionist', 'manager', 'owner'],
        icon: 'billing',
        matchPrefix: '/billing',
      },
    ],
  },
  {
    id: 'catalog_inventory',
    title: 'القائمة والمستودع',
    items: [
      {
        to: '/menu/manage',
        label: 'إدارة القائمة والوصفات',
        roles: ['manager', 'owner'],
        icon: 'menu',
        matchPrefix: '/menu',
      },
      {
        to: '/menu/items',
        label: 'الأصناف والوصفات',
        roles: ['receptionist', 'kitchen_staff'],
        icon: 'menu',
      },
      {
        to: '/menu/ingredients',
        label: 'دليل المواد والمكونات',
        roles: ['inventory_officer'],
        icon: 'menu',
      },
      {
        to: '/inventory',
        label: 'إدارة المخزون والمستودع',
        roles: ['manager', 'owner'],
        icon: 'inventory',
        matchPrefix: '/inventory',
      },
      {
        to: '/inventory/stock',
        label: 'أرصدة المكونات والبلاغات',
        roles: ['kitchen_staff', 'inventory_officer'],
        icon: 'inventory',
      },
      {
        to: '/inventory/alerts',
        label: 'تنبيهات المخزون والمشتريات',
        roles: ['inventory_officer'],
        icon: 'bell',
      },
    ],
  },
  {
    id: 'intelligence',
    title: 'الذكاء والتحليلات',
    items: [
      {
        to: '/analytics',
        label: 'التحليلات والتنبؤ',
        roles: ['manager', 'owner'],
        icon: 'analytics',
      },
      {
        to: '/ai-assistant',
        label: 'المساعد الذكي (AI)',
        roles: ['manager', 'owner'],
        icon: 'ai',
      },
      {
        to: '/reports',
        label: 'التقارير المتقدمة',
        roles: ['inventory_officer', 'manager', 'owner'],
        icon: 'reports',
      },
      {
        to: '/automation',
        label: 'أتمتة العمليات (n8n)',
        roles: ['manager', 'owner'],
        icon: 'automation',
      },
    ],
  },
  {
    id: 'team_system',
    title: 'الفريق والتنبيهات',
    items: [
      {
        to: '/staff',
        label: 'جدولة الموظفين الذكية',
        roles: ['manager', 'owner'],
        icon: 'staff',
        matchPrefix: '/staff',
      },
      {
        to: '/staff/my-schedule',
        label: 'جدول وردياتي',
        roles: ['receptionist', 'kitchen_staff', 'inventory_officer'],
        icon: 'staff',
      },
      {
        to: '/admin/users',
        label: 'المستخدمون والأدوار',
        roles: ['manager', 'owner'],
        icon: 'users',
      },
      {
        to: '/notifications',
        label: 'مركز الإشعارات',
        roles: [
          'customer',
          'receptionist',
          'kitchen_staff',
          'inventory_officer',
          'manager',
          'owner',
        ],
        icon: 'bell',
        showUnreadBadge: true,
      },
      {
        to: '/health',
        label: 'تشخيص صحة النظام',
        roles: ['manager', 'owner'],
        icon: 'health',
      },
    ],
  },
]

function resolvePageTitle(pathname: string): string {
  if (pathname.startsWith('/workspace/owner')) return 'لوحة المالك التنفيذية'
  if (pathname.startsWith('/workspace/management')) return 'لوحة مدير التشغيل'
  if (pathname.startsWith('/workspace/customer')) return 'بوابة الزبون الذكية'
  if (pathname.startsWith('/workspace/reception')) return 'لوحة الاستقبال والصالة'
  if (pathname.startsWith('/workspace/kitchen')) return 'لوحة عمليات المطبخ'
  if (pathname.startsWith('/workspace/inventory')) return 'لوحة المخزون والمستودع'
  if (pathname === '/menu') return 'قائمة الطعام والمشروبات'
  if (pathname.startsWith('/menu')) return 'إدارة القائمة والوصفات'
  if (pathname === '/orders/new') return 'نقطة البيع وسلة الطلب'
  if (pathname.startsWith('/orders')) return 'إدارة وتتبع الطلبات'
  if (pathname === '/kds') return 'شاشة عرض المطبخ الحية (KDS)'
  if (pathname.startsWith('/inventory')) return 'إدارة المخزون والمستودع'
  if (pathname === '/tables') return 'خريطة الطاولات والصالة'
  if (pathname.startsWith('/reservations')) return 'إدارة الحجوزات والتقويم'
  if (pathname.startsWith('/waitlist')) return 'قائمة الانتظار الذكية'
  if (pathname.startsWith('/billing')) return 'الفواتير والمدفوعات'
  if (pathname === '/analytics') return 'التحليلات والتنبؤ الإحصائي'
  if (pathname === '/ai-assistant') return 'المساعد الذكي للمالك والمدير'
  if (pathname === '/automation') return 'محرك الأتمتة (n8n)'
  if (pathname === '/staff/my-schedule') return 'جدول وردياتي'
  if (pathname.startsWith('/staff')) return 'جدولة الموظفين الذكية'
  if (pathname === '/reports') return 'التقارير المتقدمة والتصدير'
  if (pathname === '/notifications') return 'مركز الإشعارات الذكي'
  if (pathname === '/admin/users') return 'إدارة المستخدمين والأدوار'
  if (pathname === '/profile') return 'الملف الشخصي وتفضيلات الحساب'
  if (pathname === '/health') return 'التشخيص التقني لصحة الخدمات'
  return 'مطعم الذكاء المتكامل'
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const { pathname } = useLocationPath()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null)
  const [userMenuOpenPath, setUserMenuOpenPath] = useState<string | null>(null)
  const [unreadCount, setUnreadCount] = useState(0)
  const [cartCount, setCartCount] = useState(() => getSharedCartCount())
  const [notifTick, setNotifTick] = useState(0)
  const userMenuRef = useRef<HTMLDivElement | null>(null)

  const mobileOpen = mobileOpenPath === pathname
  const userMenuOpen = userMenuOpenPath === pathname
  const isAuthenticated = Boolean(user && user.accountStatus === 'active')

  const triggerNotifRefresh = useCallback(() => {
    setNotifTick((t) => t + 1)
  }, [])

  useEffect(() => {
    const syncCart = () => setCartCount(getSharedCartCount())
    window.addEventListener('smart-restaurant:cart-updated', syncCart)
    window.addEventListener('storage', syncCart)
    return () => {
      window.removeEventListener('smart-restaurant:cart-updated', syncCart)
      window.removeEventListener('storage', syncCart)
    }
  }, [])

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpenPath(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!isAuthenticated) {
      return () => {
        cancelled = true
      }
    }
    void notificationsApi
      .getUnreadCount()
      .then((res) => {
        if (!cancelled) setUnreadCount(res.unreadCount)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, pathname, notifTick])

  useDomainRealtime({
    channelName: user ? `user-notifications:${user.id}` : 'noop',
    enabled: isAuthenticated,
    onAuthoritativeRefresh: triggerNotifRefresh,
    fallbackPollMs: 45_000,
  })

  const visibleGroups = useMemo(() => {
    if (!user) return []
    return SIDEBAR_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(user.role)),
    })).filter((g) => g.items.length > 0)
  }, [user])

  const handleLogout = async () => {
    setUserMenuOpenPath(null)
    await logout()
    navigateTo('/login', { replace: true })
  }

  const isItemActive = (item: SidebarItem): boolean => {
    if (pathname === item.to) return true
    if (item.excludePrefix && pathname === item.excludePrefix) return false
    if (item.matchPrefix && pathname.startsWith(item.matchPrefix)) return true
    return false
  }

  // واجهة الزوار (غير مسجلي الدخول) — نظيفة ومرحّبة بدون أي روابط تشخيص تقنية
  if (!isAuthenticated || !user) {
    return (
      <div className="app-shell app-shell--guest" dir="rtl">
        <header className="guest-header">
          <div className="guest-header-inner">
            <AppLink to="/menu" className="brand-mark">
              <BrandEmblem />
              <span className="brand-copy">
                <span className="brand-name-ar">مطعم الذكاء المتكامل</span>
                <span className="brand-name-en">Smart Restaurant AI</span>
              </span>
            </AppLink>

            <nav className="inline-actions" aria-label="التنقل العام">
              <AppLink
                to="/menu"
                className={`btn btn-sm ${
                  pathname === '/menu' ? 'btn-secondary' : 'btn-ghost'
                }`}
              >
                قائمة الطعام
              </AppLink>
              <AppLink
                to="/login"
                className={`btn btn-sm ${
                  pathname === '/login' ? 'btn-secondary' : 'btn-ghost'
                }`}
              >
                تسجيل الدخول
              </AppLink>
              <AppLink to="/register" className="btn btn-sm btn-primary">
                إنشاء حساب زبون
              </AppLink>
            </nav>
          </div>
        </header>

        <main className="app-main">{children}</main>
      </div>
    )
  }

  const initials = user.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase()

  return (
    <div className="app-shell" dir="rtl">
      <div
        className={`sidebar-backdrop ${mobileOpen ? 'open' : ''}`}
        onClick={() => setMobileOpenPath(null)}
        aria-hidden="true"
      />

      <aside
        className={`sidebar ${sidebarCollapsed ? 'sidebar--collapsed' : ''} ${
          mobileOpen ? 'sidebar--mobile-open' : ''
        }`}
        aria-label="القائمة الجانبية الرئيسية"
      >
        <div className="sidebar-header">
          <AppLink to={ROLE_HOME_PATH[user.role]} className="brand-mark">
            <BrandEmblem sidebar />
            {!sidebarCollapsed && (
              <span className="brand-copy">
                <span className="brand-name-ar">مطعم الذكاء</span>
                <span className="brand-name-en">Smart Restaurant AI</span>
              </span>
            )}
          </AppLink>

          <button
            type="button"
            className="sidebar-toggle-btn sidebar-toggle-btn--desktop"
            aria-label={sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
            title={sidebarCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
            onClick={() => setSidebarCollapsed((c) => !c)}
          >
            {sidebarCollapsed ? '«' : '»'}
          </button>
        </div>

        <nav className="sidebar-nav">
          {visibleGroups.map((group) => (
            <div key={group.id}>
              <div className="sidebar-group-title">{group.title}</div>
              <div className="sidebar-group-list">
                {group.items.map((item) => {
                  const active = isItemActive(item)
                  return (
                    <AppLink
                      key={item.to}
                      to={item.to}
                      className={`sidebar-link ${active ? 'active' : ''}`}
                      title={sidebarCollapsed ? item.label : undefined}
                    >
                      <span className="sidebar-icon">
                        <NavIcon name={item.icon} />
                      </span>
                      <span className="sidebar-label">{item.label}</span>
                      {item.showUnreadBadge && unreadCount > 0 && (
                        <span className="sidebar-badge">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                      {item.showCartBadge && cartCount > 0 && (
                        <span className="sidebar-badge">{cartCount}</span>
                      )}
                    </AppLink>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <AppLink
            to="/profile"
            className="sidebar-user-card"
            style={{ textDecoration: 'none' }}
          >
            <span className="user-avatar" aria-hidden="true">
              {initials || 'U'}
            </span>
            <span className="sidebar-user-meta">
              <span className="sidebar-user-name">{user.fullName}</span>
              <span className="sidebar-user-role">
                {ROLE_LABELS_AR[user.role]}
              </span>
            </span>
          </AppLink>
        </div>
      </aside>

      <div
        className={`app-content-frame ${
          sidebarCollapsed ? 'app-content-frame--collapsed' : ''
        }`}
      >
        <header className="app-topbar">
          <div className="topbar-right">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="فتح قائمة التنقل"
              onClick={() =>
                setMobileOpenPath((cur) => (cur === pathname ? null : pathname))
              }
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <h2 className="topbar-title">{resolvePageTitle(pathname)}</h2>
          </div>

          <div className="topbar-left">
            {(user.role === 'customer' || user.role === 'receptionist') &&
              cartCount > 0 && (
                <AppLink to="/orders/new" className="btn btn-sm btn-gold">
                  السلة ({cartCount})
                </AppLink>
              )}

            <AppLink
              to="/notifications"
              className="topbar-bell"
              aria-label="مركز الإشعارات"
              title="مركز الإشعارات"
            >
              <NavIcon name="bell" />
              {unreadCount > 0 && (
                <span className="topbar-bell-count">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </AppLink>

            <div className="user-menu-wrap" ref={userMenuRef}>
              <button
                type="button"
                className="user-menu-trigger"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                onClick={() =>
                  setUserMenuOpenPath((cur) =>
                    cur === pathname ? null : pathname,
                  )
                }
              >
                <span
                  className="user-avatar"
                  style={{ width: 30, height: 30, fontSize: '0.78rem' }}
                >
                  {initials || 'U'}
                </span>
                <span style={{ fontSize: '0.86rem', fontWeight: 700 }}>
                  {user.fullName.split(' ')[0]}
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  ▾
                </span>
              </button>

              {userMenuOpen && (
                <div className="user-menu-dropdown" role="menu">
                  <div className="user-menu-header">
                    <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                      {user.fullName}
                    </div>
                    <div
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--gold-700)',
                        fontWeight: 700,
                      }}
                    >
                      {ROLE_LABELS_AR[user.role]}
                    </div>
                  </div>
                  <AppLink
                    to="/profile"
                    className="user-menu-item"
                    role="menuitem"
                  >
                    الملف الشخصي وتفضيلات الحساب
                  </AppLink>
                  {user.role !== 'customer' && (
                    <AppLink
                      to="/staff/my-schedule"
                      className="user-menu-item"
                      role="menuitem"
                    >
                      جدول وردياتي
                    </AppLink>
                  )}
                  {(user.role === 'manager' || user.role === 'owner') && (
                    <AppLink
                      to="/health"
                      className="user-menu-item"
                      role="menuitem"
                    >
                      تشخيص صحة الخدمات
                    </AppLink>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu-item user-menu-item--danger"
                    onClick={() => void handleLogout()}
                  >
                    تسجيل الخروج
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="app-main">{children}</main>
      </div>
    </div>
  )
}
