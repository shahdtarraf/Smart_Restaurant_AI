-- ============================================================================
-- Migration: 20261212000500_rls_and_grants.sql
-- Project  : Smart Restaurant AI Workflow System (Phase 2 Database Foundation)
-- Purpose  : Enable Row-Level Security (RLS) across all 27 tables, define
--            least-privilege policies aligned with the 6 application roles,
--            and configure table & RPC execution grants.
-- ============================================================================

-- ============================================================================
-- 1. Enable RLS on Every Single Table (27 / 27)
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
    'inventory_transactions',
    'purchase_suggestions',
    'invoices',
    'payments',
    'order_reviews',
    'item_reviews',
    'staff_schedules',
    'shifts',
    'shift_swap_requests',
    'notifications',
    'reports',
    'ai_workflow_logs',
    'recommendation_events'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END
$$;

-- ============================================================================
-- 2. RLS Policies by Domain & Role
-- ============================================================================

-- 2.1 users (prevent privilege/lockout self-escalation via trigger + RLS)
-- Uses SECURITY INVOKER + current_user check so direct PostgREST `authenticated`/`anon`
-- DML is strictly policed while `postgres`, `service_role`, and trusted SECURITY DEFINER
-- backend RPCs can still update login/lockout state even when request.jwt.claims is present.
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.has_any_role('manager', 'owner') THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.account_status IS DISTINCT FROM OLD.account_status
       OR NEW.failed_login_attempts IS DISTINCT FROM OLD.failed_login_attempts
       OR NEW.locked_until IS DISTINCT FROM OLD.locked_until
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      RAISE EXCEPTION 'PRIVILEGE_ESCALATION_BLOCKED: Cannot self-modify protected security attributes on public.users'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_users_protect_privileged_columns
BEFORE UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.protect_user_privileged_columns();

CREATE POLICY pol_users_select_own_or_staff
  ON public.users FOR SELECT
  TO authenticated
  USING (
    id = public.current_app_user_id()
    OR public.has_any_role('manager', 'owner')
    OR (public.has_any_role('receptionist') AND role = 'customer')
  );

CREATE POLICY pol_users_update_self
  ON public.users FOR UPDATE
  TO authenticated
  USING (id = public.current_app_user_id())
  WITH CHECK (
    id = public.current_app_user_id()
    AND role = public.current_app_user_role()
    AND account_status = 'active'
  );

CREATE POLICY pol_users_admin_manage
  ON public.users FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

-- 2.2 customer_profiles (with anti-tampering guard on loyalty & spending metrics)
CREATE OR REPLACE FUNCTION public.protect_customer_profile_metrics()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NOT public.has_any_role('manager', 'owner') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.loyalty_points <> 0 OR NEW.total_orders_count <> 0 OR NEW.total_spent <> 0 THEN
        RAISE EXCEPTION 'PRIVILEGE_ESCALATION_BLOCKED: Cannot self-assign loyalty or spending metrics on public.customer_profiles'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.loyalty_points IS DISTINCT FROM OLD.loyalty_points
         OR NEW.total_orders_count IS DISTINCT FROM OLD.total_orders_count
         OR NEW.total_spent IS DISTINCT FROM OLD.total_spent THEN
        RAISE EXCEPTION 'PRIVILEGE_ESCALATION_BLOCKED: Cannot self-modify loyalty or spending metrics on public.customer_profiles'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_customer_profiles_protect_metrics
BEFORE INSERT OR UPDATE ON public.customer_profiles
FOR EACH ROW
EXECUTE FUNCTION public.protect_customer_profile_metrics();

CREATE POLICY pol_customer_profiles_select
  ON public.customer_profiles FOR SELECT
  TO authenticated
  USING (
    user_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_customer_profiles_upsert_own
  ON public.customer_profiles FOR ALL
  TO authenticated
  USING (
    user_id = public.current_app_user_id()
    OR public.has_any_role('manager', 'owner')
  )
  WITH CHECK (
    user_id = public.current_app_user_id()
    OR public.has_any_role('manager', 'owner')
  );

-- 2.3 employees & employee_availability
CREATE POLICY pol_employees_select
  ON public.employees FOR SELECT
  TO authenticated
  USING (
    user_id = public.current_app_user_id()
    OR public.has_any_role('manager', 'owner')
  );

CREATE POLICY pol_employees_manage
  ON public.employees FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_employee_availability_select
  ON public.employee_availability FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_availability.employee_id
        AND e.user_id = public.current_app_user_id()
    )
    OR public.has_any_role('manager', 'owner')
  );

