import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { useLocationPath } from '../router/navigation'
import type { UserRole } from '../types/auth'

interface NavTab {
  to: string
  label: string
  roles: UserRole[]
}

const BILLING_TABS: NavTab[] = [
  {
    to: '/billing',
    label: 'سجل الفواتير',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/billing/new',
    label: 'إصدار فاتورة من طلب',
    roles: ['receptionist', 'manager', 'owner'],
  },
  {
    to: '/billing/payments',
    label: 'سجل المدفوعات والاسترجاع',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/billing/reports',
    label: 'التقارير المالية والتشغيلية',
    roles: ['receptionist', 'manager', 'owner'],
  },
]

export default function BillingSubnav() {
  const { user } = useAuth()
  const { pathname } = useLocationPath()
  if (!user) return null

  const visibleTabs = BILLING_TABS.filter((tab) =>
    tab.roles.includes(user.role),
  )

  return (
    <nav className="subnav-bar" aria-label="أقسام الفواتير والمدفوعات">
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
