const nonEmpty = (value: string | undefined): string | undefined =>
  value && value.trim() !== '' ? value.trim() : undefined

export const env = {
  apiBaseUrl: nonEmpty(import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1',
  supabaseUrl: nonEmpty(import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '',
  supabasePublishableKey:
    nonEmpty(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
    nonEmpty(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ??
    '',
}
