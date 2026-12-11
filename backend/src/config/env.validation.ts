import Joi from 'joi';

/**
 * التحقق من متغيرات البيئة عند الإقلاع.
 * جميع متغيرات التكامل اختيارية في هذه المرحلة: غيابها لا يوقف الخادم،
 * بل يظهر كحالة `not_configured` في فحص الجاهزية.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  CORS_ORIGIN: Joi.string().default('http://localhost:5173'),

  DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).optional().allow(''),
  SUPABASE_URL: Joi.string().uri().optional().allow(''),
  SUPABASE_ANON_KEY: Joi.string().optional().allow(''),
  SUPABASE_SERVICE_ROLE_KEY: Joi.string().optional().allow(''),

  N8N_BASE_URL: Joi.string().uri().default('http://localhost:5678'),
  N8N_WEBHOOK_SECRET: Joi.string().optional().allow(''),

  GEMINI_API_KEY: Joi.string().optional().allow(''),
}).unknown(true);
