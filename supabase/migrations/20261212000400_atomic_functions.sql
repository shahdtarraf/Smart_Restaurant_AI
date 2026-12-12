-- ============================================================================
-- Migration: 20261212000400_atomic_functions.sql
-- Project  : Smart Restaurant AI Workflow System (Phase 2 Database Foundation)
-- Purpose  : Identity/RBAC helper functions and ACID transactional functions
--            with deterministic row-level locking (FOR UPDATE) for orders,
--            inventory reservation/consumption/release, restocking, & payments.
-- ============================================================================

-- ============================================================================
-- 1. Identity & RBAC Context Helpers (Used by RLS & RPCs)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id
  FROM public.users u
  WHERE auth.uid() IS NOT NULL
    AND (u.id = auth.uid() OR u.auth_user_id = auth.uid())
    AND u.account_status = 'active'
    AND (u.locked_until IS NULL OR u.locked_until <= now())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_app_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.role
  FROM public.users u
  WHERE auth.uid() IS NOT NULL
    AND (u.id = auth.uid() OR u.auth_user_id = auth.uid())
    AND u.account_status = 'active'
    AND (u.locked_until IS NULL OR u.locked_until <= now())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_any_role(VARIADIC allowed_roles public.user_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.current_app_user_role() = ANY(allowed_roles), false);
$$;

