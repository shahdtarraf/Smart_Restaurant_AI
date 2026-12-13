const nonEmpty = (value: string | undefined): string | undefined =>
  value && value.trim() !== '' ? value.trim() : undefined

const rawPublishableKey =
  nonEmpty(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  nonEmpty(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ??
  ''

if (rawPublishableKey.startsWith('sb_secret_')) {
  throw new Error(
    'SECURITY_VIOLATION: Supabase Secret Key must never be configured in frontend environment variables.',
  )
}

export const env = {
  apiBaseUrl: nonEmpty(import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1',
  supabaseUrl: nonEmpty(import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '',
  supabasePublishableKey: rawPublishableKey,
}
