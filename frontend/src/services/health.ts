import { apiGet } from './api'

export interface BackendHealth {
  status: string
  service: string
  timestamp: string
  uptime: number
  version: string
}

export interface BackendReadiness {
  status: 'ok' | 'degraded'
  service: string
  timestamp: string
  dependencies: Record<'database' | 'n8n', 'up' | 'down' | 'not_configured'>
}

export const getBackendHealth = () => apiGet<BackendHealth>('/health')
export const getBackendReadiness = () => apiGet<BackendReadiness>('/health/ready')

/** فحص صحة الواجهة نفسها (ملف ثابت يخدمه Vite/الخادم الساكن). */
export async function getFrontendHealth(): Promise<{ status: string; service: string }> {
  const response = await fetch('/health.json', { signal: AbortSignal.timeout(4000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}
