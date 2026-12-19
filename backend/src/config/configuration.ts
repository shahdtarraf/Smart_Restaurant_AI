export type DatabaseSslMode = 'auto' | 'true' | 'false';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigin: string;
  database: {
    /** اتصال وقت التشغيل لخادم NestJS المستمر (Session Pooler 5432 مفضل، أو Transaction Pooler 6543 عند حجب 5432). */
    url: string | null;
    /** اتصال منفصل مخصص حصراً لأدوات ترحيل المخطط (Direct/Session Pooler 5432 — لا يُستخدم في Pool وقت التشغيل). */
    migrationUrl: string | null;
    ssl: DatabaseSslMode;
  };
  supabase: {
    url: string | null;
    publishableKey: string | null;
    secretKey: string | null;
  };
  n8n: { baseUrl: string; webhookSecret: string | null };
  gemini: { apiKey: string | null };
  orders: {
    defaultTaxRatePct: number;
    kdsWarningThresholdPct: number;
    kdsCriticalDelayMinutes: number;
  };
}

const emptyToNull = (value: string | undefined): string | null =>
  value && value.trim() !== '' ? value.trim() : null;

const parseSslMode = (value: string | undefined): DatabaseSslMode => {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'true' || normalized === 'false') {
    return normalized;
  }
  return 'auto';
};

export default (): AppConfig => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  database: {
    url: emptyToNull(process.env.DATABASE_URL),
    migrationUrl: emptyToNull(process.env.MIGRATION_DATABASE_URL),
    ssl: parseSslMode(process.env.DATABASE_SSL),
  },
  supabase: {
    url: emptyToNull(process.env.SUPABASE_URL),
    publishableKey:
      emptyToNull(process.env.SUPABASE_PUBLISHABLE_KEY) ??
      emptyToNull(process.env.SUPABASE_ANON_KEY),
    secretKey:
      emptyToNull(process.env.SUPABASE_SECRET_KEY) ??
      emptyToNull(process.env.SUPABASE_SERVICE_ROLE_KEY),
  },
  n8n: {
    baseUrl: process.env.N8N_BASE_URL ?? 'http://localhost:5678',
    webhookSecret: emptyToNull(process.env.N8N_WEBHOOK_SECRET),
  },
  gemini: { apiKey: emptyToNull(process.env.GEMINI_API_KEY) },
  orders: {
    defaultTaxRatePct: Number(process.env.ORDER_TAX_RATE_PCT ?? 0),
    kdsWarningThresholdPct: Number(process.env.KDS_WARNING_THRESHOLD_PCT ?? 80),
    kdsCriticalDelayMinutes: Number(
      process.env.KDS_CRITICAL_DELAY_MINUTES ?? 5,
    ),
  },
});