CREATE POLICY pol_employee_availability_write_own_or_mgr
  ON public.employee_availability FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_availability.employee_id
        AND e.user_id = public.current_app_user_id()
    )
    OR public.has_any_role('manager', 'owner')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_availability.employee_id
        AND e.user_id = public.current_app_user_id()
    )
    OR public.has_any_role('manager', 'owner')
  );

-- 2.4 Menu Catalog & Recipe Display (menu_categories, menu_items, ingredients, menu_item_ingredients)
CREATE POLICY pol_menu_categories_public_read
  ON public.menu_categories FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.has_any_role('manager', 'owner', 'kitchen_staff', 'inventory_officer'));

CREATE POLICY pol_menu_categories_manage
  ON public.menu_categories FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_menu_items_public_read
  ON public.menu_items FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY pol_menu_items_manage
  ON public.menu_items FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_menu_items_kitchen_toggle_availability
  ON public.menu_items FOR UPDATE
  TO authenticated
  USING (public.has_any_role('kitchen_staff', 'inventory_officer'))
  WITH CHECK (public.has_any_role('kitchen_staff', 'inventory_officer'));

CREATE POLICY pol_ingredients_read
  ON public.ingredients FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR public.has_any_role('inventory_officer', 'kitchen_staff', 'manager', 'owner'));

CREATE POLICY pol_ingredients_manage
  ON public.ingredients FOR ALL
  TO authenticated
  USING (public.has_any_role('inventory_officer', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('inventory_officer', 'manager', 'owner'));

CREATE POLICY pol_mii_read
  ON public.menu_item_ingredients FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY pol_mii_manage
  ON public.menu_item_ingredients FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

-- 2.5 Warehouse Stock, Audit Ledger & Purchase Suggestions (Strictly Staff-Only!)
CREATE POLICY pol_inventory_stock_staff_read
  ON public.inventory_stock FOR SELECT
  TO authenticated
  USING (public.has_any_role('kitchen_staff', 'inventory_officer', 'manager', 'owner'));

CREATE POLICY pol_inventory_stock_manage
  ON public.inventory_stock FOR ALL
  TO authenticated
  USING (public.has_any_role('inventory_officer', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('inventory_officer', 'manager', 'owner'));

CREATE POLICY pol_inventory_tx_read
  ON public.inventory_transactions FOR SELECT
  TO authenticated
  USING (public.has_any_role('inventory_officer', 'manager', 'owner'));

CREATE POLICY pol_inventory_tx_insert
  ON public.inventory_transactions FOR INSERT
  TO authenticated
  WITH CHECK (public.has_any_role('inventory_officer', 'manager', 'owner'));

CREATE POLICY pol_purchase_suggestions_read
  ON public.purchase_suggestions FOR SELECT
  TO authenticated
  USING (public.has_any_role('inventory_officer', 'manager', 'owner'));

CREATE POLICY pol_purchase_suggestions_manage
  ON public.purchase_suggestions FOR ALL
  TO authenticated
  USING (public.has_any_role('inventory_officer', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('inventory_officer', 'manager', 'owner'));

-- 2.6 Dining Tables, Reservations & Waitlist
CREATE POLICY pol_tables_read
  ON public.restaurant_tables FOR SELECT
  TO authenticated
  USING (is_active = true OR public.has_any_role('receptionist', 'manager', 'owner'));

CREATE POLICY pol_tables_manage
  ON public.restaurant_tables FOR ALL
  TO authenticated
  USING (public.has_any_role('receptionist', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('receptionist', 'manager', 'owner'));

CREATE POLICY pol_reservations_select
  ON public.reservations FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_reservations_customer_insert
  ON public.reservations FOR INSERT
  TO authenticated
  WITH CHECK (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_reservations_update
  ON public.reservations FOR UPDATE
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  )
  WITH CHECK (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_waitlist_select
  ON public.waitlist_entries FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_waitlist_write
  ON public.waitlist_entries FOR ALL
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  )
  WITH CHECK (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

-- 2.7 Orders & Order Items (Realtime KDS & Customer Order Tracking)
CREATE POLICY pol_orders_select
  ON public.orders FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'kitchen_staff', 'manager', 'owner')
  );

CREATE POLICY pol_orders_staff_update
  ON public.orders FOR UPDATE
  TO authenticated
  USING (public.has_any_role('receptionist', 'kitchen_staff', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('receptionist', 'kitchen_staff', 'manager', 'owner'));

CREATE POLICY pol_order_items_select
  ON public.order_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND (
          o.customer_id = public.current_app_user_id()
          OR public.has_any_role('receptionist', 'kitchen_staff', 'manager', 'owner')
        )
    )
  );

CREATE POLICY pol_order_items_staff_update
  ON public.order_items FOR UPDATE
  TO authenticated
  USING (public.has_any_role('kitchen_staff', 'receptionist', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('kitchen_staff', 'receptionist', 'manager', 'owner'));

-- 2.8 Invoices & Payments (No DELETE permitted for receptionist/authenticated financial records)
CREATE POLICY pol_invoices_select
  ON public.invoices FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_invoices_staff_insert
  ON public.invoices FOR INSERT
  TO authenticated
  WITH CHECK (public.has_any_role('receptionist', 'manager', 'owner'));

CREATE POLICY pol_invoices_staff_update
  ON public.invoices FOR UPDATE
  TO authenticated
  USING (public.has_any_role('receptionist', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('receptionist', 'manager', 'owner'));

CREATE POLICY pol_payments_select
  ON public.payments FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = payments.order_id
        AND (
          o.customer_id = public.current_app_user_id()
          OR public.has_any_role('receptionist', 'manager', 'owner')
        )
    )
  );

CREATE POLICY pol_payments_staff_insert
  ON public.payments FOR INSERT
  TO authenticated
  WITH CHECK (public.has_any_role('receptionist', 'manager', 'owner'));

CREATE POLICY pol_payments_staff_update
  ON public.payments FOR UPDATE
  TO authenticated
  USING (public.has_any_role('receptionist', 'manager', 'owner'))
  WITH CHECK (public.has_any_role('receptionist', 'manager', 'owner'));

-- 2.9 Reviews (order_reviews & item_reviews)
CREATE POLICY pol_order_reviews_select
  ON public.order_reviews FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

CREATE POLICY pol_order_reviews_customer_insert
  ON public.order_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    customer_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_reviews.order_id
        AND o.customer_id = public.current_app_user_id()
        AND o.order_status IN ('served', 'completed')
    )
  );

