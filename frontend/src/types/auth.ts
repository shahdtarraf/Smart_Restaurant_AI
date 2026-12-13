export const USER_ROLES = [
  'customer',
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
  'manager',
  'owner',
] as const

export type UserRole = (typeof USER_ROLES)[number]

export const STAFF_ROLES = [
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
  'manager',
  'owner',
] as const

export type StaffRole = (typeof STAFF_ROLES)[number]

export const OPERATIONAL_STAFF_ROLES = [
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
] as const

export type OperationalStaffRole = (typeof OPERATIONAL_STAFF_ROLES)[number]

export type AccountStatus = 'active' | 'locked' | 'suspended' | 'inactive'
export type StaffDepartment =
  | 'front_desk'
  | 'kitchen'
  | 'inventory'
  | 'management'
  | 'executive'
export type EmploymentType = 'full_time' | 'part_time'
export type TableZone = 'indoor' | 'outdoor'

export const ROLE_LABELS_AR: Record<UserRole, string> = {
  customer: 'زبون',
  receptionist: 'موظف استقبال',
  kitchen_staff: 'طاقم المطبخ',
  inventory_officer: 'مسؤول المخزون',
  manager: 'مدير المطعم',
  owner: 'مالك المطعم',
}

export const ACCOUNT_STATUS_LABELS_AR: Record<AccountStatus, string> = {
  active: 'نشط',
  locked: 'مقفول مؤقتاً',
  suspended: 'موقوف إدارياً',
  inactive: 'غير نشط',
}

export const DEPARTMENT_LABELS_AR: Record<StaffDepartment, string> = {
  front_desk: 'الاستقبال والصالة',
  kitchen: 'المطبخ والإعداد',
  inventory: 'المستودع والمخزون',
  management: 'إدارة التشغيل',
  executive: 'الإدارة العليا',
}

export const ROLE_HOME_PATH: Record<UserRole, string> = {
  customer: '/workspace/customer',
  receptionist: '/workspace/reception',
  kitchen_staff: '/workspace/kitchen',
  inventory_officer: '/workspace/inventory',
  manager: '/workspace/management',
  owner: '/workspace/owner',
}

export interface AuthSession {
  accessToken: string
  refreshToken: string
  expiresIn: number
  expiresAt: number | null
  tokenType: string
}

export interface CustomerProfile {
  joinedAt: string
  favoriteCategoryId: string | null
  dietaryPreferences: string[]
  allergies: string[]
  defaultSeatingZone: TableZone
  loyaltyPoints: number
  totalOrdersCount: number
  totalSpent: number
  notes: string | null
}

export interface EmployeeProfile {
  id: string
  employeeCode: string
  jobTitle: string
  department: StaffDepartment
  kitchenStation: string | null
  employmentType: EmploymentType
  salaryMonthly: number
  hourlyRate: number
  maxWeeklyHours: number
  skills: string[]
  hireDate: string
  isActive: boolean
}

export interface UserDetail {
  id: string
  authUserId: string | null
  email: string
  phone: string | null
  fullName: string
  role: UserRole
  roleLabelAr: string
  accountStatus: AccountStatus
  failedLoginAttempts: number
  lockedUntil: string | null
  notificationsEnabled: boolean
  preferredLanguage: string
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
  capabilities: readonly string[]
  customerProfile: CustomerProfile | null
  employeeProfile: EmployeeProfile | null
}

export interface AuthResponse {
  user: UserDetail
  session: AuthSession
}

export interface WorkspaceAccessResponse {
  workspace:
    | 'customer'
    | 'front_desk'
    | 'kitchen'
    | 'inventory'
    | 'management'
    | 'executive'
  titleAr: string
  authorized: boolean
  verifiedRole: UserRole
  verifiedRoleLabelAr: string
  userId: string
  capabilities: readonly string[]
}
