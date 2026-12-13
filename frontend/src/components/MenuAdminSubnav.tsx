import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { useLocationPath } from '../router/navigation'
import type { UserRole } from '../types/auth'

interface SubnavTab {
  to: string
  label: string
  roles: UserRole[]
}

const SUBNAV_TABS: SubnavTab[] = [
  {
    to: '/menu/manage',
    label: 'لوحة ملخص القائمة والوصفات',
    roles: ['manager', 'owner'],
  },
  {
    to: '/menu/categories',
    label: 'فئات القائمة',
    roles: ['manager', 'owner'],
  },
  {
    to: '/menu/items',
    label: 'أصناف الطعام والمشروبات',
    roles: ['receptionist', 'kitchen_staff', 'manager', 'owner'],
  },
  {
    to: '/menu/ingredients',
    label: 'دليل المكونات والمواد الأولية',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/menu',
    label: 'معاينة قائمة الزبائن',
    roles: [
      'customer',
      'receptionist',
      'kitchen_staff',
      'inventory_officer',
      'manager',
      'owner',
    ],
  },
]

export default function MenuAdminSubnav() {
  const { user } = useAuth()
  const { pathname } = useLocationPath()
  if (!user) return null

  const visibleTabs = SUBNAV_TABS.filter((tab) => tab.roles.includes(user.role))

  return (
    <nav className="subnav-bar" aria-label="أقسام إدارة القائمة والوصفات">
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
