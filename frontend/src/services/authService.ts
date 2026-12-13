import type {
  AccountStatus,
  AuthResponse,
  EmploymentType,
  StaffDepartment,
  StaffRole,
  TableZone,
  UserDetail,
  UserRole,
  WorkspaceAccessResponse,
} from '../types/auth'
import { apiPatch, apiPost, apiRequest } from './api'

export interface RegisterCustomerPayload {
  email: string
  password: string
  fullName: string
  phone?: string | null
  preferredLanguage?: 'ar' | 'en'
  defaultSeatingZone?: TableZone
  dietaryPreferences?: string[]
  allergies?: string[]
}

export interface LoginPayload {
  email: string
  password: string
}

export interface UpdateSelfProfilePayload {
  fullName?: string
  phone?: string | null
  notificationsEnabled?: boolean
  preferredLanguage?: 'ar' | 'en'
  dietaryPreferences?: string[]
  allergies?: string[]
  defaultSeatingZone?: TableZone
  notes?: string | null
}

export interface CreateStaffPayload {
  email: string
  fullName: string
  phone?: string | null
  role: StaffRole
  provisioningMode: 'password' | 'invite'
  password?: string
  employeeCode?: string
  jobTitle?: string
  department?: StaffDepartment
  kitchenStation?: string | null
  employmentType?: EmploymentType
  salaryMonthly?: number
  hourlyRate?: number
  maxWeeklyHours?: number
  skills?: string[]
}

export function registerCustomerApi(payload: RegisterCustomerPayload): Promise<AuthResponse> {
  return apiPost<AuthResponse>('/auth/register', payload, { skipAuth: true })
}

export function loginApi(payload: LoginPayload): Promise<AuthResponse> {
  return apiPost<AuthResponse>('/auth/login', payload, { skipAuth: true })
}

export function refreshSessionApi(refreshToken: string): Promise<AuthResponse> {
  return apiPost<AuthResponse>('/auth/refresh', { refreshToken }, { skipAuth: true })
}

export function logoutApi(): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/logout')
}

export function forgotPasswordApi(email: string): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/forgot-password', { email }, { skipAuth: true })
}

export function resetPasswordApi(payload: {
  accessToken: string
  newPassword: string
}): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/reset-password', payload, { skipAuth: true })
}

export function fetchMeApi(): Promise<UserDetail> {
  return apiRequest<UserDetail>('/auth/me')
}

export function updateMyProfileApi(payload: UpdateSelfProfilePayload): Promise<UserDetail> {
  return apiPatch<UserDetail>('/users/me', payload)
}

export function fetchCustomersApi(): Promise<UserDetail[]> {
  return apiRequest<UserDetail[]>('/users/customers')
}

export function fetchUsersListApi(filter?: {
  role?: UserRole
  accountStatus?: AccountStatus
}): Promise<UserDetail[]> {
  const params = new URLSearchParams()
  if (filter?.role) params.set('role', filter.role)
  if (filter?.accountStatus) params.set('accountStatus', filter.accountStatus)
  const qs = params.toString()
  return apiRequest<UserDetail[]>(`/users${qs ? `?${qs}` : ''}`)
}

export function createStaffApi(payload: CreateStaffPayload): Promise<UserDetail> {
  return apiPost<UserDetail>('/users/staff', payload)
}

export function updateAccountStatusApi(
  userId: string,
  payload: { accountStatus: AccountStatus; lockDurationMinutes?: number | null },
): Promise<UserDetail> {
  return apiPatch<UserDetail>(`/users/${userId}/status`, payload)
}

export function updateUserRoleApi(
  userId: string,
  payload: {
    role: UserRole
    employeeCode?: string
    jobTitle?: string
    department?: StaffDepartment
  },
): Promise<UserDetail> {
  return apiPatch<UserDetail>(`/users/${userId}/role`, payload)
}

export function fetchWorkspaceAccessApi(
  endpoint:
    | 'customer'
    | 'front-desk'
    | 'kitchen'
    | 'inventory'
    | 'management'
    | 'executive',
): Promise<WorkspaceAccessResponse> {
  return apiRequest<WorkspaceAccessResponse>(`/workspaces/${endpoint}`)
}
