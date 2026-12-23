import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  CalendarClock,
  CalendarDays,
  ChefHat,
  ChevronDown,
  ClipboardList,
  ConciergeBell,
  FileBarChart,
  Hourglass,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  PanelRightClose,
  PanelRightOpen,
  Receipt,
  ShoppingCart,
  Sparkles,
  UserCog,
  UserRound,
  UtensilsCrossed,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useDomainRealtime } from '../hooks/useDomainRealtime'
import { refreshUnreadCount, useUnreadCount } from '../hooks/useUnreadCount'
import AppLink from '../router/AppLink'
import { navigateTo, useLocationPath } from '../router/navigation'
import { getSharedCartCount } from '../services/cartStorage'
import { ROLE_HOME_PATH, ROLE_LABELS_AR, type UserRole } from '../types/auth'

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

const ICONS: Record<IconKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  menu: BookOpen,
  cart: ShoppingCart,
  orders: ClipboardList,
  kitchen: ChefHat,
  tables: LayoutGrid,
  calendar: CalendarDays,
  waitlist: Hourglass,
  billing: Receipt,
  inventory: Boxes,
  analytics: BarChart3,
  ai: Sparkles,
  automation: Workflow,
  staff: CalendarClock,
  reports: FileBarChart,
  users: UserCog,
  bell: Bell,
  health: Activity,
  reception: ConciergeBell,
}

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

function NavIcon({ name, size = 19 }: { name: IconKey; size?: number }) {
  const Icon = ICONS[name]
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />
}

function BrandEmblem({ sidebar = false }: { sidebar?: boolean }) {
  return (
    <span className={`brand-emblem ${sidebar ? 'brand-emblem--sidebar' : ''}`}>
      <UtensilsCrossed size={21} strokeWidth={1.9} aria-hidden="true" />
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
        label: 'شاشة المطبخ',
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
        label: 'المساعد الذكي',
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
        label: 'أتمتة العمليات',
        roles: ['manager', 'owner'],
        icon: 'automation',
      },
    ],
  },
  {
    id: 'team_system',
    title: 'الفريق والنظام',
    items: [
      {
        to: '/staff',
        label: 'جدولة الموظفين',
        roles: ['manager', 'owner'],
        icon: 'staff',
        matchPrefix: '/staff',
        excludePrefix: '/staff/my-schedule',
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
        label: 'تشخيص الخدمات',
        roles: ['manager', 'owner'],
        icon: 'health',
      },
    ],
  },
]

function resolvePageTitle(pathname: string): string {
  if (pathname.startsWith('/workspace/owner')) return 'لوحة المالك التنفيذية'
  if (pathname.startsWith('/workspace/management')) return 'لوحة مدير التشغيل'
  if (pathname.startsWith('/workspace/customer')) return 'بوابة الزبون'
  if (pathname.startsWith('/workspace/reception')) return 'لوحة الاستقبال والصالة'
  if (pathname.startsWith('/workspace/kitchen')) return 'لوحة عمليات المطبخ'
  if (pathname.startsWith('/workspace/inventory')) return 'لوحة المخزون والمستودع'
  if (pathname === '/menu') return 'قائمة الطعام والمشروبات'
  if (pathname.startsWith('/menu')) return 'إدارة القائمة والوصفات'
  if (pathname === '/orders/new') return 'نقطة البيع وسلة الطلب'
  if (pathname.startsWith('/orders')) return 'إدارة وتتبع الطلبات'
  if (pathname === '/kds') return 'شاشة المطبخ المباشرة'
  if (pathname.startsWith('/inventory')) return 'إدارة المخزون والمستودع'
  if (pathname === '/tables') return 'خريطة الطاولات والصالة'
  if (pathname.startsWith('/reservations')) return 'إدارة الحجوزات والتقويم'
  if (pathname.startsWith('/waitlist')) return 'قائمة الانتظار'
  if (pathname.startsWith('/billing')) return 'الفواتير والمدفوعات'
  if (pathname === '/analytics') return 'التحليلات والتنبؤ'
  if (pathname === '/ai-assistant') return 'المساعد الذكي'
  if (pathname === '/automation') return 'أتمتة العمليات'
  if (pathname === '/staff/my-schedule') return 'جدول وردياتي'
  if (pathname.startsWith('/staff')) return 'جدولة الموظفين'
  if (pathname === '/reports') return 'التقارير المتقدمة والتصدير'
  if (pathname === '/notifications') return 'مركز الإشعارات'
  if (pathname === '/admin/users') return 'المستخدمون والأدوار'
  if (pathname === '/profile') return 'الملف الشخصي'
  if (pathname === '/health') return 'تشخيص الخدمات'
  return 'مطعم الذكاء المتكامل'
}

