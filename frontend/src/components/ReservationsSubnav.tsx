import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { useLocationPath } from '../router/navigation'
import type { UserRole } from '../types/auth'

interface NavTab {
  to: string
  label: string
  roles: UserRole[]
}

const RESERVATIONS_TABS: NavTab[] = [
  {
    to: '/tables',
    label: 'الطاولات وخريطة الصالة',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/reservations',
    label: 'إدارة الحجوزات',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/reservations/calendar',
    label: 'تقويم الحجوزات',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/reservations/new',
    label: 'حجز جديد',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/waitlist',
    label: 'قائمة الانتظار (Waitlist)',
    roles: ['customer', 'receptionist', 'manager', 'owner'],
  },
  {
    to: '/billing/reports',
    label: 'التقارير التشغيلية والمالية',
    roles: ['receptionist', 'manager', 'owner'],
  },
]

export default function ReservationsSubnav() {
  const { user } = useAuth()
  const { pathname } = useLocationPath()
  if (!user) return null

  const visibleTabs = RESERVATIONS_TABS.filter((tab) =>
    tab.roles.includes(user.role),
  )

  return (
    <nav className="subnav-bar" aria-label="أقسام الطاولات والحجوزات والانتظار">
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
