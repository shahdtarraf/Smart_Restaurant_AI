-- ============================================================================
-- OPTIONAL / PENDING APPROVAL MIGRATION PROPOSAL — DO NOT APPLY AUTOMATICALLY
-- Project : Smart Restaurant AI Workflow System (Phase 8 Optional Enhancements)
-- Status  : PENDING EXPLICIT OWNER APPROVAL (NOT deployed to Supabase Production)
--
-- ملاحظة هامة:
-- كافة وحدات المرحلة الثامنة تعمل حالياً بنسبة 100% فوق الترحيلات الخمسة المنشورة
-- دون أي حاجة لتطبيق هذا الملف. يُقدَّم هذا الملف فقط كمقترح تنظيمي اختياري
-- في حال رغب المالك مستقبلاً في فصل تفضيلات الإشعارات وقوالب الورديات وصندوق
-- الإرسال (Outbox) في جداول مستقلة مع سياسات RLS خاصة بها.
--
-- المخاطر المحتملة عند التطبيق:
-- - منخفضة (عمليات إضافية Additive فقط: CREATE TABLE IF NOT EXISTS + RLS + Indexes).
-- - لا يعدّل ولا يحذف أي جدول أو عمود أو دالة من الترحيلات الخمسة المنشورة.
-- ============================================================================

BEGIN;

-- 1. جدول مستقل لتفضيلات الإشعارات لكل مستخدم (اختياري)
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  in_app_enabled boolean NOT NULL DEFAULT true,
  muted_types public.notification_category[] NOT NULL DEFAULT '{}',
  min_priority varchar(16) NOT NULL DEFAULT 'low'
    CHECK (min_priority IN ('low', 'normal', 'high', 'urgent')),
  external_email_consent boolean NOT NULL DEFAULT false,
  external_sms_consent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. جدول مستقل لقوالب الورديات القابلة لإعادة الاستخدام (اختياري)
CREATE TABLE IF NOT EXISTS public.shift_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_ar text NOT NULL CHECK (char_length(btrim(name_ar)) >= 2),
  start_time time NOT NULL,
  end_time time NOT NULL,
  crosses_midnight boolean NOT NULL DEFAULT false,
  department public.staff_department NOT NULL,
  default_role public.user_role NOT NULL,
  station text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. جدول Outbox مخصص لأحداث الأتمتة عالية الكثافة (اختياري)
CREATE TABLE IF NOT EXISTS public.automation_event_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type varchar(64) NOT NULL,
  idempotency_key varchar(160) NOT NULL UNIQUE,
  entity_type varchar(48) NOT NULL,
  entity_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivered', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_outbox_retry
  ON public.automation_event_outbox (status, next_retry_at)
  WHERE status IN ('pending', 'failed');

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_event_outbox ENABLE ROW LEVEL SECURITY;

CREATE POLICY pol_notif_prefs_own
  ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = public.current_app_user_id())
  WITH CHECK (user_id = public.current_app_user_id());

CREATE POLICY pol_shift_templates_read
  ON public.shift_templates FOR SELECT TO authenticated
  USING (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_shift_templates_manage
  ON public.shift_templates FOR ALL TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_automation_outbox_admin
  ON public.automation_event_outbox FOR SELECT TO authenticated
  USING (public.has_any_role('manager', 'owner'));

GRANT ALL PRIVILEGES ON
  public.notification_preferences,
  public.shift_templates,
  public.automation_event_outbox
TO service_role;

COMMIT;

-- ============================================================================
-- خطة التراجع الآمن (Rollback Plan):
-- BEGIN;
--   DROP TABLE IF EXISTS public.automation_event_outbox;
--   DROP TABLE IF EXISTS public.shift_templates;
--   DROP TABLE IF EXISTS public.notification_preferences;
-- COMMIT;
-- ============================================================================