function isItemActive(item: SidebarItem, pathname: string): boolean {
  if (pathname === item.to) return true
  if (item.excludePrefix && pathname.startsWith(item.excludePrefix)) {
    return false
  }
  if (item.matchPrefix && pathname.startsWith(item.matchPrefix)) return true
  return false
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const { pathname } = useLocationPath()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileOpenPath, setMobileOpenPath] = useState<string | null>(null)
  const [userMenuOpenPath, setUserMenuOpenPath] = useState<string | null>(null)
  const [cartCount, setCartCount] = useState(() => getSharedCartCount())
  const [tooltip, setTooltip] = useState<{ label: string; top: number } | null>(
    null,
  )
  const userMenuRef = useRef<HTMLDivElement | null>(null)

  const mobileOpen = mobileOpenPath === pathname
  const userMenuOpen = userMenuOpenPath === pathname
  const isAuthenticated = Boolean(user && user.accountStatus === 'active')

  // مصدر حالة واحد للعداد: الجرس + القائمة الجانبية + مركز الإشعارات
  const unreadCount = useUnreadCount(isAuthenticated, pathname)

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
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpenPath(null)
        setMobileOpenPath(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [])

  useDomainRealtime({
    channelName: user ? `user-notifications:${user.id}` : 'noop',
    enabled: isAuthenticated,
    onAuthoritativeRefresh: () => void refreshUnreadCount(),
    fallbackPollMs: 45_000,
  })

  const visibleGroups = useMemo(() => {
    if (!user) return []
    return SIDEBAR_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(user.role)),
    })).filter((g) => g.items.length > 0)
  }, [user])

  const activeGroupTitle = useMemo(() => {
    for (const g of visibleGroups) {
      if (g.items.some((i) => isItemActive(i, pathname))) return g.title
    }
    return null
  }, [visibleGroups, pathname])

  const handleLogout = async () => {
    setUserMenuOpenPath(null)
    await logout()
    navigateTo('/login', { replace: true })
  }

  const showTooltip = (label: string, el: HTMLElement) => {
    if (!sidebarCollapsed) return
    const rect = el.getBoundingClientRect()
    setTooltip({ label, top: rect.top + rect.height / 2 })
  }

  // واجهة الزوار — نظيفة بلا أي روابط تشخيصية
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
                  pathname === '/login' ? 'btn-secondary' : 'btn-outline'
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
            aria-label={
              sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'
            }
            aria-expanded={!sidebarCollapsed}
            onClick={() => {
              setTooltip(null)
              setSidebarCollapsed((c) => !c)
            }}
          >
            {sidebarCollapsed ? (
              <PanelRightOpen size={17} aria-hidden="true" />
            ) : (
              <PanelRightClose size={17} aria-hidden="true" />
            )}
          </button>
        </div>

        <nav
          className="sidebar-nav"
          onMouseLeave={() => setTooltip(null)}
          onScroll={() => setTooltip(null)}
        >
          {visibleGroups.map((group) => (
            <div key={group.id}>
              <div className="sidebar-group-title">{group.title}</div>
              <div className="sidebar-group-list">
                {group.items.map((item) => {
                  const active = isItemActive(item, pathname)
                  return (
                    <AppLink
                      key={item.to}
                      to={item.to}
                      className={`sidebar-link ${active ? 'active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      aria-label={sidebarCollapsed ? item.label : undefined}
                      onMouseEnter={(e) => showTooltip(item.label, e.currentTarget)}
                      onFocus={(e) => showTooltip(item.label, e.currentTarget)}
                      onBlur={() => setTooltip(null)}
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
            aria-label="الملف الشخصي"
            onMouseEnter={(e) => showTooltip(user.fullName, e.currentTarget)}
            onMouseLeave={() => setTooltip(null)}
          >
            <span className="user-avatar" aria-hidden="true">
              {initials || 'U'}
            </span>
            <span className="sidebar-user-meta">
              <span className="sidebar-user-name">{user.fullName}</span>
              <span className="sidebar-user-role">{ROLE_LABELS_AR[user.role]}</span>
            </span>
          </AppLink>
        </div>
      </aside>

      {sidebarCollapsed && tooltip && (
        <div
          className="sidebar-tooltip"
          role="tooltip"
          style={{ top: tooltip.top, right: 'calc(var(--sidebar-collapsed-width) + 8px)' }}
        >
          {tooltip.label}
        </div>
      )}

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
              aria-expanded={mobileOpen}
              onClick={() =>
                setMobileOpenPath((cur) => (cur === pathname ? null : pathname))
              }
            >
              <MenuIcon size={20} aria-hidden="true" />
            </button>
            <div className="topbar-heading">
              <h2 className="topbar-title">{resolvePageTitle(pathname)}</h2>
              {activeGroupTitle && (
                <span className="topbar-crumb">{activeGroupTitle}</span>
              )}
            </div>
          </div>

          <div className="topbar-left">
            {(user.role === 'customer' || user.role === 'receptionist') &&
              cartCount > 0 && (
                <AppLink to="/orders/new" className="btn btn-sm btn-primary">
                  <ShoppingCart size={16} aria-hidden="true" />
                  السلة ({cartCount})
                </AppLink>
              )}

            <AppLink
              to="/notifications"
              className="topbar-bell"
              aria-label={
                unreadCount > 0
                  ? `مركز الإشعارات — ${unreadCount} غير مقروء`
                  : 'مركز الإشعارات'
              }
              title="مركز الإشعارات"
            >
              <Bell size={19} aria-hidden="true" />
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
                  setUserMenuOpenPath((cur) => (cur === pathname ? null : pathname))
                }
              >
                <span
                  className="user-avatar"
                  style={{ width: 30, height: 30, fontSize: '0.75rem' }}
                  aria-hidden="true"
                >
                  {initials || 'U'}
                </span>
                <span className="user-menu-trigger-meta">
                  <span className="user-menu-trigger-name">{user.fullName}</span>
                  <span className="user-menu-trigger-role">
                    {ROLE_LABELS_AR[user.role]}
                  </span>
                </span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>

              {userMenuOpen && (
                <div className="user-menu-dropdown" role="menu">
                  <div className="user-menu-header">
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      {user.fullName}
                    </div>
                    <div
                      style={{
                        fontSize: '0.76rem',
                        color: 'var(--forest-700)',
                        fontWeight: 600,
                      }}
                    >
                      {ROLE_LABELS_AR[user.role]}
                    </div>
                  </div>
                  <AppLink to="/profile" className="user-menu-item" role="menuitem">
                    <UserRound size={16} aria-hidden="true" />
                    الملف الشخصي
                  </AppLink>
                  {user.role !== 'customer' && (
                    <AppLink
                      to="/staff/my-schedule"
                      className="user-menu-item"
                      role="menuitem"
                    >
                      <CalendarClock size={16} aria-hidden="true" />
                      جدول وردياتي
                    </AppLink>
                  )}
                  {(user.role === 'manager' || user.role === 'owner') && (
                    <AppLink to="/health" className="user-menu-item" role="menuitem">
                      <Activity size={16} aria-hidden="true" />
                      تشخيص الخدمات
                    </AppLink>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu-item user-menu-item--danger"
                    onClick={() => void handleLogout()}
                  >
                    <LogOut size={16} aria-hidden="true" />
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
