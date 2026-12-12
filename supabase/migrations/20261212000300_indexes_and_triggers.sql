-- ============================================================================
-- Migration: 20261212000300_indexes_and_triggers.sql
-- Project  : Smart Restaurant AI Workflow System (Phase 2 Database Foundation)
-- Purpose  : Performance indexes, partial operational queue indexes,
--            anti-double-deduction unique index, immutable ledger protection,
--            automatic stock_status maintenance, reservation capacity guard,
--            and menu_items rating aggregation trigger (all with pinned search_path).
-- ============================================================================

-- ============================================================================
-- 1. Anti-Double-Deduction & Operational Indexes
-- ============================================================================

-- Structural guarantee: at most ONE reservation, ONE consumption, and ONE release
-- transaction per (order, ingredient) pair.
CREATE UNIQUE INDEX uq_inventory_tx_order_stage
  ON public.inventory_transactions (reference_order_id, ingredient_id, transaction_type)
  WHERE reference_order_id IS NOT NULL
    AND transaction_type IN ('reservation', 'consumption', 'release');

-- Identity & HR lookups
CREATE INDEX idx_users_role_status ON public.users (role, account_status);
CREATE INDEX idx_customer_profiles_fav_cat ON public.customer_profiles (favorite_category_id);
CREATE INDEX idx_employees_department_active ON public.employees (department, is_active);
CREATE INDEX idx_employee_availability_emp_day ON public.employee_availability (employee_id, day_of_week, specific_date);

-- Menu & BOM lookups
CREATE INDEX idx_menu_categories_active_order ON public.menu_categories (is_active, display_order);
CREATE INDEX idx_menu_items_category_avail ON public.menu_items (category_id, is_available);
CREATE INDEX idx_menu_items_popularity ON public.menu_items (popularity_score DESC, average_rating DESC) WHERE is_available = true;
CREATE INDEX idx_mii_ingredient ON public.menu_item_ingredients (ingredient_id);
CREATE INDEX idx_mii_menu_item ON public.menu_item_ingredients (menu_item_id);

-- Inventory & Procurement lookups
CREATE INDEX idx_inventory_stock_alerts
  ON public.inventory_stock (stock_status, available_qty)
  WHERE stock_status <> 'normal';
CREATE INDEX idx_inventory_tx_ingredient_time ON public.inventory_transactions (ingredient_id, created_at DESC);
CREATE INDEX idx_inventory_tx_order ON public.inventory_transactions (reference_order_id) WHERE reference_order_id IS NOT NULL;
CREATE INDEX idx_purchase_suggestions_status_urgency ON public.purchase_suggestions (status, urgency_score DESC, created_at DESC);

-- Dining tables, Reservations & Waitlist
CREATE INDEX idx_tables_zone_status ON public.restaurant_tables (zone, status) WHERE is_active = true;
CREATE INDEX idx_reservations_customer_time ON public.reservations (customer_id, reserved_from DESC);
CREATE INDEX idx_reservations_status_from ON public.reservations (status, reserved_from);
CREATE INDEX idx_waitlist_active_queue
  ON public.waitlist_entries (preferred_zone, requested_for ASC)
  WHERE status IN ('waiting', 'notified');

-- Orders, Kitchen Display System (KDS), Invoices & Payments
CREATE INDEX idx_orders_kds_active_queue
  ON public.orders (priority_score DESC, placed_at ASC)
  WHERE order_status IN ('pending', 'confirmed', 'preparing', 'ready');
CREATE INDEX idx_orders_customer_placed ON public.orders (customer_id, placed_at DESC);
CREATE INDEX idx_orders_table_active
  ON public.orders (table_id, order_status)
  WHERE table_id IS NOT NULL AND order_status NOT IN ('completed', 'cancelled');
CREATE INDEX idx_orders_analytics_placed ON public.orders (placed_at DESC, order_status, payment_status);
CREATE INDEX idx_order_items_order ON public.order_items (order_id);
CREATE INDEX idx_order_items_menu_item ON public.order_items (menu_item_id);
CREATE INDEX idx_invoices_customer_status ON public.invoices (customer_id, status, issued_at DESC);
CREATE INDEX idx_payments_invoice_status ON public.payments (invoice_id, status, attempt_number);
CREATE INDEX idx_payments_order ON public.payments (order_id);

-- Reviews
CREATE INDEX idx_order_reviews_negative_followup
  ON public.order_reviews (created_at DESC)
  WHERE requires_manager_followup = true AND followed_up_at IS NULL;
CREATE INDEX idx_item_reviews_menu_item ON public.item_reviews (menu_item_id, created_at DESC);

-- Staff schedules, shifts & swaps
CREATE INDEX idx_schedules_period_status ON public.staff_schedules (period_start DESC, period_end DESC, status);
CREATE INDEX idx_shifts_employee_date ON public.shifts (employee_id, shift_date, start_at);
CREATE INDEX idx_shifts_schedule ON public.shifts (schedule_id, shift_date);
CREATE INDEX idx_shift_swaps_target_status ON public.shift_swap_requests (target_employee_id, status);
CREATE INDEX idx_shift_swaps_requester_status ON public.shift_swap_requests (requester_employee_id, status);