CREATE POLICY pol_order_reviews_manager_followup
  ON public.order_reviews FOR UPDATE
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_item_reviews_public_select
  ON public.item_reviews FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY pol_item_reviews_customer_insert
  ON public.item_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    customer_id = public.current_app_user_id()
    AND EXISTS (
      SELECT 1
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
      WHERE oi.id = item_reviews.order_item_id
        AND o.customer_id = public.current_app_user_id()
        AND o.order_status IN ('served', 'completed')
    )
  );

-- 2.10 Schedules, Shifts & Shift Swap Requests
CREATE POLICY pol_schedules_select
  ON public.staff_schedules FOR SELECT
  TO authenticated
  USING (
    public.has_any_role('manager', 'owner')
    OR (
      status = 'published'
      AND public.has_any_role('receptionist', 'kitchen_staff', 'inventory_officer')
    )
  );

CREATE POLICY pol_schedules_manage
  ON public.staff_schedules FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_shifts_select
  ON public.shifts FOR SELECT
  TO authenticated
  USING (
    public.has_any_role('manager', 'owner')
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = shifts.employee_id
        AND e.user_id = public.current_app_user_id()
    )
  );

CREATE POLICY pol_shifts_manage
  ON public.shifts FOR ALL
  TO authenticated
  USING (public.has_any_role('manager', 'owner'))
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_shift_swaps_select
  ON public.shift_swap_requests FOR SELECT
  TO authenticated
  USING (
    public.has_any_role('manager', 'owner')
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.user_id = public.current_app_user_id()
        AND (
          e.id = shift_swap_requests.requester_employee_id
          OR e.id = shift_swap_requests.target_employee_id
        )
    )
  );

CREATE POLICY pol_shift_swaps_insert
  ON public.shift_swap_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = shift_swap_requests.requester_employee_id
        AND e.user_id = public.current_app_user_id()
    )
  );

