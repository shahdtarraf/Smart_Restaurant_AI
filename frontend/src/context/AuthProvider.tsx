import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { ApiError } from '../services/api'
import {
  fetchMeApi,
  loginApi,
  logoutApi,
  refreshSessionApi,
  registerCustomerApi,
  type LoginPayload,
  type RegisterCustomerPayload,
} from '../services/authService'
import {
  getStoredSession,
  isSessionExpiredOrExpiring,
  setStoredSession,
  subscribeToSessionChanges,
} from '../services/sessionStorage'
import type { AuthSession, UserDetail, UserRole } from '../types/auth'
import {
  AuthContext,
  type AuthContextValue,
  type BlockedAccountNotice,
} from './authContextInstance'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDetail | null>(null)
  const [session, setSession] = useState<AuthSession | null>(() => getStoredSession())
  const [isInitializing, setIsInitializing] = useState<boolean>(true)
  const [blockedNotice, setBlockedNotice] = useState<BlockedAccountNotice | null>(null)

  const captureBlockedNoticeIfApplicable = useCallback((err: unknown): boolean => {
    if (
      err instanceof ApiError &&
      err.status === 403 &&
      (err.accountStatus === 'locked' ||
        err.accountStatus === 'suspended' ||
        err.accountStatus === 'inactive')
    ) {
      setBlockedNotice({
        accountStatus: err.accountStatus,
        lockedUntil: err.lockedUntil ?? null,
        message: err.message,
      })
      return true
    }
    return false
  }, [])

  const reloadProfile = useCallback(async (): Promise<UserDetail | null> => {
    try {
      const me = await fetchMeApi()
      setUser(me)
      setBlockedNotice(null)
      return me
    } catch (err) {
      captureBlockedNoticeIfApplicable(err)
      setUser(null)
      setStoredSession(null)
      return null
    }
  }, [captureBlockedNoticeIfApplicable])

  const refreshSessionNow = useCallback(async (): Promise<boolean> => {
    const current = getStoredSession()
    if (!current?.refreshToken) {
      setUser(null)
      setStoredSession(null)
      return false
    }

    try {
      const refreshed = await refreshSessionApi(current.refreshToken)
      setStoredSession(refreshed.session)
      setSession(refreshed.session)
      setUser(refreshed.user)
      setBlockedNotice(null)
      return true
    } catch (err) {
      captureBlockedNoticeIfApplicable(err)
      setUser(null)
      setStoredSession(null)
      return false
    }
  }, [captureBlockedNoticeIfApplicable])

  useEffect(() => {
    const unsubscribe = subscribeToSessionChanges((nextSession) => {
      setSession(nextSession)
      if (!nextSession) {
        setUser(null)
      }
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    let cancelled = false

    const bootstrap = async () => {
      const existing = getStoredSession()
      if (!existing) {
        if (!cancelled) {
          setIsInitializing(false)
        }
        return
      }

      if (isSessionExpiredOrExpiring(existing, 30)) {
        try {
          const refreshed = await refreshSessionApi(existing.refreshToken)
          if (!cancelled) {
            setStoredSession(refreshed.session)
            setSession(refreshed.session)
            setUser(refreshed.user)
            setBlockedNotice(null)
            setIsInitializing(false)
          }
          return
        } catch (err) {
          if (!cancelled) {
            captureBlockedNoticeIfApplicable(err)
            setUser(null)
            setStoredSession(null)
            setIsInitializing(false)
          }
          return
        }
      }

      try {
        const me = await fetchMeApi()
        if (!cancelled) {
          setUser(me)
          setSession(getStoredSession())
          setBlockedNotice(null)
        }
      } catch (err) {
        if (!cancelled) {
          captureBlockedNoticeIfApplicable(err)
          setUser(null)
          setStoredSession(null)
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false)
        }
      }
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [captureBlockedNoticeIfApplicable])

  // مؤقت استباقي لتجديد توكن الجلسة قبل انتهائه بـ 60 ثانية
  useEffect(() => {
    if (!session?.expiresAt) return
    const nowSec = Math.floor(Date.now() / 1000)
    const msUntilRefresh = Math.max((session.expiresAt - nowSec - 60) * 1000, 5_000)

    const timer = window.setTimeout(() => {
      void refreshSessionNow()
    }, msUntilRefresh)

    return () => {
      window.clearTimeout(timer)
    }
  }, [session?.expiresAt, refreshSessionNow])

  const login = useCallback(
    async (payload: LoginPayload): Promise<UserDetail> => {
      setBlockedNotice(null)
      try {
        const res = await loginApi(payload)
        setStoredSession(res.session)
        setSession(res.session)
        setUser(res.user)
        return res.user
      } catch (err) {
        captureBlockedNoticeIfApplicable(err)
        throw err
      }
    },
    [captureBlockedNoticeIfApplicable],
  )

  const register = useCallback(
    async (payload: RegisterCustomerPayload): Promise<UserDetail> => {
      setBlockedNotice(null)
      const res = await registerCustomerApi(payload)
      setStoredSession(res.session)
      setSession(res.session)
      setUser(res.user)
      return res.user
    },
    [],
  )

  const logout = useCallback(async (): Promise<void> => {
    const active = getStoredSession()
    try {
      if (active?.accessToken) {
        await logoutApi()
      }
    } catch {
      // نضمن إنهاء الجلسة محلياً حتى لو انتهت صلاحية التوكن مسبقاً على الخادم
    } finally {
      setStoredSession(null)
      setSession(null)
      setUser(null)
    }
  }, [])

  const applyUpdatedUser = useCallback((updated: UserDetail) => {
    setUser(updated)
  }, [])

  const clearBlockedNotice = useCallback(() => {
    setBlockedNotice(null)
  }, [])

  const hasAnyRole = useCallback(
    (...roles: UserRole[]): boolean => {
      if (!user || user.accountStatus !== 'active') return false
      return roles.includes(user.role)
    },
    [user],
  )

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      isInitializing,
      blockedNotice,
      login,
      register,
      logout,
      refreshSessionNow,
      reloadProfile,
      applyUpdatedUser,
      clearBlockedNotice,
      hasAnyRole,
    }),
    [
      user,
      session,
      isInitializing,
      blockedNotice,
      login,
      register,
      logout,
      refreshSessionNow,
      reloadProfile,
      applyUpdatedUser,
      clearBlockedNotice,
      hasAnyRole,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