-- Notifications, Reports, AI & Recommendations
CREATE INDEX idx_notifications_user_unread
  ON public.notifications (user_id, created_at DESC)
  WHERE is_read = false;
CREATE INDEX idx_notifications_retry_queue
  ON public.notifications (delivery_status, retry_count, created_at)
  WHERE delivery_status = 'failed';
CREATE INDEX idx_reports_type_period ON public.reports (report_type, period_start DESC, period_end DESC);
CREATE INDEX idx_ai_logs_feature_created ON public.ai_workflow_logs (feature_key, created_at DESC);
CREATE INDEX idx_recommendation_events_customer ON public.recommendation_events (customer_id, created_at DESC);
CREATE INDEX idx_recommendation_events_item_action ON public.recommendation_events (menu_item_id, event_type, created_at DESC);

-- ============================================================================
-- 2. Domain Integrity Triggers (All with Pinned search_path = public, pg_temp)
-- ============================================================================

-- 2.1 Automatic stock_status synchronization on inventory_stock
CREATE OR REPLACE FUNCTION public.compute_inventory_stock_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_available numeric(12,3);
BEGIN
  v_available := NEW.on_hand_qty - NEW.reserved_qty;
  IF v_available <= 0 THEN
    NEW.stock_status := 'out_of_stock';
  ELSIF v_available <= NEW.critical_threshold THEN
    NEW.stock_status := 'critical';
  ELSIF v_available <= NEW.min_threshold THEN
    NEW.stock_status := 'low';
  ELSE
    NEW.stock_status := 'normal';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_inventory_stock_compute_status
BEFORE INSERT OR UPDATE OF on_hand_qty, reserved_qty, min_threshold, critical_threshold
ON public.inventory_stock
FOR EACH ROW
EXECUTE FUNCTION public.compute_inventory_stock_status();

-- 2.2 Immutable audit protection on inventory_transactions
CREATE OR REPLACE FUNCTION public.prevent_inventory_tx_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'inventory_transactions is an immutable append-only audit ledger (% prohibited)', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_inventory_transactions_immutable
BEFORE UPDATE OR DELETE ON public.inventory_transactions
FOR EACH ROW
EXECUTE FUNCTION public.prevent_inventory_tx_mutation();

-- 2.3 Reservation party_size vs assigned table capacity guard
-- Uses SECURITY DEFINER with pinned search_path so table capacity/activity is
-- validated reliably even when an inactive table is hidden by caller RLS.
CREATE OR REPLACE FUNCTION public.validate_reservation_table_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_capacity integer;
  v_active boolean;
BEGIN
  IF NEW.table_id IS NOT NULL THEN
    SELECT capacity, is_active
      INTO v_capacity, v_active
      FROM public.restaurant_tables
     WHERE id = NEW.table_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Assigned table % does not exist', NEW.table_id
        USING ERRCODE = '23503';
    END IF;

    IF NOT v_active AND NEW.status IN ('pending', 'confirmed', 'reminded', 'seated') THEN
      RAISE EXCEPTION 'Assigned table % is currently inactive', NEW.table_id
        USING ERRCODE = '23514';
    END IF;

    IF NEW.party_size > v_capacity THEN
      RAISE EXCEPTION 'Party size (%) exceeds table capacity (%)', NEW.party_size, v_capacity
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_reservations_validate_capacity
BEFORE INSERT OR UPDATE OF table_id, party_size, status
ON public.reservations
FOR EACH ROW
EXECUTE FUNCTION public.validate_reservation_table_capacity();

-- 2.4 Automatic menu_items rating & count recalculation when item_reviews change
-- Uses SECURITY DEFINER with pinned search_path so customer review insertions
-- under RLS can update menu_items.average_rating without granting customers
-- direct UPDATE access to public.menu_items.
CREATE OR REPLACE FUNCTION public.sync_menu_item_rating()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target_item_id uuid;
BEGIN
  v_target_item_id := COALESCE(NEW.menu_item_id, OLD.menu_item_id);

  UPDATE public.menu_items m
     SET average_rating = COALESCE(sub.avg_rating, 0.00),
         ratings_count  = COALESCE(sub.cnt, 0)
    FROM (
      SELECT
        ROUND(AVG(rating)::numeric, 2) AS avg_rating,
        COUNT(*)::integer AS cnt
      FROM public.item_reviews
      WHERE menu_item_id = v_target_item_id
    ) sub
   WHERE m.id = v_target_item_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_item_reviews_sync_menu_rating
AFTER INSERT OR UPDATE OR DELETE ON public.item_reviews
FOR EACH ROW
EXECUTE FUNCTION public.sync_menu_item_rating();