-- ============================================================================
-- 2. Automatic Menu Availability Sync Based on Live Ingredient Stock (UC-05/06)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.sync_menu_availability_for_ingredients(p_ingredient_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_affected integer := 0;
  v_rows integer := 0;
BEGIN
  IF p_ingredient_ids IS NULL OR array_length(p_ingredient_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  -- Disable active dishes that now lack sufficient available stock for at least 1 unit
  UPDATE public.menu_items mi
     SET is_available = false,
         auto_disabled_reason = 'إيقاف تلقائي: نفاد أو عدم كفاية أحد المكونات الأساسية في المخزون'
   WHERE mi.is_available = true
     AND mi.id IN (
       SELECT DISTINCT mii.menu_item_id
       FROM public.menu_item_ingredients mii
       WHERE mii.ingredient_id = ANY(p_ingredient_ids)
     )
     AND EXISTS (
       SELECT 1
       FROM public.menu_item_ingredients req
       JOIN public.inventory_stock st ON st.ingredient_id = req.ingredient_id
       WHERE req.menu_item_id = mi.id
         AND req.is_optional = false
         AND (st.on_hand_qty - st.reserved_qty) < ROUND(req.quantity_required * (1 + req.waste_factor_pct / 100.0), 3)
     );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_affected := v_affected + v_rows;

  -- Re-enable ONLY dishes that were auto-disabled when ALL required ingredients recover
  UPDATE public.menu_items mi
     SET is_available = true,
         auto_disabled_reason = NULL
   WHERE mi.is_available = false
     AND mi.auto_disabled_reason IS NOT NULL
     AND mi.id IN (
       SELECT DISTINCT mii.menu_item_id
       FROM public.menu_item_ingredients mii
       WHERE mii.ingredient_id = ANY(p_ingredient_ids)
     )
     AND NOT EXISTS (
       SELECT 1
       FROM public.menu_item_ingredients req
       LEFT JOIN public.inventory_stock st ON st.ingredient_id = req.ingredient_id
       WHERE req.menu_item_id = mi.id
         AND req.is_optional = false
         AND COALESCE(st.on_hand_qty - st.reserved_qty, 0) < ROUND(req.quantity_required * (1 + req.waste_factor_pct / 100.0), 3)
     );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_affected := v_affected + v_rows;

  RETURN v_affected;
END;
$$;

-- ============================================================================
-- 3. Atomic Order Creation + Ingredient Reservation (Anti-Overselling)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_customer_id uuid,
  p_order_type public.order_type,
  p_items jsonb,
  p_table_id uuid DEFAULT NULL,
  p_reservation_id uuid DEFAULT NULL,
  p_created_by uuid DEFAULT NULL,
  p_discount_amount numeric DEFAULT 0.00,
  p_tax_rate_pct numeric DEFAULT 0.00,
  p_customer_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_id uuid := gen_random_uuid();
  v_order_number varchar(32);
  v_actor_id uuid := COALESCE(p_created_by, p_customer_id, public.current_app_user_id());
  v_subtotal numeric(12,2) := 0.00;
  v_discount numeric(12,2) := ROUND(COALESCE(p_discount_amount, 0.00), 2);
  v_tax_amount numeric(12,2) := 0.00;
  v_total numeric(12,2) := 0.00;
  v_base_prep_minutes integer := 15;
  v_active_kitchen_orders integer := 0;
  v_estimated_prep integer := 15;
  v_missing_items text;
  v_shortage_details text;
  v_affected_ingredients uuid[] := '{}';
  rec_ing record;
BEGIN
  -- 1. Validate payload structure
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_ORDER_ITEMS: Order must contain at least one menu item'
      USING ERRCODE = '22023';
  END IF;

  IF p_order_type = 'dine_in' AND p_table_id IS NULL THEN
    RAISE EXCEPTION 'TABLE_REQUIRED: Dine-in orders require a valid table_id'
      USING ERRCODE = '23514';
  END IF;

  IF p_table_id IS NOT NULL THEN
    PERFORM 1 FROM public.restaurant_tables WHERE id = p_table_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_TABLE: Table % does not exist or is inactive', p_table_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS x(menu_item_id uuid, quantity integer)
    WHERE x.menu_item_id IS NULL OR COALESCE(x.quantity, 0) <= 0
  ) THEN
    RAISE EXCEPTION 'INVALID_ITEM_QUANTITY: Each item requires a valid menu_item_id and quantity > 0'
      USING ERRCODE = '22023';
  END IF;

  -- 2. Verify all requested menu items exist and are currently available
  SELECT string_agg(COALESCE(mi.name_ar, req.menu_item_id::text), '، ')
    INTO v_missing_items
    FROM (
      SELECT DISTINCT (elem ->> 'menu_item_id')::uuid AS menu_item_id
      FROM jsonb_array_elements(p_items) elem
    ) req
    LEFT JOIN public.menu_items mi ON mi.id = req.menu_item_id
   WHERE mi.id IS NULL OR mi.is_available = false;

  IF v_missing_items IS NOT NULL THEN
    RAISE EXCEPTION 'ITEM_UNAVAILABLE: الأصناف التالية غير متاحة حالياً: %', v_missing_items
      USING ERRCODE = 'P0001';
  END IF;

  -- 3. Verify every required recipe ingredient has an inventory_stock row,
  --    then lock required inventory_stock rows in deterministic ingredient_id ASC order
  --    to prevent deadlocks and overselling under concurrent requests.
  SELECT string_agg(format('%s (لا يوجد سجل مخزون مهيأ)', ing.name_ar), '؛ ')
    INTO v_shortage_details
    FROM (
      SELECT DISTINCT mii.ingredient_id
      FROM jsonb_array_elements(p_items) elem
      JOIN public.menu_item_ingredients mii ON mii.menu_item_id = (elem ->> 'menu_item_id')::uuid
      WHERE mii.is_optional = false
    ) req
    JOIN public.ingredients ing ON ing.id = req.ingredient_id
    LEFT JOIN public.inventory_stock st ON st.ingredient_id = req.ingredient_id
   WHERE st.ingredient_id IS NULL;

  IF v_shortage_details IS NOT NULL THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: المخزون غير كافٍ لإتمام الطلب — %', v_shortage_details
      USING ERRCODE = 'P0001';
  END IF;

  FOR rec_ing IN
    WITH requested_items AS (
      SELECT
        (elem ->> 'menu_item_id')::uuid AS menu_item_id,
        SUM((elem ->> 'quantity')::integer)::numeric AS total_item_qty
      FROM jsonb_array_elements(p_items) elem
      GROUP BY (elem ->> 'menu_item_id')::uuid
    ),
    ingredient_demand AS (
      SELECT
        mii.ingredient_id,
        ROUND(SUM(mii.quantity_required * ri.total_item_qty * (1 + mii.waste_factor_pct / 100.0)), 3) AS qty_needed
      FROM requested_items ri
      JOIN public.menu_item_ingredients mii ON mii.menu_item_id = ri.menu_item_id
      WHERE mii.is_optional = false
      GROUP BY mii.ingredient_id
    )
    SELECT
      d.ingredient_id,
      ing.name_ar AS ingredient_name,
      ing.unit_cost,
      d.qty_needed,
      st.on_hand_qty,
      st.reserved_qty
    FROM ingredient_demand d
    JOIN public.ingredients ing ON ing.id = d.ingredient_id
    JOIN public.inventory_stock st ON st.ingredient_id = d.ingredient_id
    ORDER BY d.ingredient_id ASC
    FOR UPDATE OF st
  LOOP
    IF (rec_ing.on_hand_qty - rec_ing.reserved_qty) < rec_ing.qty_needed THEN
      v_shortage_details := COALESCE(v_shortage_details || '؛ ', '') ||
        format('%s (المطلوب: %s، المتاح: %s)',
          rec_ing.ingredient_name,
          rec_ing.qty_needed,
          (rec_ing.on_hand_qty - rec_ing.reserved_qty)
        );
    END IF;
    v_affected_ingredients := array_append(v_affected_ingredients, rec_ing.ingredient_id);
  END LOOP;

  IF v_shortage_details IS NOT NULL THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: المخزون غير كافٍ لإتمام الطلب — %', v_shortage_details
      USING ERRCODE = 'P0001';
  END IF;

  -- 4. Calculate exact monetary totals and dynamic kitchen prep estimate
  SELECT
    ROUND(SUM(mi.price * x.quantity), 2),
     COALESCE(MAX(mi.prep_time_minutes), 15)
    INTO v_subtotal, v_base_prep_minutes
    FROM jsonb_to_recordset(p_items) AS x(menu_item_id uuid, quantity integer)
    JOIN public.menu_items mi ON mi.id = x.menu_item_id;

  IF v_discount < 0 OR v_discount > v_subtotal THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT: Discount (%) must be between 0 and subtotal (%)', v_discount, v_subtotal
      USING ERRCODE = '22023';
  END IF;

  v_tax_amount := ROUND((v_subtotal - v_discount) * (COALESCE(p_tax_rate_pct, 0.00) / 100.0), 2);
  v_total := v_subtotal - v_discount + v_tax_amount;

  SELECT COUNT(*)::integer
    INTO v_active_kitchen_orders
    FROM public.orders
   WHERE order_status IN ('pending', 'confirmed', 'preparing');

  v_estimated_prep := v_base_prep_minutes + LEAST(v_active_kitchen_orders * 2, 30);

  v_order_number := format(
    'ORD-%s-%s',
    to_char(clock_timestamp(), 'YYYYMMDD'),
    upper(substr(replace(v_order_id::text, '-', ''), 1, 6))
  );

  -- 5. Insert Order Header
  INSERT INTO public.orders (
    id,
    order_number,
    customer_id,
    table_id,
    reservation_id,
    created_by,
    order_type,
    order_status,
    payment_status,
    inventory_state,
    priority_score,
    subtotal,
    discount_amount,
    tax_amount,
    total_amount,
    estimated_prep_minutes,
    customer_notes,
    placed_at
  ) VALUES (
    v_order_id,
    v_order_number,
    p_customer_id,
    CASE WHEN p_order_type = 'takeaway' THEN NULL ELSE p_table_id END,
    p_reservation_id,
    v_actor_id,
    p_order_type,
    'pending'::public.order_lifecycle_status,
    'unpaid'::public.order_payment_status,
    CASE
      WHEN array_length(v_affected_ingredients, 1) IS NULL THEN 'none'::public.inventory_commitment_state
      ELSE 'reserved'::public.inventory_commitment_state
    END,
    CASE WHEN p_order_type = 'dine_in' THEN 60.00 ELSE 55.00 END,
    v_subtotal,
    v_discount,
    v_tax_amount,
    v_total,
    v_estimated_prep,
    p_customer_notes,
    clock_timestamp()
  );

  -- 6. Insert Order Line Items
  INSERT INTO public.order_items (
    order_id,
    menu_item_id,
    quantity,
    unit_price,
    item_status,
    special_instructions
  )
  SELECT
    v_order_id,
    x.menu_item_id,
    x.quantity,
    mi.price,
    'pending',
    x.special_instructions
  FROM jsonb_to_recordset(p_items) AS x(
    menu_item_id uuid,
    quantity integer,
    special_instructions text
  )
  JOIN public.menu_items mi ON mi.id = x.menu_item_id;

  -- 7. Reserve Ingredients & Write Immutable Audit Ledger Rows
  FOR rec_ing IN
    WITH requested_items AS (
      SELECT
        (elem ->> 'menu_item_id')::uuid AS menu_item_id,
        SUM((elem ->> 'quantity')::integer)::numeric AS total_item_qty
      FROM jsonb_array_elements(p_items) elem
      GROUP BY (elem ->> 'menu_item_id')::uuid
    ),
    ingredient_demand AS (
      SELECT
        mii.ingredient_id,
        ROUND(SUM(mii.quantity_required * ri.total_item_qty * (1 + mii.waste_factor_pct / 100.0)), 3) AS qty_needed
      FROM requested_items ri
      JOIN public.menu_item_ingredients mii ON mii.menu_item_id = ri.menu_item_id
      WHERE mii.is_optional = false
      GROUP BY mii.ingredient_id
    )
    SELECT
      d.ingredient_id,
      d.qty_needed,
      ing.unit_cost,
      st.on_hand_qty,
      st.reserved_qty
    FROM ingredient_demand d
    JOIN public.ingredients ing ON ing.id = d.ingredient_id
    JOIN public.inventory_stock st ON st.ingredient_id = d.ingredient_id
    ORDER BY d.ingredient_id ASC
  LOOP
    UPDATE public.inventory_stock
       SET reserved_qty = reserved_qty + rec_ing.qty_needed,
           updated_by = v_actor_id
     WHERE ingredient_id = rec_ing.ingredient_id;

    INSERT INTO public.inventory_transactions (
      ingredient_id,
      transaction_type,
      quantity_delta,
      on_hand_before,
      on_hand_after,
      reserved_before,
      reserved_after,
      unit_cost_snapshot,
      reference_order_id,
      performed_by,
      notes
    ) VALUES (
      rec_ing.ingredient_id,
      'reservation',
      -rec_ing.qty_needed,
      rec_ing.on_hand_qty,
      rec_ing.on_hand_qty,
      rec_ing.reserved_qty,
      rec_ing.reserved_qty + rec_ing.qty_needed,
      rec_ing.unit_cost,
      v_order_id,
      v_actor_id,
      format('حجز مخزون تلقائي للطلب رقم %s', v_order_number)
    );
  END LOOP;

  -- 8. Sync menu availability if any ingredient crossed below recipe threshold
  PERFORM public.sync_menu_availability_for_ingredients(v_affected_ingredients);

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'order_status', 'pending',
    'payment_status', 'unpaid',
    'inventory_state', CASE WHEN array_length(v_affected_ingredients, 1) IS NULL THEN 'none' ELSE 'reserved' END,
    'subtotal', v_subtotal,
    'discount_amount', v_discount,
    'tax_amount', v_tax_amount,
    'total_amount', v_total,
    'estimated_prep_minutes', v_estimated_prep
  );
