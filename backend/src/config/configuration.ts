export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigin: string;
  database: { url: string | null };
  supabase: {
    url: string | null;
    anonKey: string | null;
    serviceRoleKey: string | null;
  };
  n8n: { baseUrl: string; webhookSecret: string | null };
  gemini: { apiKey: string | null };
}

const emptyToNull = (value: string | undefined): string | null =>
  value && value.trim() !== '' ? value : null;

export default (): AppConfig => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  database: { url: emptyToNull(process.env.DATABASE_URL) },
  supabase: {
    url: emptyToNull(process.env.SUPABASE_URL),
    anonKey: emptyToNull(process.env.SUPABASE_ANON_KEY),
    serviceRoleKey: emptyToNull(process.env.SUPABASE_SERVICE_ROLE_KEY),
  },
  n8n: {
    baseUrl: process.env.N8N_BASE_URL ?? 'http://localhost:5678',
    webhookSecret: emptyToNull(process.env.N8N_WEBHOOK_SECRET),
  },
  gemini: { apiKey: emptyToNull(process.env.GEMINI_API_KEY) },
});
