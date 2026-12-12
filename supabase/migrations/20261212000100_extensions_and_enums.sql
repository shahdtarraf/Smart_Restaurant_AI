-- ============================================================================
-- Migration: 20261212000100_extensions_and_enums.sql
-- Project  : Smart Restaurant AI Workflow System (Phase 2 Database Foundation)
-- Purpose  : Extensions in dedicated `extensions` schema, standalone-Postgres
--            compatibility shim (no-op on Supabase Cloud), domain ENUM types,
--            and shared updated_at trigger helper with pinned search_path.
-- ============================================================================

-- 1. Dedicated Extensions Schema & Required Extensions (Supabase Best Practice)
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO PUBLIC;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- 2. Safe Compatibility Shim for Standalone PostgreSQL 16/17 (No-op on Supabase Cloud)
-- On Supabase Cloud, roles (anon, authenticated, service_role) and schema `auth`
-- (owned by supabase_admin with auth.uid() and auth.role()) already exist, so none
-- of these branches execute or emit privilege warnings.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND p.proname = 'uid'
  ) THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.uid()
      RETURNS uuid
      LANGUAGE sql
      STABLE
      SET search_path = pg_catalog, public, pg_temp
      AS $body$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim.sub', true), ''),
          (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
        )::uuid;
      $body$;
    $fn$;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND p.proname = 'role'
  ) THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.role()
      RETURNS text
      LANGUAGE sql
      STABLE
      SET search_path = pg_catalog, public, pg_temp
      AS $body$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claim.role', true), ''),
          (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
          current_user::text
        );
      $body$;
    $fn$;
  END IF;
END
$$;

-- 3. Domain ENUM Types

-- Six mandatory system roles
CREATE TYPE public.user_role AS ENUM (
  'customer',
  'receptionist',
  'kitchen_staff',
  'inventory_officer',
  'manager',
  'owner'
);

CREATE TYPE public.account_status AS ENUM (
  'active',
  'locked',
  'suspended',
  'inactive'
);

CREATE TYPE public.staff_department AS ENUM (
  'front_desk',
  'kitchen',
  'inventory',
  'management',
  'executive'
);

CREATE TYPE public.employment_type AS ENUM (
  'full_time',
  'part_time'
);

CREATE TYPE public.measurement_unit AS ENUM (
  'kg',
  'g',
  'liter',
  'ml',
  'piece',
  'portion',
  'pack'
);

CREATE TYPE public.stock_level_status AS ENUM (
  'normal',
  'low',
  'critical',
  'out_of_stock'
);

CREATE TYPE public.inventory_tx_type AS ENUM (
  'initial_stock',
  'restock',
  'reservation',
  'consumption',
  'release',
  'waste',
  'adjustment'
);

CREATE TYPE public.suggestion_status AS ENUM (
  'pending',
  'approved',
  'ordered',
  'received',
  'rejected'
);

CREATE TYPE public.table_zone AS ENUM (
  'indoor',
  'outdoor'
);

-- Physical table status (strictly independent from reservation_status)
CREATE TYPE public.restaurant_table_status AS ENUM (
  'available',
  'reserved',
  'occupied',
  'cleaning',
  'out_of_service'
);

-- Reservation lifecycle status (strictly independent from restaurant_table_status)
CREATE TYPE public.reservation_status AS ENUM (
  'pending',
  'confirmed',
  'reminded',
  'seated',
  'completed',
  'cancelled',
  'no_show'
);

CREATE TYPE public.waitlist_status AS ENUM (
  'waiting',
  'notified',
  'seated',
  'expired',
  'cancelled'
);

CREATE TYPE public.order_type AS ENUM (
  'dine_in',
  'takeaway'
);

-- Operational order preparation lifecycle (strictly independent from order_payment_status)
CREATE TYPE public.order_lifecycle_status AS ENUM (
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled'
);

-- Financial settlement state on an order (strictly independent from order_lifecycle_status)
CREATE TYPE public.order_payment_status AS ENUM (
  'unpaid',
  'pending',
  'partially_paid',
  'paid',
  'failed',
  'refunded'
);

-- Guards inventory reservation -> consumption / release transitions to prevent double deduction
CREATE TYPE public.inventory_commitment_state AS ENUM (
  'none',
  'reserved',
  'consumed',
  'released'
);

CREATE TYPE public.order_item_status AS ENUM (
  'pending',
  'preparing',
  'ready',
  'served',
  'cancelled'
);

CREATE TYPE public.invoice_lifecycle_status AS ENUM (
  'draft',
  'issued',
  'paid',
  'void',
  'refunded'
);

CREATE TYPE public.payment_method_type AS ENUM (
  'cash',
  'card',
  'electronic'
);

CREATE TYPE public.payment_tx_status AS ENUM (
  'pending',
  'succeeded',
  'failed',
  'refunded'
);

CREATE TYPE public.sentiment_category AS ENUM (
  'positive',
  'neutral',
  'negative'
);

CREATE TYPE public.schedule_period_type AS ENUM (
  'daily',
  'weekly',
  'monthly'
);

CREATE TYPE public.schedule_lifecycle_status AS ENUM (
  'draft',
  'published',
  'archived'
);

CREATE TYPE public.shift_lifecycle_status AS ENUM (
  'scheduled',
  'confirmed',
  'in_progress',
  'completed',
  'absent',
  'swapped',
  'cancelled'
);

CREATE TYPE public.swap_request_status AS ENUM (
  'pending_peer',
  'pending_manager',
  'approved',
  'rejected',
  'cancelled'
);

CREATE TYPE public.notification_category AS ENUM (
  'order_update',
  'order_delay_sla',
  'kitchen_alert',
  'low_stock_alert',
  'stockout_alert',
  'reservation_confirmation',
  'reservation_reminder',
  'waitlist_alert',
  'payment_receipt',
  'negative_review_alert',
  'shift_published',
  'shift_swap_update',
  'system_alert'
);

CREATE TYPE public.notification_channel AS ENUM (
  'in_app',
  'email',
  'push'
);

CREATE TYPE public.notification_delivery_status AS ENUM (
  'queued',
  'sent',
  'failed',
  'suppressed'
);

CREATE TYPE public.report_category AS ENUM (
  'sales',
  'performance',
  'inventory',
  'financial',
  'ai_insights'
);

CREATE TYPE public.report_export_format AS ENUM (
  'pdf',
  'excel',
  'json'
);

CREATE TYPE public.ai_decision_source AS ENUM (
  'gemini',
  'deterministic_fallback',
  'statistical_rule'
);

CREATE TYPE public.recommendation_strategy AS ENUM (
  'personalized_history',
  'popular_fallback',
  'out_of_stock_substitute',
  'category_affinity'
);

CREATE TYPE public.recommendation_action AS ENUM (
  'impression',
  'clicked',
  'added_to_cart',
  'ordered',
  'dismissed'
);

-- 4. Shared updated_at Trigger Function (explicit search_path satisfies Supabase Lint 0011)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
