import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from '../config/env'

export const supabaseBrowserClient: SupabaseClient | null =
  env.supabaseUrl && env.supabasePublishableKey
    ? createClient(env.supabaseUrl, env.supabasePublishableKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      })
    : null

/**
 * يستخرج رمز استعادة كلمة المرور من رابط إعادة التوجيه الخاص بـ Supabase
 * (#access_token=...&type=recovery أو ?code=...) ويمسحه فوراً من شريط العنوان لحمايته.
 */
export async function resolvePasswordRecoveryTokenFromUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null

  const hash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : ''
  if (hash) {
    const hashParams = new URLSearchParams(hash)
    const accessToken = hashParams.get('access_token')
    const tokenType = hashParams.get('type')
    if (accessToken && (!tokenType || tokenType === 'recovery')) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      )
      return accessToken
    }
  }

  const searchParams = new URLSearchParams(window.location.search)
  const queryToken = searchParams.get('access_token')
  if (queryToken) {
    searchParams.delete('access_token')
    searchParams.delete('refresh_token')
    searchParams.delete('type')
    const nextSearch = searchParams.toString()
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`,
    )
    return queryToken
  }

  const pkceCode = searchParams.get('code')
  if (pkceCode && supabaseBrowserClient) {
    searchParams.delete('code')
    const nextSearch = searchParams.toString()
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`,
    )
    const { data, error } =
      await supabaseBrowserClient.auth.exchangeCodeForSession(pkceCode)
    if (!error && data.session?.access_token) {
      return data.session.access_token
    }
  }

  return null
}
