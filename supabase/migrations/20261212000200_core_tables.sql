-- ============================================================================
-- Migration: 20261212000200_core_tables.sql
-- Project  : Smart Restaurant AI Workflow System (Phase 2 Database Foundation)
-- Purpose  : Create all 27 normalized (3NF) tables with primary keys,
--            foreign keys, exact numeric types, domain CHECK constraints,
--            GiST exclusion constraints, and updated_at triggers.
-- ============================================================================

-- ============================================================================
-- 1. users — Unified identity across all 6 roles (UC-01)
-- ============================================================================
CREATE TABLE public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE,
  email varchar(255) NOT NULL UNIQUE CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone varchar(32),
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) >= 2),
  role public.user_role NOT NULL DEFAULT 'customer',
  account_status public.account_status NOT NULL DEFAULT 'active',
  failed_login_attempts integer NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until timestamptz,
  notifications_enabled boolean NOT NULL DEFAULT true,
  preferred_language varchar(8) NOT NULL DEFAULT 'ar',
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. menu_categories — Structured menu categories (UC-02)
-- ============================================================================
CREATE TABLE public.menu_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug varchar(64) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9_-]+$'),
  name_ar text NOT NULL CHECK (char_length(btrim(name_ar)) >= 2),
  name_en text,
  description_ar text,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. customer_profiles — 1:1 extension for customer preferences & loyalty
-- ============================================================================
CREATE TABLE public.customer_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  favorite_category_id uuid REFERENCES public.menu_categories(id) ON DELETE SET NULL,
  dietary_preferences text[] NOT NULL DEFAULT '{}',
  allergies text[] NOT NULL DEFAULT '{}',
  default_seating_zone public.table_zone NOT NULL DEFAULT 'indoor',
  loyalty_points integer NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  total_orders_count integer NOT NULL DEFAULT 0 CHECK (total_orders_count >= 0),
  total_spent numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_spent >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. employees — 1:1 extension for staff employment, stations, and compensation
-- ============================================================================
CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
  employee_code varchar(24) NOT NULL UNIQUE,
  job_title text NOT NULL,
  department public.staff_department NOT NULL,
  kitchen_station text,
  employment_type public.employment_type NOT NULL DEFAULT 'full_time',
  salary_monthly numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (salary_monthly >= 0),
  hourly_rate numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (hourly_rate >= 0),
  max_weekly_hours numeric(5,2) NOT NULL DEFAULT 48.00 CHECK (max_weekly_hours > 0 AND max_weekly_hours <= 84),
  skills text[] NOT NULL DEFAULT '{}',
  hire_date date NOT NULL DEFAULT CURRENT_DATE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. employee_availability — Weekly or date-specific staff availability (UC-10)
-- ============================================================================
CREATE TABLE public.employee_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  day_of_week smallint CHECK (day_of_week BETWEEN 0 AND 6),
  specific_date date,
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_available boolean NOT NULL DEFAULT true,
  preference_weight smallint NOT NULL DEFAULT 1 CHECK (preference_weight BETWEEN 1 AND 5),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_availability_day_or_date CHECK (
    (day_of_week IS NOT NULL AND specific_date IS NULL)
    OR (day_of_week IS NULL AND specific_date IS NOT NULL)
  ),
  CONSTRAINT chk_availability_time_window CHECK (end_time > start_time)
);