END;
$$;

-- ============================================================================
-- 4. Atomic Inventory Consumption on Kitchen Preparation (Anti-Double-Deduction)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.consume_order_inventory_atomic(
  p_order_id uuid,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_actor uuid := COALESCE(p_actor_id, public.current_app_user_id());
  rec record;
BEGIN
  SELECT *
    INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: Order % does not exist', p_order_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_order.inventory_state = 'consumed' THEN
    RAISE EXCEPTION 'DOUBLE_DEDUCTION_PREVENTED: Inventory for order % is already consumed', v_order.order_number
      USING ERRCODE = 'P0001';
  END IF;

  IF v_order.order_status = 'cancelled' OR v_order.inventory_state = 'released' THEN
    RAISE EXCEPTION 'INVALID_ORDER_STATE: Cannot consume inventory for cancelled/released order %', v_order.order_number
      USING ERRCODE = 'P0001';
  END IF;

  IF v_order.inventory_state = 'reserved' THEN
    FOR rec IN
      SELECT
        tx.ingredient_id,
        ABS(tx.quantity_delta) AS reserved_amount,
        tx.unit_cost_snapshot,
        st.on_hand_qty,
        st.reserved_qty
      FROM public.inventory_transactions tx
      JOIN public.inventory_stock st ON st.ingredient_id = tx.ingredient_id
      WHERE tx.reference_order_id = p_order_id
        AND tx.transaction_type = 'reservation'
      ORDER BY tx.ingredient_id ASC
      FOR UPDATE OF st
    LOOP
      UPDATE public.inventory_stock
         SET on_hand_qty  = on_hand_qty - rec.reserved_amount,
             reserved_qty = reserved_qty - rec.reserved_amount,
             updated_by   = v_actor
       WHERE ingredient_id = rec.ingredient_id;

      INSERT INTO public.inventory_transactions (
        ingredient_id,
        transaction_type,
        quantity_delta,
        on_hand_before,
        on_hand_after,
        reserved_before,
        reserved_after,
        unit_cost_snapshot,
        reference_order_id,
        performed_by,
        notes
      ) VALUES (
        rec.ingredient_id,
        'consumption',
        -rec.reserved_amount,
        rec.on_hand_qty,
        rec.on_hand_qty - rec.reserved_amount,
        rec.reserved_qty,
        rec.reserved_qty - rec.reserved_amount,
        rec.unit_cost_snapshot,
        p_order_id,
        v_actor,
        format('خصم استهلاك فعلي للمطبخ للطلب رقم %s', v_order.order_number)
      );
    END LOOP;
  END IF;

  UPDATE public.orders
     SET inventory_state = 'consumed',
         order_status = CASE
           WHEN order_status IN ('pending', 'confirmed') THEN 'preparing'::public.order_lifecycle_status
           ELSE order_status
         END,
         confirmed_at = COALESCE(confirmed_at, clock_timestamp()),
         prep_started_at = COALESCE(prep_started_at, clock_timestamp())
   WHERE id = p_order_id;

  UPDATE public.order_items
     SET item_status = 'preparing',
         started_at = COALESCE(started_at, clock_timestamp())
   WHERE order_id = p_order_id
     AND item_status = 'pending';

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'order_status', 'preparing',
    'inventory_state', 'consumed'
  );
