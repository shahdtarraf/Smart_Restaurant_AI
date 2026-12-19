import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { useLocationPath } from '../router/navigation'
import type { UserRole } from '../types/auth'

interface OrdersNavTab {
  to: string
  label: string
  roles: UserRole[]
}

const ORDERS_TABS: OrdersNavTab[] = [
  {
    to: '/orders/new',
    label: 'إنشاء طلب / السلة (POS)',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/orders',
    label: 'الطلبات النشطة والحالية',
    roles: ['customer', 'receptionist', 'kitchen_staff', 'manager', 'owner'],
  },
  {
    to: '/kds',
    label: 'شاشة المطبخ الحية (KDS)',
    roles: ['kitchen_staff', 'manager', 'owner'],
  },
  {
    to: '/orders/history',
    label: 'سجل الطلبات التاريخي',
    roles: ['customer', 'receptionist', 'kitchen_staff', 'manager', 'owner'],
  },
]

export default function OrdersSubnav() {
  const { user } = useAuth()
  const { pathname } = useLocationPath()
  if (!user) return null

  const visibleTabs = ORDERS_TABS.filter((tab) =>
    tab.roles.includes(user.role),
  )

  return (
    <nav className="subnav-bar" aria-label="أقسام إدارة الطلبات والمطبخ">
      {visibleTabs.map((tab) => (
        <AppLink
          key={tab.to}
          to={tab.to}
          className={`nav-link ${pathname === tab.to ? 'active' : ''}`}
        >
          {tab.label}
        </AppLink>
      ))}
    </nav>
  )
}
