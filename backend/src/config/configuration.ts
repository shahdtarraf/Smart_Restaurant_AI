export type DatabaseSslMode = 'auto' | 'true' | 'false';
export type BillingRoundingPolicy =
  | 'half_up'
  | 'nearest_50'
  | 'nearest_100'
  | 'floor'
  | 'ceil';
export type ConfigurablePaymentMethod =
  | 'cash'
  | 'card'
  | 'electronic'
  | 'bank_transfer'
  | 'other';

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
  n8n: {
    baseUrl: string;
    webhookBaseUrl: string;
    webhookSecret: string | null;
    webhookTimeoutMs: number;
    webhookReplayWindowSeconds: number;
  };
  automation: {
    enabled: boolean;
    retryLimit: number;
    retryDelayMs: number;
  };
  gemini: {
    apiKey: string | null;
    model: string;
    requestTimeoutMs: number;
    maxOutputTokens: number;
    dailyRequestLimit: number;
    perUserMinuteLimit: number;
  };
  scheduling: {
    enabled: boolean;
    maxDailyShiftHours: number;
    minRestHoursBetweenShifts: number;
  };
  orders: {
    defaultTaxRatePct: number;
    kdsWarningThresholdPct: number;
    kdsCriticalDelayMinutes: number;
  };
  restaurant: {
    nameAr: string;
    nameEn: string;
    addressAr: string;
    phone: string;
    taxNumber: string | null;
    timezone: string;
  };
  reservations: {
    defaultDurationMinutes: number;
    minDurationMinutes: number;
    maxDurationMinutes: number;
    defaultGraceMinutes: number;
    defaultWaitTurnMinutes: number;
    waitlistNotifyExpiryMinutes: number;
  };
  billing: {
    currencyCode: string;
    currencyPrecision: number;
    taxRatePct: number;
    pricesIncludeTax: boolean;
    roundingPolicy: BillingRoundingPolicy;
    maxDiscountPct: number;
    enabledPaymentMethods: ConfigurablePaymentMethod[];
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

const VALID_ROUNDING_POLICIES: readonly BillingRoundingPolicy[] = [
  'half_up',
  'nearest_50',
  'nearest_100',
  'floor',
  'ceil',
];

const parseRoundingPolicy = (
  value: string | undefined,
): BillingRoundingPolicy => {
  const normalized = value?.trim().toLowerCase() as
    | BillingRoundingPolicy
    | undefined;
  return normalized && VALID_ROUNDING_POLICIES.includes(normalized)
    ? normalized
    : 'half_up';
};

const VALID_PAYMENT_METHODS: readonly ConfigurablePaymentMethod[] = [
  'cash',
  'card',
  'electronic',
  'bank_transfer',
  'other',
];

const parsePaymentMethods = (
  value: string | undefined,
): ConfigurablePaymentMethod[] => {
  if (!value || value.trim() === '') {
    return ['cash', 'card', 'electronic', 'bank_transfer', 'other'];
  }
  const parsed = value
    .split(',')
    .map((m) => m.trim().toLowerCase())
    .filter((m): m is ConfigurablePaymentMethod =>
      (VALID_PAYMENT_METHODS as readonly string[]).includes(m),
    );
  const unique = [...new Set(parsed)];
  return unique.length > 0 ? unique : ['cash', 'card', 'electronic'];
};

export default (): AppConfig => {
  const orderTaxRatePct = Number(process.env.ORDER_TAX_RATE_PCT ?? 0);
  const billingTaxRateRaw = process.env.BILLING_TAX_RATE_PCT;
  const billingTaxRatePct =
    billingTaxRateRaw !== undefined && billingTaxRateRaw.trim() !== ''
      ? Number(billingTaxRateRaw)
      : orderTaxRatePct;

  return {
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
    n8n: (() => {
      const baseUrl = (process.env.N8N_BASE_URL ?? 'http://localhost:5678')
        .trim()
        .replace(/\/$/, '');
      const webhookBaseUrl = (
        emptyToNull(process.env.N8N_WEBHOOK_BASE_URL) ?? `${baseUrl}/webhook`
      ).replace(/\/$/, '');
      return {
        baseUrl,
        webhookBaseUrl,
        webhookSecret: emptyToNull(process.env.N8N_WEBHOOK_SECRET),
        webhookTimeoutMs: Number(process.env.N8N_WEBHOOK_TIMEOUT_MS ?? 8000),
        webhookReplayWindowSeconds: Number(
          process.env.N8N_WEBHOOK_REPLAY_WINDOW_SECONDS ?? 300,
        ),
      };
    })(),
    automation: {
      enabled:
        (process.env.AUTOMATION_ENABLED ?? 'true').trim().toLowerCase() !==
        'false',
      retryLimit: Number(process.env.AUTOMATION_RETRY_LIMIT ?? 3),
      retryDelayMs: Number(process.env.AUTOMATION_RETRY_DELAY_MS ?? 1000),
    },
    gemini: {
      apiKey: emptyToNull(process.env.GEMINI_API_KEY),
      model: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
      requestTimeoutMs: Number(process.env.GEMINI_REQUEST_TIMEOUT_MS ?? 25000),
      maxOutputTokens: Number(process.env.GEMINI_MAX_OUTPUT_TOKENS ?? 2048),
      dailyRequestLimit: Number(process.env.GEMINI_DAILY_REQUEST_LIMIT ?? 200),
      perUserMinuteLimit: Number(
        process.env.GEMINI_PER_USER_MINUTE_LIMIT ?? 15,
      ),
    },
    scheduling: {
      enabled:
        (process.env.STAFF_SCHEDULING_ENABLED ?? 'true')
          .trim()
          .toLowerCase() !== 'false',
      maxDailyShiftHours: Number(process.env.STAFF_MAX_DAILY_SHIFT_HOURS ?? 12),
      minRestHoursBetweenShifts: Number(
        process.env.STAFF_MIN_REST_HOURS_BETWEEN_SHIFTS ?? 8,
      ),
    },
    orders: {
      defaultTaxRatePct: orderTaxRatePct,
      kdsWarningThresholdPct: Number(
        process.env.KDS_WARNING_THRESHOLD_PCT ?? 80,
      ),
      kdsCriticalDelayMinutes: Number(
        process.env.KDS_CRITICAL_DELAY_MINUTES ?? 5,
      ),
    },
    restaurant: {
      nameAr: process.env.RESTAURANT_NAME_AR?.trim() || 'مطعم الذكاء المتكامل',
      nameEn: process.env.RESTAURANT_NAME_EN?.trim() || 'Smart Restaurant AI',
      addressAr:
        process.env.RESTAURANT_ADDRESS_AR?.trim() ||
        'دمشق — الجمهورية العربية السورية',
      phone: process.env.RESTAURANT_PHONE?.trim() || '+963-11-0000000',
      taxNumber: emptyToNull(process.env.RESTAURANT_TAX_NUMBER),
      timezone: process.env.RESTAURANT_TIMEZONE?.trim() || 'Asia/Damascus',
    },
    reservations: {
      defaultDurationMinutes: Number(
        process.env.RESERVATION_DEFAULT_DURATION_MINUTES ?? 90,
      ),
      minDurationMinutes: Number(
        process.env.RESERVATION_MIN_DURATION_MINUTES ?? 30,
      ),
      maxDurationMinutes: Number(
        process.env.RESERVATION_MAX_DURATION_MINUTES ?? 240,
      ),
      defaultGraceMinutes: Number(
        process.env.RESERVATION_DEFAULT_GRACE_MINUTES ?? 15,
      ),
      defaultWaitTurnMinutes: Number(
        process.env.WAITLIST_DEFAULT_TURN_MINUTES ?? 45,
      ),
      waitlistNotifyExpiryMinutes: Number(
        process.env.WAITLIST_NOTIFY_EXPIRY_MINUTES ?? 15,
      ),
    },
    billing: {
      currencyCode: (
        process.env.BILLING_CURRENCY_CODE?.trim() || 'SYP'
      ).toUpperCase(),
      currencyPrecision: Number(process.env.BILLING_CURRENCY_PRECISION ?? 2),
      taxRatePct: billingTaxRatePct,
      pricesIncludeTax:
        (process.env.BILLING_PRICES_INCLUDE_TAX ?? 'false')
          .trim()
          .toLowerCase() === 'true',
      roundingPolicy: parseRoundingPolicy(process.env.BILLING_ROUNDING_POLICY),
      maxDiscountPct: Number(process.env.BILLING_MAX_DISCOUNT_PCT ?? 50),
      enabledPaymentMethods: parsePaymentMethods(
        process.env.BILLING_ENABLED_PAYMENT_METHODS,
      ),
    },
  };
};