END;
$$;

-- ============================================================================
-- 5. Atomic Order Cancellation & Reservation Release
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cancel_order_atomic(
  p_order_id uuid,
  p_actor_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'إلغاء الطلب قبل التحضير'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_actor uuid := COALESCE(p_actor_id, public.current_app_user_id());
  v_released_ingredients uuid[] := '{}';
  rec record;
BEGIN
  SELECT *
    INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: Order % does not exist', p_order_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_order.order_status = 'cancelled' THEN
    RAISE EXCEPTION 'ALREADY_CANCELLED: Order % is already cancelled', v_order.order_number
      USING ERRCODE = 'P0001';
  END IF;

  IF v_order.inventory_state = 'consumed' OR v_order.order_status IN ('preparing', 'ready', 'served', 'completed') THEN
    RAISE EXCEPTION 'CANNOT_AUTO_RELEASE_CONSUMED: Order % already entered preparation/consumption', v_order.order_number
      USING ERRCODE = 'P0001';
  END IF;

  IF v_order.inventory_state = 'reserved' THEN
    FOR rec IN
      SELECT
        tx.ingredient_id,
        ABS(tx.quantity_delta) AS reserved_amount,
        tx.unit_cost_snapshot,
        st.on_hand_qty,
        st.reserved_qty
      FROM public.inventory_transactions tx
      JOIN public.inventory_stock st ON st.ingredient_id = tx.ingredient_id
      WHERE tx.reference_order_id = p_order_id
        AND tx.transaction_type = 'reservation'
      ORDER BY tx.ingredient_id ASC
      FOR UPDATE OF st
    LOOP
      UPDATE public.inventory_stock
         SET reserved_qty = reserved_qty - rec.reserved_amount,
             updated_by   = v_actor
       WHERE ingredient_id = rec.ingredient_id;

      INSERT INTO public.inventory_transactions (
        ingredient_id,
        transaction_type,
        quantity_delta,
        on_hand_before,
        on_hand_after,
        reserved_before,
        reserved_after,
        unit_cost_snapshot,
        reference_order_id,
        performed_by,
        notes
      ) VALUES (
        rec.ingredient_id,
        'release',
        rec.reserved_amount,
        rec.on_hand_qty,
        rec.on_hand_qty,
        rec.reserved_qty,
        rec.reserved_qty - rec.reserved_amount,
        rec.unit_cost_snapshot,
        p_order_id,
        v_actor,
        format('تحرير مخزون محجوز بسبب إلغاء الطلب %s: %s', v_order.order_number, COALESCE(p_reason, ''))
      );

      v_released_ingredients := array_append(v_released_ingredients, rec.ingredient_id);
    END LOOP;
  END IF;

  UPDATE public.orders
     SET order_status = 'cancelled'::public.order_lifecycle_status,
         inventory_state = CASE
           WHEN inventory_state = 'reserved' THEN 'released'::public.inventory_commitment_state
           ELSE inventory_state
         END,
         cancellation_reason = p_reason,
         cancelled_at = clock_timestamp()
   WHERE id = p_order_id;

  UPDATE public.order_items
     SET item_status = 'cancelled'
   WHERE order_id = p_order_id;

  PERFORM public.sync_menu_availability_for_ingredients(v_released_ingredients);

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'order_number', v_order.order_number,
    'order_status', 'cancelled',
    'inventory_state', CASE WHEN v_order.inventory_state = 'reserved' THEN 'released' ELSE v_order.inventory_state END
  );
