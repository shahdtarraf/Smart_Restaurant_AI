import { useSyncExternalStore } from 'react'

type RouteListener = () => void
const routeListeners = new Set<RouteListener>()

function notifyRouteChange(): void {
  for (const listener of routeListeners) {
    listener()
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', notifyRouteChange)
}

export function navigateTo(to: string, options?: { replace?: boolean }): void {
  if (typeof window === 'undefined') return
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (current === to) return

  if (options?.replace) {
    window.history.replaceState(null, '', to)
  } else {
    window.history.pushState(null, '', to)
  }
  notifyRouteChange()
  window.scrollTo({ top: 0, behavior: 'instant' })
}

function subscribeRoute(callback: RouteListener): () => void {
  routeListeners.add(callback)
  return () => {
    routeListeners.delete(callback)
  }
}

function getLocationSnapshot(): string {
  if (typeof window === 'undefined') return '/'
  return `${window.location.pathname}${window.location.search}`
}

export interface RouterLocation {
  pathname: string
  search: string
}

export function useLocationPath(): RouterLocation {
  const full = useSyncExternalStore(subscribeRoute, getLocationSnapshot, () => '/')
  const qIdx = full.indexOf('?')
  if (qIdx === -1) {
    return { pathname: full || '/', search: '' }
  }
  return {
    pathname: full.slice(0, qIdx) || '/',
    search: full.slice(qIdx),
  }
}