CREATE POLICY pol_shift_swaps_update
  ON public.shift_swap_requests FOR UPDATE
  TO authenticated
  USING (
    public.has_any_role('manager', 'owner')
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.user_id = public.current_app_user_id()
        AND (
          e.id = shift_swap_requests.requester_employee_id
          OR e.id = shift_swap_requests.target_employee_id
        )
    )
  )
  WITH CHECK (
    public.has_any_role('manager', 'owner')
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.user_id = public.current_app_user_id()
        AND (
          e.id = shift_swap_requests.requester_employee_id
          OR e.id = shift_swap_requests.target_employee_id
        )
    )
  );

-- 2.11 Notifications (UC-13)
CREATE POLICY pol_notifications_select_own
  ON public.notifications FOR SELECT
  TO authenticated
  USING (
    user_id = public.current_app_user_id()
    OR public.has_any_role('manager', 'owner')
  );

CREATE POLICY pol_notifications_mark_read_own
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = public.current_app_user_id())
  WITH CHECK (user_id = public.current_app_user_id());

CREATE POLICY pol_notifications_manager_insert
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (public.has_any_role('manager', 'owner'));

-- 2.12 Reports, AI Workflow Logs & Recommendation Events
CREATE POLICY pol_reports_select
  ON public.reports FOR SELECT
  TO authenticated
  USING (
    public.has_any_role('manager', 'owner')
    OR (public.has_any_role('inventory_officer') AND report_type = 'inventory')
  );

CREATE POLICY pol_reports_insert
  ON public.reports FOR INSERT
  TO authenticated
  WITH CHECK (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_ai_logs_select
  ON public.ai_workflow_logs FOR SELECT
  TO authenticated
  USING (public.has_any_role('manager', 'owner'));

CREATE POLICY pol_recommendation_events_select
  ON public.recommendation_events FOR SELECT
  TO authenticated
  USING (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('manager', 'owner')
  );

CREATE POLICY pol_recommendation_events_insert
  ON public.recommendation_events FOR INSERT
  TO authenticated
  WITH CHECK (
    customer_id = public.current_app_user_id()
    OR public.has_any_role('receptionist', 'manager', 'owner')
  );

-- ============================================================================
-- 3. Schema, Table & Atomic Function Privileges
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Public read-only catalog access for anon browsing
GRANT SELECT ON
  public.menu_categories,
  public.menu_items,
  public.ingredients,
  public.menu_item_ingredients,
  public.item_reviews
TO anon;

-- Authenticated role accesses tables strictly through RLS policies above
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
-- Explicitly revoke destructive operations on immutable audit, financial, and identity tables
REVOKE UPDATE, DELETE ON public.inventory_transactions FROM anon, authenticated;
REVOKE DELETE ON
  public.users,
  public.employees,
  public.orders,
  public.invoices,
  public.payments,
  public.reports,
  public.ai_workflow_logs
FROM anon, authenticated;

-- Full backend administrative privileges for service_role
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Lock down SECURITY DEFINER transactional RPCs & internal trigger functions
-- so unprivileged PostgREST clients cannot invoke them directly as RPC endpoints
REVOKE ALL ON FUNCTION public.create_order_atomic(uuid, public.order_type, jsonb, uuid, uuid, uuid, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_order_inventory_atomic(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_order_atomic(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restock_ingredient_atomic(uuid, numeric, public.inventory_tx_type, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_payment_atomic(uuid, public.payment_method_type, numeric, boolean, uuid, varchar, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_menu_availability_for_ingredients(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compute_inventory_stock_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_inventory_tx_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_reservation_table_capacity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_menu_item_rating() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_user_privileged_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_customer_profile_metrics() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_app_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_any_role(VARIADIC public.user_role[]) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_app_user_role() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_any_role(VARIADIC public.user_role[]) TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.create_order_atomic(uuid, public.order_type, jsonb, uuid, uuid, uuid, numeric, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_order_inventory_atomic(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_order_atomic(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.restock_ingredient_atomic(uuid, numeric, public.inventory_tx_type, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_payment_atomic(uuid, public.payment_method_type, numeric, boolean, uuid, varchar, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_menu_availability_for_ingredients(uuid[]) TO service_role;
