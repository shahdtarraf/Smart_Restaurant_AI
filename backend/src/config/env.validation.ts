import Joi from 'joi';

/**
 * التحقق من متغيرات البيئة عند الإقلاع.
 * - `DATABASE_URL`: اتصال وقت التشغيل للخادم المستمر (يفضل Session Pooler على 5432 متى سمحت الشبكة، ويدعم 6543 كبديل متوافق).
 * - `MIGRATION_DATABASE_URL`: اتصال منفصل اختياري مخصص حصراً لعمليات ترحيل المخطط (يُمنع استخدام المنفذ 6543 فيه).
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  CORS_ORIGIN: Joi.string().default('http://localhost:5173'),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .optional()
    .allow(''),
  MIGRATION_DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .pattern(/^(?!.*:6543(?:\/|\?|$)).*$/, {
      name: 'session-or-direct-migration-port',
    })
    .optional()
    .allow('')
    .messages({
      'string.pattern.name':
        'MIGRATION_DATABASE_URL must use Session Pooler or Direct port 5432 (never Transaction Pooler port 6543)',
    }),
  DATABASE_SSL: Joi.string()
    .valid('auto', 'true', 'false')
    .default('auto'),

  SUPABASE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .optional()
    .allow(''),
  SUPABASE_PUBLISHABLE_KEY: Joi.string()
    .pattern(/^(?!sb_secret_).*$/, { name: 'non-secret publishable key' })
    .optional()
    .allow('')
    .messages({
      'string.pattern.name':
        'SUPABASE_PUBLISHABLE_KEY must not contain a secret key (sb_secret_*)',
    }),
  SUPABASE_SECRET_KEY: Joi.string().optional().allow(''),

  // توافق رجعي اختياري مع التسمية القديمة إن وُجدت
  SUPABASE_ANON_KEY: Joi.string().optional().allow(''),
  SUPABASE_SERVICE_ROLE_KEY: Joi.string().optional().allow(''),

  N8N_BASE_URL: Joi.string().uri().default('http://localhost:5678'),
  N8N_WEBHOOK_BASE_URL: Joi.string().uri().optional().allow(''),
  N8N_WEBHOOK_SECRET: Joi.string().optional().allow(''),
  N8N_WEBHOOK_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(8000),
  N8N_WEBHOOK_REPLAY_WINDOW_SECONDS: Joi.number()
    .integer()
    .min(30)
    .max(3600)
    .default(300),

  AUTOMATION_ENABLED: Joi.boolean().default(true),
  AUTOMATION_RETRY_LIMIT: Joi.number().integer().min(0).max(10).default(3),
  AUTOMATION_RETRY_DELAY_MS: Joi.number()
    .integer()
    .min(100)
    .max(30000)
    .default(1000),

  GEMINI_API_KEY: Joi.string().optional().allow(''),
  GEMINI_MODEL: Joi.string().trim().max(80).default('gemini-2.5-flash'),
  GEMINI_REQUEST_TIMEOUT_MS: Joi.number()
    .integer()
    .min(3000)
    .max(120000)
    .default(25000),
  GEMINI_MAX_OUTPUT_TOKENS: Joi.number()
    .integer()
    .min(256)
    .max(8192)
    .default(2048),
  GEMINI_DAILY_REQUEST_LIMIT: Joi.number()
    .integer()
    .min(1)
    .max(10000)
    .default(200),
  GEMINI_PER_USER_MINUTE_LIMIT: Joi.number()
    .integer()
    .min(1)
    .max(120)
    .default(15),

  STAFF_SCHEDULING_ENABLED: Joi.boolean().default(true),
  STAFF_MAX_DAILY_SHIFT_HOURS: Joi.number().min(4).max(16).default(12),
  STAFF_MIN_REST_HOURS_BETWEEN_SHIFTS: Joi.number().min(0).max(24).default(8),

  ORDER_TAX_RATE_PCT: Joi.number().min(0).max(50).default(0),
  KDS_WARNING_THRESHOLD_PCT: Joi.number().min(50).max(100).default(80),
  KDS_CRITICAL_DELAY_MINUTES: Joi.number().min(1).max(120).default(5),

  RESTAURANT_NAME_AR: Joi.string().trim().max(120).default('مطعم الذكاء المتكامل'),
  RESTAURANT_NAME_EN: Joi.string().trim().max(120).default('Smart Restaurant AI'),
  RESTAURANT_ADDRESS_AR: Joi.string()
    .trim()
    .max(200)
    .default('دمشق — الجمهورية العربية السورية'),
  RESTAURANT_PHONE: Joi.string().trim().max(40).default('+963-11-0000000'),
  RESTAURANT_TAX_NUMBER: Joi.string().trim().max(64).optional().allow(''),
  RESTAURANT_TIMEZONE: Joi.string().trim().max(64).default('Asia/Damascus'),

  RESERVATION_DEFAULT_DURATION_MINUTES: Joi.number()
    .integer()
    .min(30)
    .max(240)
    .default(90),
  RESERVATION_MIN_DURATION_MINUTES: Joi.number()
    .integer()
    .min(15)
    .max(120)
    .default(30),
  RESERVATION_MAX_DURATION_MINUTES: Joi.number()
    .integer()
    .min(60)
    .max(480)
    .default(240),
  RESERVATION_DEFAULT_GRACE_MINUTES: Joi.number()
    .integer()
    .min(5)
    .max(60)
    .default(15),
  WAITLIST_DEFAULT_TURN_MINUTES: Joi.number()
    .integer()
    .min(15)
    .max(180)
    .default(45),
  WAITLIST_NOTIFY_EXPIRY_MINUTES: Joi.number()
    .integer()
    .min(5)
    .max(60)
    .default(15),

  BILLING_CURRENCY_CODE: Joi.string()
    .trim()
    .length(3)
    .uppercase()
    .default('SYP'),
  BILLING_CURRENCY_PRECISION: Joi.number().integer().valid(0, 2).default(2),
  BILLING_TAX_RATE_PCT: Joi.number().min(0).max(50).optional().allow(''),
  BILLING_PRICES_INCLUDE_TAX: Joi.boolean().default(false),
  BILLING_ROUNDING_POLICY: Joi.string()
    .valid('half_up', 'nearest_50', 'nearest_100', 'floor', 'ceil')
    .default('half_up'),
  BILLING_MAX_DISCOUNT_PCT: Joi.number().min(0).max(100).default(50),
  BILLING_ENABLED_PAYMENT_METHODS: Joi.string()
    .trim()
    .default('cash,card,electronic,bank_transfer,other'),
}).unknown(true);
