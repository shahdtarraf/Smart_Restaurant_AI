import { useAuth } from '../context/useAuth'
import AppLink from '../router/AppLink'
import { useLocationPath } from '../router/navigation'
import type { UserRole } from '../types/auth'

interface InventoryNavTab {
  to: string
  label: string
  roles: UserRole[]
}

const INVENTORY_TABS: InventoryNavTab[] = [
  {
    to: '/inventory',
    label: 'لوحة المخزون الرئيسية',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/stock',
    label: 'أرصدة المواد الأولية',
    roles: ['kitchen_staff', 'inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/operations',
    label: 'التوريد والصرف والهدر والتلف',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/adjustments',
    label: 'التسويات والجرد الفعلي',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/movements',
    label: 'سجل الحركات والأرصدة التاريخية',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/alerts',
    label: 'التنبيهات وتوفر الوصفات',
    roles: ['kitchen_staff', 'inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/suppliers',
    label: 'المورّدون والتوريد',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
  {
    to: '/inventory/reports',
    label: 'تقارير وتقييم المخزون',
    roles: ['inventory_officer', 'manager', 'owner'],
  },
]

export default function InventorySubnav() {
  const { user } = useAuth()
  const { pathname } = useLocationPath()
  if (!user) return null

  const visibleTabs = INVENTORY_TABS.filter((tab) =>
    tab.roles.includes(user.role),
  )

  return (
    <nav className="subnav-bar" aria-label="أقسام إدارة المخزون والمستودع">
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