END;
$$;

-- ============================================================================
-- 6. Atomic Ingredient Restock / Adjustment / Waste (UC-06)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.restock_ingredient_atomic(
  p_ingredient_id uuid,
  p_quantity_delta numeric,
  p_tx_type public.inventory_tx_type DEFAULT 'restock',
  p_actor_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_stock public.inventory_stock%ROWTYPE;
  v_unit_cost numeric(10,2);
  v_new_on_hand numeric(12,3);
  v_actor uuid := COALESCE(p_actor_id, public.current_app_user_id());
BEGIN
  IF p_tx_type NOT IN ('initial_stock', 'restock', 'waste', 'adjustment') THEN
    RAISE EXCEPTION 'INVALID_TX_TYPE: Transaction type % is reserved for order lifecycle RPCs', p_tx_type
      USING ERRCODE = '22023';
  END IF;

  IF p_quantity_delta IS NULL OR p_quantity_delta = 0 THEN
    RAISE EXCEPTION 'ZERO_QUANTITY_DELTA: Quantity delta must be non-zero'
      USING ERRCODE = '22023';
  END IF;

  IF p_tx_type IN ('initial_stock', 'restock') AND p_quantity_delta < 0 THEN
    RAISE EXCEPTION 'POSITIVE_DELTA_REQUIRED: % requires positive quantity_delta', p_tx_type
      USING ERRCODE = '22023';
  END IF;

  IF p_tx_type = 'waste' AND p_quantity_delta > 0 THEN
    RAISE EXCEPTION 'NEGATIVE_DELTA_REQUIRED: waste requires negative quantity_delta'
      USING ERRCODE = '22023';
  END IF;

  SELECT unit_cost INTO v_unit_cost FROM public.ingredients WHERE id = p_ingredient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INGREDIENT_NOT_FOUND: Ingredient % does not exist', p_ingredient_id
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
    INTO v_stock
    FROM public.inventory_stock
   WHERE ingredient_id = p_ingredient_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'STOCK_ROW_NOT_FOUND: Inventory stock record for % does not exist', p_ingredient_id
      USING ERRCODE = 'P0002';
  END IF;

  v_new_on_hand := ROUND(v_stock.on_hand_qty + p_quantity_delta, 3);

  IF v_new_on_hand < v_stock.reserved_qty THEN
    RAISE EXCEPTION 'NEGATIVE_AVAILABLE_PREVENTED: New on_hand (%) cannot fall below reserved_qty (%)',
      v_new_on_hand, v_stock.reserved_qty
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.inventory_stock
     SET on_hand_qty = v_new_on_hand,
         last_restocked_at = CASE WHEN p_tx_type IN ('initial_stock', 'restock') THEN clock_timestamp() ELSE last_restocked_at END,
         last_counted_at = CASE WHEN p_tx_type = 'adjustment' THEN clock_timestamp() ELSE last_counted_at END,
         updated_by = v_actor
   WHERE ingredient_id = p_ingredient_id
   RETURNING * INTO v_stock;

  INSERT INTO public.inventory_transactions (
    ingredient_id,
    transaction_type,
    quantity_delta,
    on_hand_before,
    on_hand_after,
    reserved_before,
    reserved_after,
    unit_cost_snapshot,
    performed_by,
    notes
  ) VALUES (
    p_ingredient_id,
    p_tx_type,
    ROUND(p_quantity_delta, 3),
    v_new_on_hand - ROUND(p_quantity_delta, 3),
    v_new_on_hand,
    v_stock.reserved_qty,
    v_stock.reserved_qty,
    v_unit_cost,
    v_actor,
    COALESCE(p_notes, format('تحديث رصيد المخزون (%s)', p_tx_type))
  );

  PERFORM public.sync_menu_availability_for_ingredients(ARRAY[p_ingredient_id]);

  RETURN jsonb_build_object(
    'ingredient_id', p_ingredient_id,
    'on_hand_qty', v_stock.on_hand_qty,
    'reserved_qty', v_stock.reserved_qty,
    'available_qty', v_stock.available_qty,
    'stock_status', v_stock.stock_status
  );
END;
$$;

-- ============================================================================
-- 7. Atomic Invoice & Multi-Attempt Payment Recording (UC-11)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_payment_atomic(
  p_order_id uuid,
  p_payment_method public.payment_method_type,
  p_amount numeric,
  p_succeeded boolean DEFAULT true,
  p_actor_id uuid DEFAULT NULL,
  p_external_reference varchar DEFAULT NULL,
  p_failure_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_actor uuid := COALESCE(p_actor_id, public.current_app_user_id());
  v_attempt integer;
  v_paid_sum numeric(12,2);
  v_payment_id uuid := gen_random_uuid();
  v_new_order_pay_status public.order_payment_status;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_AMOUNT: Payment amount must be > 0'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: Order % does not exist', p_order_id
      USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.invoices (
      invoice_number,
      order_id,
      customer_id,
      issued_by,
      subtotal,
      discount_amount,
      tax_amount,
      total_amount,
      status
    ) VALUES (
      format('INV-%s-%s', to_char(clock_timestamp(), 'YYYYMMDD'), upper(substr(replace(p_order_id::text, '-', ''), 1, 6))),
      p_order_id,
      v_order.customer_id,
      v_actor,
      v_order.subtotal,
      v_order.discount_amount,
      v_order.tax_amount,
      v_order.total_amount,
      'issued'
    )
    RETURNING * INTO v_invoice;
  END IF;

  SELECT COALESCE(MAX(attempt_number), 0) + 1
    INTO v_attempt
    FROM public.payments
   WHERE invoice_id = v_invoice.id;

  INSERT INTO public.payments (
    id,
    invoice_id,
    order_id,
    processed_by,
    payment_method,
    amount,
    status,
    attempt_number,
    external_reference,
    failure_reason,
    paid_at
  ) VALUES (
    v_payment_id,
    v_invoice.id,
    p_order_id,
    v_actor,
    p_payment_method,
    ROUND(p_amount, 2),
    CASE WHEN p_succeeded THEN 'succeeded'::public.payment_tx_status ELSE 'failed'::public.payment_tx_status END,
    v_attempt,
    p_external_reference,
    CASE WHEN p_succeeded THEN NULL ELSE COALESCE(p_failure_reason, 'فشل إتمام عملية الدفع') END,
    CASE WHEN p_succeeded THEN clock_timestamp() ELSE NULL END
  );

  SELECT COALESCE(SUM(amount), 0.00)
    INTO v_paid_sum
    FROM public.payments
   WHERE invoice_id = v_invoice.id
     AND status = 'succeeded';

  IF v_paid_sum >= v_invoice.total_amount THEN
    v_new_order_pay_status := 'paid';
    UPDATE public.invoices
       SET status = 'paid',
           paid_at = COALESCE(paid_at, clock_timestamp())
     WHERE id = v_invoice.id;
  ELSIF v_paid_sum > 0 THEN
    v_new_order_pay_status := 'partially_paid';
  ELSIF NOT p_succeeded THEN
    v_new_order_pay_status := 'failed';
  ELSE
    v_new_order_pay_status := 'pending';
  END IF;

  -- Notice: order_status is NOT altered here — preserving strict independence
  -- between order preparation lifecycle and financial payment lifecycle!
  UPDATE public.orders
     SET payment_status = v_new_order_pay_status
   WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'invoice_id', v_invoice.id,
    'invoice_number', v_invoice.invoice_number,
    'attempt_number', v_attempt,
    'payment_tx_status', CASE WHEN p_succeeded THEN 'succeeded' ELSE 'failed' END,
    'order_payment_status', v_new_order_pay_status,
    'total_paid', v_paid_sum
  );
END;
$$;
