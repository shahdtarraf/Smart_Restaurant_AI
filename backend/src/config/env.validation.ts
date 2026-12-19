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
  N8N_WEBHOOK_SECRET: Joi.string().optional().allow(''),

  GEMINI_API_KEY: Joi.string().optional().allow(''),

  ORDER_TAX_RATE_PCT: Joi.number().min(0).max(50).default(0),
  KDS_WARNING_THRESHOLD_PCT: Joi.number().min(50).max(100).default(80),
  KDS_CRITICAL_DELAY_MINUTES: Joi.number().min(1).max(120).default(5),
}).unknown(true);