-- ============================================================================
-- 6. menu_items — Dishes & beverages (UC-02, UC-05, UC-07, UC-14)
-- ============================================================================
CREATE TABLE public.menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.menu_categories(id) ON DELETE RESTRICT,
  sku varchar(32) NOT NULL UNIQUE,
  name_ar text NOT NULL CHECK (char_length(btrim(name_ar)) >= 2),
  name_en text,
  description_ar text,
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  prep_time_minutes integer NOT NULL CHECK (prep_time_minutes > 0 AND prep_time_minutes <= 240),
  calories integer CHECK (calories IS NULL OR calories >= 0),
  image_url text,
  tags text[] NOT NULL DEFAULT '{}',
  is_available boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  auto_disabled_reason text,
  average_rating numeric(3,2) NOT NULL DEFAULT 0.00 CHECK (average_rating >= 0 AND average_rating <= 5),
  ratings_count integer NOT NULL DEFAULT 0 CHECK (ratings_count >= 0),
  popularity_score numeric(8,3) NOT NULL DEFAULT 0.000 CHECK (popularity_score >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 7. ingredients — Master ingredient catalog (safe for menu BOM display)
-- ============================================================================
CREATE TABLE public.ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(32) NOT NULL UNIQUE,
  name_ar text NOT NULL CHECK (char_length(btrim(name_ar)) >= 2),
  name_en text,
  unit public.measurement_unit NOT NULL,
  unit_cost numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (unit_cost >= 0),
  storage_category text NOT NULL DEFAULT 'dry',
  allergen_info text,
  is_perishable boolean NOT NULL DEFAULT true,
  shelf_life_days integer CHECK (shelf_life_days IS NULL OR shelf_life_days > 0),
  supplier_name text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 8. inventory_stock — Live warehouse balances with non-negative invariants
-- ============================================================================
CREATE TABLE public.inventory_stock (
  ingredient_id uuid PRIMARY KEY REFERENCES public.ingredients(id) ON DELETE CASCADE,
  on_hand_qty numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (on_hand_qty >= 0),
  reserved_qty numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty),
  available_qty numeric(12,3) GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED,
  min_threshold numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (min_threshold >= 0),
  critical_threshold numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (critical_threshold >= 0 AND critical_threshold <= min_threshold),
  target_par_level numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (target_par_level >= min_threshold),
  stock_status public.stock_level_status NOT NULL DEFAULT 'normal',
  last_restocked_at timestamptz,
  last_counted_at timestamptz,
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 9. menu_item_ingredients — Bill of Materials / Recipes (BOM)
-- ============================================================================
CREATE TABLE public.menu_item_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity_required numeric(12,3) NOT NULL CHECK (quantity_required > 0),
  waste_factor_pct numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (waste_factor_pct >= 0 AND waste_factor_pct < 100),
  is_optional boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_menu_item_ingredient UNIQUE (menu_item_id, ingredient_id)
);

-- ============================================================================
-- 10. restaurant_tables — Physical dining tables (indoor/outdoor)
-- ============================================================================
CREATE TABLE public.restaurant_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_number integer NOT NULL UNIQUE CHECK (table_number > 0),
  label text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0 AND capacity <= 30),
  zone public.table_zone NOT NULL DEFAULT 'indoor',
  status public.restaurant_table_status NOT NULL DEFAULT 'available',
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 11. reservations — Advance table bookings with GiST anti-overlap constraint
-- ============================================================================
CREATE TABLE public.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  confirmation_code varchar(16) NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE SET NULL,
  party_size integer NOT NULL CHECK (party_size > 0 AND party_size <= 30),
  preferred_zone public.table_zone NOT NULL DEFAULT 'indoor',
  reserved_from timestamptz NOT NULL,
  reserved_until timestamptz NOT NULL,
  grace_period_minutes integer NOT NULL DEFAULT 15 CHECK (grace_period_minutes BETWEEN 5 AND 60),
  status public.reservation_status NOT NULL DEFAULT 'confirmed',
  reminder_sent_at timestamptz,
  seated_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  special_requests text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_reservation_time_window CHECK (reserved_until > reserved_from),
  CONSTRAINT excl_reservations_no_table_overlap EXCLUDE USING gist (
    table_id extensions.gist_uuid_ops WITH =,
    tstzrange(reserved_from, reserved_until, '[)') WITH &&
  ) WHERE (table_id IS NOT NULL AND status IN ('pending', 'confirmed', 'reminded', 'seated'))
);

-- ============================================================================
-- 12. waitlist_entries — Waitlist queue when tables are full (UC-08)
-- ============================================================================
CREATE TABLE public.waitlist_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  party_size integer NOT NULL CHECK (party_size > 0 AND party_size <= 30),
  preferred_zone public.table_zone NOT NULL DEFAULT 'indoor',
  requested_for timestamptz NOT NULL DEFAULT now(),
  estimated_wait_minutes integer CHECK (estimated_wait_minutes IS NULL OR estimated_wait_minutes >= 0),
  queue_position integer CHECK (queue_position IS NULL OR queue_position > 0),
  status public.waitlist_status NOT NULL DEFAULT 'waiting',
  assigned_table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE SET NULL,
  promoted_reservation_id uuid REFERENCES public.reservations(id) ON DELETE SET NULL,
  notified_at timestamptz,
  expires_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 13. orders — Order header (nullable table_id for takeaway; separated statuses)
-- ============================================================================
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number varchar(32) NOT NULL UNIQUE,
  customer_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT,
  reservation_id uuid REFERENCES public.reservations(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_chef_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  order_type public.order_type NOT NULL DEFAULT 'dine_in',
  order_status public.order_lifecycle_status NOT NULL DEFAULT 'pending',
  payment_status public.order_payment_status NOT NULL DEFAULT 'unpaid',
  inventory_state public.inventory_commitment_state NOT NULL DEFAULT 'none',
  priority_score numeric(6,2) NOT NULL DEFAULT 50.00 CHECK (priority_score >= 0 AND priority_score <= 1000),
  subtotal numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0 AND discount_amount <= subtotal),
  tax_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
  estimated_prep_minutes integer NOT NULL DEFAULT 15 CHECK (estimated_prep_minutes > 0),
  actual_prep_minutes integer CHECK (actual_prep_minutes IS NULL OR actual_prep_minutes >= 0),
  customer_notes text,
  cancellation_reason text,
  placed_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  prep_started_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  sla_breached_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_orders_table_required_for_dine_in CHECK (
    (order_type = 'dine_in' AND table_id IS NOT NULL)
    OR (order_type = 'takeaway')
  ),
  CONSTRAINT chk_orders_total_formula CHECK (
    total_amount = (subtotal - discount_amount + tax_amount)
  )
);

