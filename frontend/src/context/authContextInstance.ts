import { createContext } from 'react'
import type {
  LoginPayload,
  RegisterCustomerPayload,
} from '../services/authService'
import type { AccountStatus, AuthSession, UserDetail, UserRole } from '../types/auth'

export interface BlockedAccountNotice {
  accountStatus: AccountStatus
  lockedUntil: string | null
  message: string
}

export interface AuthContextValue {
  user: UserDetail | null
  session: AuthSession | null
  isInitializing: boolean
  blockedNotice: BlockedAccountNotice | null
  login: (payload: LoginPayload) => Promise<UserDetail>
  register: (payload: RegisterCustomerPayload) => Promise<UserDetail>
  logout: () => Promise<void>
  refreshSessionNow: () => Promise<boolean>
  reloadProfile: () => Promise<UserDetail | null>
  applyUpdatedUser: (updated: UserDetail) => void
  clearBlockedNotice: () => void
  hasAnyRole: (...roles: UserRole[]) => boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)
