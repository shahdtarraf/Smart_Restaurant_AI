import { env } from '../config/env'
import type { AccountStatus, AuthResponse, AuthSession } from '../types/auth'
import {
  getStoredSession,
  isSessionExpiredOrExpiring,
  setStoredSession,
} from './sessionStorage'

export interface ApiErrorDetail {
  field: string
  type: string
  message: string
}

export class ApiError extends Error {
  readonly status: number
  readonly errorCode?: string
  readonly accountStatus?: AccountStatus
  readonly lockedUntil?: string | null
  readonly details?: ApiErrorDetail[]

  constructor(
    message: string,
    status: number,
    meta?: {
      errorCode?: string
      accountStatus?: AccountStatus
      lockedUntil?: string | null
      details?: ApiErrorDetail[]
    },
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.errorCode = meta?.errorCode
    this.accountStatus = meta?.accountStatus
    this.lockedUntil = meta?.lockedUntil
    this.details = meta?.details
  }
}

interface ErrorPayload {
  message?: string | string[]
  errorCode?: string
  accountStatus?: AccountStatus
  lockedUntil?: string | null
  details?: ApiErrorDetail[]
}

let inFlightRefresh: Promise<AuthSession | null> | null = null

async function executeSingleFlightRefresh(refreshToken: string): Promise<AuthSession | null> {
  if (inFlightRefresh) {
    return inFlightRefresh
  }

  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${env.apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
        signal: AbortSignal.timeout(10_000),
      })

      if (!res.ok) {
        setStoredSession(null)
        return null
      }

      const data = (await res.json()) as AuthResponse
      if (data?.session?.accessToken) {
        setStoredSession(data.session)
        return data.session
      }

      setStoredSession(null)
      return null
    } catch {
      return null
    } finally {
      inFlightRefresh = null
    }
  })()

  return inFlightRefresh
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  formData?: FormData
  timeoutMs?: number
  skipAuth?: boolean
  allow503Body?: boolean
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    formData,
    timeoutMs = 15_000,
    skipAuth = false,
    allow503Body = false,
  } = options

  let currentSession = skipAuth ? null : getStoredSession()
  if (
    !skipAuth &&
    currentSession &&
    isSessionExpiredOrExpiring(currentSession, 30) &&
    currentSession.refreshToken
  ) {
    const refreshed = await executeSingleFlightRefresh(currentSession.refreshToken)
    if (refreshed) {
      currentSession = refreshed
    }
  }

  const performFetch = async (accessToken: string | null) => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    }
    if (body !== undefined && !formData) {
      headers['Content-Type'] = 'application/json'
    }
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`
    }

    return fetch(`${env.apiBaseUrl}${path}`, {
      method,
      headers,
      body: formData
        ? formData
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    })
  }

  let response = await performFetch(currentSession?.accessToken ?? null)

  if (!skipAuth && response.status === 401 && currentSession?.refreshToken) {
    const refreshed = await executeSingleFlightRefresh(currentSession.refreshToken)
    if (refreshed) {
      response = await performFetch(refreshed.accessToken)
    }
  }

  const parsedBody: unknown = await response.json().catch(() => null)

  if (!response.ok && !(allow503Body && response.status === 503)) {
    const errObj = (parsedBody ?? {}) as ErrorPayload
    const rawMsg = Array.isArray(errObj.message)
      ? errObj.message.join(' — ')
      : errObj.message
    throw new ApiError(rawMsg || `HTTP ${response.status}`, response.status, {
      errorCode: errObj.errorCode,
      accountStatus: errObj.accountStatus,
      lockedUntil: errObj.lockedUntil,
      details: errObj.details,
    })
  }

  return parsedBody as T
}

/** متوافق مع استدعاءات فحص الصحة في المرحلة 1 */
export async function apiGet<T>(path: string, timeoutMs = 4000): Promise<T> {
  const isHealthEndpoint = path.startsWith('/health')
  return apiRequest<T>(path, {
    method: 'GET',
    timeoutMs,
    skipAuth: isHealthEndpoint,
    allow503Body: isHealthEndpoint,
  })
}

export async function apiPost<T>(
  path: string,
  body?: unknown,
  options: { skipAuth?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: 'POST',
    body,
    skipAuth: options.skipAuth,
    timeoutMs: options.timeoutMs,
  })
}

export async function apiPatch<T>(
  path: string,
  body: unknown,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: 'PATCH',
    body,
    timeoutMs: options.timeoutMs,
  })
}

export async function apiPut<T>(
  path: string,
  body: unknown,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: 'PUT',
    body,
    timeoutMs: options.timeoutMs,
  })
}

export async function apiDelete<T>(
  path: string,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: 'DELETE',
    timeoutMs: options.timeoutMs,
  })
}

export async function apiUploadFormData<T>(
  path: string,
  formData: FormData,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  return apiRequest<T>(path, {
    method: 'POST',
    formData,
    timeoutMs: options.timeoutMs ?? 25_000,
  })
}

export async function apiFetchBlob(
  path: string,
  options: { timeoutMs?: number } = {},
): Promise<Blob> {
  const { timeoutMs = 25_000 } = options
  let currentSession = getStoredSession()
  if (
    currentSession &&
    isSessionExpiredOrExpiring(currentSession, 30) &&
    currentSession.refreshToken
  ) {
    const refreshed = await executeSingleFlightRefresh(
      currentSession.refreshToken,
    )
    if (refreshed) {
      currentSession = refreshed
    }
  }

  const performFetch = (accessToken: string | null) => {
    const headers: Record<string, string> = {
      Accept: 'application/pdf, application/octet-stream',
    }
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`
    }
    return fetch(`${env.apiBaseUrl}${path}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    })
  }

  let response = await performFetch(currentSession?.accessToken ?? null)
  if (response.status === 401 && currentSession?.refreshToken) {
    const refreshed = await executeSingleFlightRefresh(
      currentSession.refreshToken,
    )
    if (refreshed) {
      response = await performFetch(refreshed.accessToken)
    }
  }

  if (!response.ok) {
    const errObj = (await response.json().catch(() => ({}))) as ErrorPayload
    const rawMsg = Array.isArray(errObj.message)
      ? errObj.message.join(' — ')
      : errObj.message
    throw new ApiError(rawMsg || `HTTP ${response.status}`, response.status, {
      errorCode: errObj.errorCode,
      details: errObj.details,
    })
  }

  return response.blob()
}