-- ============================================================================
-- 14. order_items — Line items within an order
-- ============================================================================
CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 100),
  unit_price numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  item_status public.order_item_status NOT NULL DEFAULT 'pending',
  special_instructions text,
  prepared_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  started_at timestamptz,
  ready_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 15. inventory_transactions — Immutable inventory audit ledger (UC-06)
-- ============================================================================
CREATE TABLE public.inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  transaction_type public.inventory_tx_type NOT NULL,
  quantity_delta numeric(12,3) NOT NULL CHECK (quantity_delta <> 0),
  on_hand_before numeric(12,3) NOT NULL CHECK (on_hand_before >= 0),
  on_hand_after numeric(12,3) NOT NULL CHECK (on_hand_after >= 0),
  reserved_before numeric(12,3) NOT NULL CHECK (reserved_before >= 0),
  reserved_after numeric(12,3) NOT NULL CHECK (reserved_after >= 0 AND reserved_after <= on_hand_after),
  unit_cost_snapshot numeric(10,2) CHECK (unit_cost_snapshot IS NULL OR unit_cost_snapshot >= 0),
  reference_order_id uuid REFERENCES public.orders(id) ON DELETE RESTRICT,
  performed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 16. purchase_suggestions — Automated/AI procurement recommendations (UC-06)
-- ============================================================================
CREATE TABLE public.purchase_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE CASCADE,
  current_available_qty numeric(12,3) NOT NULL CHECK (current_available_qty >= 0),
  projected_demand_qty numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (projected_demand_qty >= 0),
  suggested_qty numeric(12,3) NOT NULL CHECK (suggested_qty > 0),
  estimated_unit_cost numeric(10,2) NOT NULL DEFAULT 0.00 CHECK (estimated_unit_cost >= 0),
  estimated_cost numeric(12,2) GENERATED ALWAYS AS (ROUND(suggested_qty * estimated_unit_cost, 2)) STORED,
  urgency_score smallint NOT NULL DEFAULT 50 CHECK (urgency_score BETWEEN 1 AND 100),
  generation_source public.ai_decision_source NOT NULL DEFAULT 'statistical_rule',
  rationale_ar text NOT NULL,
  status public.suggestion_status NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 17. invoices — Electronic & printable invoices (UC-11)
-- ============================================================================
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number varchar(32) NOT NULL UNIQUE,
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  issued_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  subtotal numeric(12,2) NOT NULL CHECK (subtotal >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0 AND discount_amount <= subtotal),
  tax_rate_pct numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (tax_rate_pct >= 0 AND tax_rate_pct <= 100),
  tax_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount >= 0),
  currency_code char(3) NOT NULL DEFAULT 'SYP',
  status public.invoice_lifecycle_status NOT NULL DEFAULT 'issued',
  pdf_storage_path text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_invoices_total_formula CHECK (
    total_amount = (subtotal - discount_amount + tax_amount)
  )
);

-- ============================================================================
-- 18. payments — Multi-attempt payment settlements (cash / card / electronic)
-- ============================================================================
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  processed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  payment_method public.payment_method_type NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  status public.payment_tx_status NOT NULL DEFAULT 'pending',
  attempt_number integer NOT NULL DEFAULT 1 CHECK (attempt_number > 0),
  external_reference varchar(128),
  failure_reason text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 19. order_reviews — Overall order & service rating + sentiment (UC-14)
-- ============================================================================
CREATE TABLE public.order_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  service_rating smallint NOT NULL CHECK (service_rating BETWEEN 1 AND 5),
  overall_rating smallint NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  comment text,
  sentiment_label public.sentiment_category,
  sentiment_score numeric(4,3) CHECK (sentiment_score IS NULL OR (sentiment_score >= -1 AND sentiment_score <= 1)),
  requires_manager_followup boolean NOT NULL DEFAULT false,
  followed_up_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  followed_up_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 20. item_reviews — Dish-level rating (1..5 stars) updating menu averages
