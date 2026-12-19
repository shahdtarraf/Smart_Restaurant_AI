export const USER_ROLES = [
  'customer',
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
  'manager',
  'owner',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const STAFF_ROLES = [
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
  'manager',
  'owner',
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const OPERATIONAL_STAFF_ROLES = [
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
] as const;

export type OperationalStaffRole = (typeof OPERATIONAL_STAFF_ROLES)[number];

export const ACCOUNT_STATUSES = [
  'active',
  'locked',
  'suspended',
  'inactive',
] as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const STAFF_DEPARTMENTS = [
  'front_desk',
  'kitchen',
  'inventory',
  'management',
  'executive',
] as const;

export type StaffDepartment = (typeof STAFF_DEPARTMENTS)[number];

export const EMPLOYMENT_TYPES = ['full_time', 'part_time'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const TABLE_ZONES = ['indoor', 'outdoor'] as const;
export type TableZone = (typeof TABLE_ZONES)[number];

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MINUTES = 15;

export const ROLE_LABELS_AR: Record<UserRole, string> = {
  customer: 'زبون',
  receptionist: 'موظف استقبال',
  kitchen_staff: 'طاقم المطبخ',
  inventory_officer: 'مسؤول المخزون',
  manager: 'مدير المطعم',
  owner: 'مالك المطعم',
};

export const ROLE_DEFAULT_DEPARTMENT: Record<StaffRole, StaffDepartment> = {
  receptionist: 'front_desk',
  kitchen_staff: 'kitchen',
  inventory_officer: 'inventory',
  manager: 'management',
  owner: 'executive',
};

export const ROLE_CAPABILITIES: Record<UserRole, readonly string[]> = {
  customer: [
    'profile:read:self',
    'profile:update:self',
    'preferences:update:self',
    'menu:read:public',
    'orders:create:self',
    'orders:read:self',
    'tables:read:available',
    'reservations:create:self',
    'reservations:read:self',
    'waitlist:read:self',
    'billing:read:self',
    'workspace:customer',
  ],
  receptionist: [
    'profile:read:self',
    'profile:update:self',
    'customers:read',
    'menu:read:staff',
    'orders:create',
    'orders:manage',
    'tables:read',
    'tables:status:update',
    'reservations:manage',
    'waitlist:manage',
    'billing:invoices:issue',
    'payments:record',
    'workspace:front_desk',
  ],
  kitchen_staff: [
    'profile:read:self',
    'profile:update:self',
    'menu:read:staff',
    'recipes:read:operational',
    'inventory:read:operational',
    'inventory:shortage:report',
    'orders:read:kitchen',
    'kds:manage',
    'workspace:kitchen',
  ],
  inventory_officer: [
    'profile:read:self',
    'profile:update:self',
    'ingredients:read',
    'inventory:manage',
    'inventory:reports:read',
    'workspace:inventory',
  ],
  manager: [
    'profile:read:self',
    'profile:update:self',
    'users:read:all',
    'staff:create:operational',
    'staff:manage:operational',
    'menu:manage',
    'ingredients:manage',
    'recipes:manage',
    'inventory:manage',
    'inventory:approve',
    'inventory:reports:manage',
    'orders:create',
    'orders:manage',
    'kds:manage',
    'tables:manage',
    'reservations:manage',
    'waitlist:manage',
    'waitlist:priority:override',
    'billing:manage',
    'payments:record',
    'payments:refund',
    'invoices:void',
    'workspace:front_desk',
    'workspace:kitchen',
    'workspace:inventory',
    'workspace:management',
  ],
  owner: [
    'profile:read:self',
    'profile:update:self',
    'users:read:all',
    'staff:create:all',
    'staff:manage:all',
    'roles:assign:all',
    'menu:manage',
    'ingredients:manage',
    'recipes:manage',
    'inventory:manage',
    'inventory:approve',
    'inventory:reports:manage',
    'orders:create',
    'orders:manage',
    'kds:manage',
    'tables:manage',
    'reservations:manage',
    'waitlist:manage',
    'waitlist:priority:override',
    'billing:manage',
    'payments:record',
    'payments:refund',
    'invoices:void',
    'workspace:front_desk',
    'workspace:kitchen',
    'workspace:inventory',
    'workspace:management',
    'workspace:executive',
  ],
};

export interface AuthenticatedUser {
  id: string;
  authUserId: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  accessToken: string;
}

export interface AuthSessionDto {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  expiresAt: number | null;
  tokenType: string;
}

export interface CustomerProfileDto {
  joinedAt: string;
  favoriteCategoryId: string | null;
  dietaryPreferences: string[];
  allergies: string[];
  defaultSeatingZone: TableZone;
  loyaltyPoints: number;
  totalOrdersCount: number;
  totalSpent: number;
  notes: string | null;
}

export interface EmployeeProfileDto {
  id: string;
  employeeCode: string;
  jobTitle: string;
  department: StaffDepartment;
  kitchenStation: string | null;
  employmentType: EmploymentType;
  salaryMonthly: number;
  hourlyRate: number;
  maxWeeklyHours: number;
  skills: string[];
  hireDate: string;
  isActive: boolean;
}

export interface UserDetailDto {
  id: string;
  authUserId: string | null;
  email: string;
  phone: string | null;
  fullName: string;
  role: UserRole;
  roleLabelAr: string;
  accountStatus: AccountStatus;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  notificationsEnabled: boolean;
  preferredLanguage: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  capabilities: readonly string[];
  customerProfile: CustomerProfileDto | null;
  employeeProfile: EmployeeProfileDto | null;
}

export interface AuthResponseDto {
  user: UserDetailDto;
  session: AuthSessionDto;
}
