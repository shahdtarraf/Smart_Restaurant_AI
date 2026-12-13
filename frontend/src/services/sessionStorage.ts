import type { AuthSession } from '../types/auth'

const SESSION_STORAGE_KEY = 'smart_restaurant_auth_session_v1'

type SessionListener = (session: AuthSession | null) => void
const listeners = new Set<SessionListener>()

function parseStoredSession(raw: string | null): AuthSession | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession>
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      typeof parsed.refreshToken === 'string' &&
      parsed.refreshToken.length > 0
    ) {
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresIn: typeof parsed.expiresIn === 'number' ? parsed.expiresIn : 3600,
        expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : null,
        tokenType: typeof parsed.tokenType === 'string' ? parsed.tokenType : 'bearer',
      }
    }
    return null
  } catch {
    return null
  }
}

export function getStoredSession(): AuthSession | null {
  if (typeof window === 'undefined') return null
  return parseStoredSession(window.localStorage.getItem(SESSION_STORAGE_KEY))
}

export function setStoredSession(session: AuthSession | null): void {
  if (typeof window === 'undefined') return
  if (!session) {
    window.localStorage.removeItem(SESSION_STORAGE_KEY)
  } else {
    const normalized: AuthSession = {
      ...session,
      expiresAt:
        session.expiresAt ??
        Math.floor(Date.now() / 1000) + Math.max(session.expiresIn, 60),
    }
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(normalized))
  }
  for (const listener of listeners) {
    listener(session)
  }
}

export function isSessionExpiredOrExpiring(
  session: AuthSession,
  bufferSeconds = 45,
): boolean {
  if (!session.expiresAt) return false
  const nowSeconds = Math.floor(Date.now() / 1000)
  return session.expiresAt <= nowSeconds + bufferSeconds
}

export function subscribeToSessionChanges(listener: SessionListener): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_STORAGE_KEY) {
      listener(parseStoredSession(event.newValue))
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}