-- ============================================================================
CREATE TABLE public.item_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_review_id uuid NOT NULL REFERENCES public.order_reviews(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL UNIQUE REFERENCES public.order_items(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 21. staff_schedules — Smart schedule headers for daily/weekly/monthly rosters
-- ============================================================================
CREATE TABLE public.staff_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  schedule_type public.schedule_period_type NOT NULL DEFAULT 'weekly',
  status public.schedule_lifecycle_status NOT NULL DEFAULT 'draft',
  generated_by_ai boolean NOT NULL DEFAULT false,
  peak_forecast_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_schedule_period CHECK (period_end >= period_start)
);

-- ============================================================================
-- 22. shifts — Assigned staff shifts with GiST anti-overlap per employee
-- ============================================================================
CREATE TABLE public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES public.staff_schedules(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  shift_date date NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  assigned_role public.user_role NOT NULL,
  station text,
  expected_workload_score numeric(5,2) CHECK (expected_workload_score IS NULL OR expected_workload_score >= 0),
  status public.shift_lifecycle_status NOT NULL DEFAULT 'scheduled',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_shift_time_window CHECK (end_at > start_at),
  CONSTRAINT excl_shifts_no_employee_overlap EXCLUDE USING gist (
    employee_id extensions.gist_uuid_ops WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('scheduled', 'confirmed', 'in_progress'))
);

-- ============================================================================
-- 23. shift_swap_requests — Peer & manager-approved shift swaps (UC-10)
-- ============================================================================
CREATE TABLE public.shift_swap_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_shift_id uuid NOT NULL REFERENCES public.shifts(id) ON DELETE CASCADE,
  requester_employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  target_employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  target_shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status public.swap_request_status NOT NULL DEFAULT 'pending_peer',
  peer_responded_at timestamptz,
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_swap_distinct_employees CHECK (requester_employee_id <> target_employee_id)
);

-- ============================================================================
-- 24. notifications — Unified real-time & retriable notifications (UC-13)
-- ============================================================================
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type public.notification_category NOT NULL,
  channel public.notification_channel NOT NULL DEFAULT 'in_app',
  title_ar text NOT NULL,
  message_ar text NOT NULL,
  action_url text,
  related_entity_type varchar(48),
  related_entity_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_status public.notification_delivery_status NOT NULL DEFAULT 'sent',
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0 AND retry_count <= 10),
  max_retries integer NOT NULL DEFAULT 3 CHECK (max_retries >= 0 AND max_retries <= 10),
  last_error text,
  sent_at timestamptz,
  reminder_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 25. reports — Generated operational & financial reports audit (UC-12)
-- ============================================================================
CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_ar text NOT NULL,
  report_type public.report_category NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  export_format public.report_export_format NOT NULL DEFAULT 'pdf',
  file_storage_path text,
  generated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_report_period CHECK (period_end >= period_start)
);

-- ============================================================================
-- 26. ai_workflow_logs — Hybrid AI & n8n execution observability
-- ============================================================================
CREATE TABLE public.ai_workflow_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_name text NOT NULL,
  n8n_execution_id varchar(128),
  feature_key varchar(64) NOT NULL,
  decision_source public.ai_decision_source NOT NULL,
  model_name varchar(64),
  fallback_used boolean NOT NULL DEFAULT false,
  fallback_reason text,
  input_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  prompt_tokens integer CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
  completion_tokens integer CHECK (completion_tokens IS NULL OR completion_tokens >= 0),
  latency_ms integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
  succeeded boolean NOT NULL DEFAULT true,
  error_message text,
  triggered_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 27. recommendation_events — Smart menu recommendation telemetry (UC-07)
-- ============================================================================
CREATE TABLE public.recommendation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  substituted_for_item_id uuid REFERENCES public.menu_items(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  strategy public.recommendation_strategy NOT NULL,
  decision_source public.ai_decision_source NOT NULL DEFAULT 'statistical_rule',
  score numeric(6,3) NOT NULL DEFAULT 0.000,
  rank_position smallint NOT NULL DEFAULT 1 CHECK (rank_position > 0),
  event_type public.recommendation_action NOT NULL DEFAULT 'impression',
  context_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Attach updated_at Triggers to Mutable Tables
-- (Note: inventory_transactions, item_reviews, reports, ai_workflow_logs,
--  and recommendation_events are append-only event/audit tables)
-- ============================================================================
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'users',
    'menu_categories',
    'customer_profiles',
    'employees',
    'employee_availability',
    'menu_items',
    'ingredients',
    'inventory_stock',
    'menu_item_ingredients',
    'restaurant_tables',
    'reservations',
    'waitlist_entries',
    'orders',
    'order_items',
    'purchase_suggestions',
    'invoices',
    'payments',
    'order_reviews',
    'staff_schedules',
    'shifts',
    'shift_swap_requests',
    'notifications'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%I_set_updated_at
       BEFORE UPDATE ON public.%I
       FOR EACH ROW
       EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END
$$;
