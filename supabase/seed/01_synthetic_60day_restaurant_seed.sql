-- ============================================================================
-- Seed File : supabase/seed/01_synthetic_60day_restaurant_seed.sql
-- Project   : Smart Restaurant AI Workflow System
-- Notice    : *** SYNTHETIC SIMULATION DATA ONLY (بيانات محاكاة اصطناعية بالكامل) ***
--             This dataset is 100% computer-generated synthetic data simulating
--             65 days of restaurant operations across all 27 tables and 6 roles.
--             It does NOT contain or represent real customer or business data.
-- ============================================================================

BEGIN;

-- Guard against accidental duplicate seed runs
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE email = 'owner@synthetic-restaurant.local') THEN
    RAISE NOTICE 'Synthetic seed data already loaded — skipping duplicate insertion.';
    RETURN;
  END IF;
END
$$;

-- ============================================================================
-- 1. Seed Core Users (All 6 Roles) + Customer Profiles + Employees
-- ============================================================================
DO $$
DECLARE
  v_owner_id uuid := '10000000-0000-0000-0000-000000000001';
  v_mgr1_id  uuid := '10000000-0000-0000-0000-000000000002';
  v_mgr2_id  uuid := '10000000-0000-0000-0000-000000000003';
  v_rec1_id  uuid := '10000000-0000-0000-0000-000000000004';
  v_rec2_id  uuid := '10000000-0000-0000-0000-000000000005';
  v_rec3_id  uuid := '10000000-0000-0000-0000-000000000006';
  v_kch1_id  uuid := '10000000-0000-0000-0000-000000000007';
  v_kch2_id  uuid := '10000000-0000-0000-0000-000000000008';
  v_kch3_id  uuid := '10000000-0000-0000-0000-000000000009';
  v_kch4_id  uuid := '10000000-0000-0000-0000-000000000010';
  v_inv1_id  uuid := '10000000-0000-0000-0000-000000000011';
  v_inv2_id  uuid := '10000000-0000-0000-0000-000000000012';

  v_cat_appetizers uuid := '20000000-0000-0000-0000-000000000001';
  v_cat_grills     uuid := '20000000-0000-0000-0000-000000000002';
  v_cat_mains      uuid := '20000000-0000-0000-0000-000000000003';
  v_cat_bakery     uuid := '20000000-0000-0000-0000-000000000004';
  v_cat_drinks     uuid := '20000000-0000-0000-0000-000000000005';
  v_cat_desserts   uuid := '20000000-0000-0000-0000-000000000006';

  v_first_names text[] := ARRAY[
    'سامر','رنا','مازن','لين','طارق','هبة','فراس','ديما','باسل','نور',
    'كريم','سارة','وسيم','ريم','حسان','مايا','زياد','علا','نبيل','لينا',
    'رامي','دانة','غسان','سلمى','عماد','ندى','وائل','تالا','مهند','يارا',
    'يزن','روان','بلال','جنى','أنس','مريم','مروان','شهد','عمر','حلا'
  ];
  v_last_names text[] := ARRAY[
    'الحلبي','الشامي','الخطيب','العلي','النابلسي','الحموي','السيد','النجار','القاسم','الأحمد'
  ];
  v_cat_ids uuid[];
  v_cust_ids uuid[] := '{}';
  v_table_ids uuid[] := '{}';
  v_menu_ids uuid[] := '{}';
  v_emp_ids uuid[] := '{}';
  v_chef_emp_ids uuid[] := '{}';
  v_uid uuid;
  v_tid uuid;
  v_oid uuid;
  v_inv_id uuid;
  v_rev_id uuid;
  v_sched_id uuid;
  v_shift_a uuid;
  v_shift_b uuid;
  v_day_offset integer;
  v_day_date date;
  v_orders_today integer;
  v_ord_idx integer;
  v_item_count integer;
  v_k integer;
  v_chosen_customer uuid;
  v_chosen_table uuid;
  v_chosen_chef uuid;
  v_chosen_menu uuid;
  v_item_price numeric(10,2);
  v_qty integer;
  v_subtotal numeric(12,2);
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_placed_ts timestamptz;
  v_order_type public.order_type;
  v_pay_method public.payment_method_type;
  v_rating smallint;
  v_oi_rec record;
  v_ing_rec record;
  v_live_result jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE id = v_owner_id) THEN
    RETURN;
  END IF;

  -- 1.1 Staff & Executive Accounts (12 staff users across 5 internal roles)
  INSERT INTO public.users (id, email, phone, full_name, role, account_status, created_at)
  VALUES
    (v_owner_id, 'owner@synthetic-restaurant.local',     '+963900000001', 'خالد المنصور (حساب محاكاة - المالك)',          'owner',             'active', now() - interval '90 days'),
    (v_mgr1_id,  'manager1@synthetic-restaurant.local',  '+963900000002', 'أحمد الدمشقي (حساب محاكاة - مدير الصالة)',      'manager',           'active', now() - interval '85 days'),
    (v_mgr2_id,  'manager2@synthetic-restaurant.local',  '+963900000003', 'رشا الكيلاني (حساب محاكاة - المدير المناوب)',   'manager',           'active', now() - interval '85 days'),
    (v_rec1_id,  'reception1@synthetic-restaurant.local','+963900000004', 'لجين العبدالله (حساب محاكاة - استقبال)',        'receptionist',      'active', now() - interval '80 days'),
    (v_rec2_id,  'reception2@synthetic-restaurant.local','+963900000005', 'عامر السعدي (حساب محاكاة - استقبال)',           'receptionist',      'active', now() - interval '80 days'),
    (v_rec3_id,  'reception3@synthetic-restaurant.local','+963900000006', 'دارين حسن (حساب محاكاة - استقبال مسائي)',       'receptionist',      'active', now() - interval '75 days'),
    (v_kch1_id,  'chef1@synthetic-restaurant.local',     '+963900000007', 'محمود الشوا (حساب محاكاة - رئيس قسم المشويات)', 'kitchen_staff',     'active', now() - interval '80 days'),
    (v_kch2_id,  'chef2@synthetic-restaurant.local',     '+963900000008', 'سليمان حداد (حساب محاكاة - طاهي المطبخ الساخن)','kitchen_staff',     'active', now() - interval '80 days'),
    (v_kch3_id,  'chef3@synthetic-restaurant.local',     '+963900000009', 'آية البكري (حساب محاكاة - المقبلات والمعجنات)', 'kitchen_staff',     'active', now() - interval '78 days'),
    (v_kch4_id,  'chef4@synthetic-restaurant.local',     '+963900000010', 'جلال مراد (حساب محاكاة - الحلويات والمشروبات)', 'kitchen_staff',     'active', now() - interval '78 days'),
    (v_inv1_id,  'inventory1@synthetic-restaurant.local','+963900000011', 'ماهر الزين (حساب محاكاة - مسؤول المخزون)',      'inventory_officer', 'active', now() - interval '82 days'),
    (v_inv2_id,  'inventory2@synthetic-restaurant.local','+963900000012', 'سوسن خوري (حساب محاكاة - أمين المستودع)',       'inventory_officer', 'active', now() - interval '76 days');

  -- 1.2 Menu Categories (6 structured categories)
  INSERT INTO public.menu_categories (id, slug, name_ar, name_en, description_ar, display_order)
  VALUES
    (v_cat_appetizers, 'appetizers', 'المقبلات والسلطات',     'Appetizers & Salads', 'مقبلات شامية باردة وساخنة وسلطات طازجة', 1),
    (v_cat_grills,     'grills',     'المشويات الشرقية',      'Charcoal Grills',     'مشويات طازجة على الفحم بتتبيلة المطعم الخاصة', 2),
    (v_cat_mains,      'mains',      'الأطباق الرئيسية',      'Main Courses',        'أطباق شرقية وغربية متكاملة', 3),
    (v_cat_bakery,     'bakery',     'المعجنات والفرن',       'Oven & Pastries',     'بيتزا وفطائر مخبوزة طازجاً في الفرن الحجري', 4),
    (v_cat_drinks,     'beverages',  'المشروبات الطبيعية',    'Fresh Beverages',     'عصائر طبيعية ومشروبات ساخنة وباردة', 5),
    (v_cat_desserts,   'desserts',   'الحلويات الشرقية',      'Desserts',            'حلويات شرقية وغربية محضرة يومياً', 6);

  v_cat_ids := ARRAY[v_cat_appetizers, v_cat_grills, v_cat_mains, v_cat_bakery, v_cat_drinks, v_cat_desserts];

  -- 1.3 Synthetic Customers (40 customers + customer_profiles)
  FOR i IN 1..40 LOOP
    v_uid := ('11000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid;
    v_cust_ids := array_append(v_cust_ids, v_uid);

    INSERT INTO public.users (
      id, email, phone, full_name, role, account_status,
      notifications_enabled, created_at
    ) VALUES (
      v_uid,
      format('customer%s@synthetic-restaurant.local', lpad(i::text, 2, '0')),
      format('+963944100%s', lpad(i::text, 3, '0')),
      format('%s %s', v_first_names[i], v_last_names[((i - 1) % 10) + 1]),
      'customer',
      'active',
      (i % 9 <> 0),
      now() - ((70 - (i % 30)) || ' days')::interval
    );

    INSERT INTO public.customer_profiles (
      user_id, joined_at, favorite_category_id, dietary_preferences,
      allergies, default_seating_zone, loyalty_points, notes
    ) VALUES (
      v_uid,
      now() - ((70 - (i % 30)) || ' days')::interval,
      v_cat_ids[((i - 1) % 6) + 1],
      CASE WHEN i % 5 = 0 THEN ARRAY['قليل الدسم'] WHEN i % 7 = 0 THEN ARRAY['مشويات'] ELSE ARRAY[]::text[] END,
      CASE WHEN i % 11 = 0 THEN ARRAY['مكسرات'] ELSE ARRAY[]::text[] END,
      CASE WHEN i % 3 = 0 THEN 'outdoor'::public.table_zone ELSE 'indoor'::public.table_zone END,
      (i * 15),
      '[SYNTHETIC_SIMULATION_PROFILE]'
    );
  END LOOP;

  -- 1.4 Employees & Availability Windows (11 operational staff + executive record)
  INSERT INTO public.employees (id, user_id, employee_code, job_title, department, kitchen_station, salary_monthly, hourly_rate, skills, hire_date)
  VALUES
    ('30000000-0000-0000-0000-000000000001', v_mgr1_id, 'EMP-001', 'مدير الصالة والعمليات', 'management', NULL,       4500000, 22000, ARRAY['operations','scheduling','analytics'], CURRENT_DATE - 300),
    ('30000000-0000-0000-0000-000000000002', v_mgr2_id, 'EMP-002', 'المدير المناوب المسائي', 'management', NULL,      4200000, 21000, ARRAY['operations','quality'],                CURRENT_DATE - 260),
    ('30000000-0000-0000-0000-000000000003', v_rec1_id, 'EMP-003', 'موظفة استقبال رئيسية',  'front_desk', NULL,       2600000, 13000, ARRAY['reservations','billing','pos'],        CURRENT_DATE - 220),
    ('30000000-0000-0000-0000-000000000004', v_rec2_id, 'EMP-004', 'موظف استقبال وكاشير',   'front_desk', NULL,       2500000, 12500, ARRAY['billing','waitlist'],                  CURRENT_DATE - 200),
    ('30000000-0000-0000-0000-000000000005', v_rec3_id, 'EMP-005', 'موظفة استقبال مسائية',  'front_desk', NULL,       2500000, 12500, ARRAY['reservations','customer_care'],        CURRENT_DATE - 180),
    ('30000000-0000-0000-0000-000000000006', v_kch1_id, 'EMP-006', 'شيف المشويات الأول',    'kitchen',    'grill',    3800000, 19000, ARRAY['grill','kebab','meat_prep'],           CURRENT_DATE - 290),
    ('30000000-0000-0000-0000-000000000007', v_kch2_id, 'EMP-007', 'شيف الأطباق الساخنة',   'kitchen',    'hot_line', 3500000, 17500, ARRAY['hot_line','rice','sauces'],            CURRENT_DATE - 250),
    ('30000000-0000-0000-0000-000000000008', v_kch3_id, 'EMP-008', 'شيف المقبلات والفرن',   'kitchen',    'bakery',   3200000, 16000, ARRAY['cold_mezze','oven','pastry'],          CURRENT_DATE - 210),
    ('30000000-0000-0000-0000-000000000009', v_kch4_id, 'EMP-009', 'شيف الحلويات والعصائر', 'kitchen',    'dessert',  3000000, 15000, ARRAY['desserts','beverages'],                CURRENT_DATE - 190),
    ('30000000-0000-0000-0000-000000000010', v_inv1_id, 'EMP-010', 'مسؤول المخزون والمشتريات','inventory', NULL,      3100000, 15500, ARRAY['procurement','stock_audit'],           CURRENT_DATE - 270),
    ('30000000-0000-0000-0000-000000000011', v_inv2_id, 'EMP-011', 'أمين المستودع الغذائي',  'inventory', NULL,       2700000, 13500, ARRAY['receiving','cold_chain'],              CURRENT_DATE - 175);

  SELECT array_agg(id ORDER BY employee_code) INTO v_emp_ids FROM public.employees;
  SELECT array_agg(id ORDER BY employee_code) INTO v_chef_emp_ids FROM public.employees WHERE department = 'kitchen';

  -- Weekly availability for every employee (6 working days per week)
  FOR i IN 1..array_length(v_emp_ids, 1) LOOP
    FOR d IN 0..6 LOOP
      IF d <> (i % 7) THEN
        INSERT INTO public.employee_availability (
          employee_id, day_of_week, start_time, end_time, is_available, preference_weight, notes
        ) VALUES (
          v_emp_ids[i],
          d,
          CASE WHEN i % 2 = 1 THEN '10:00'::time ELSE '15:00'::time END,
          CASE WHEN i % 2 = 1 THEN '18:00'::time ELSE '23:00'::time END,
          true,
          CASE WHEN d IN (4, 5) THEN 5 ELSE 3 END,
          'نافذة توافر أسبوعية قياسية - بيانات محاكاة'
        );
      END IF;
    END LOOP;
  END LOOP;

  -- ==========================================================================
  -- 2. Ingredients (20 Core Ingredients) + Initial Warehouse Stock + BOM
  -- ==========================================================================
  INSERT INTO public.ingredients (id, code, name_ar, name_en, unit, unit_cost, storage_category, allergen_info, is_perishable, shelf_life_days, supplier_name)
  VALUES
    ('40000000-0000-0000-0000-000000000001', 'ING-LAMB',    'لحم غنم طازج',         'Fresh Lamb Meat',      'kg',    185000, 'chilled', NULL,       true,  5,  'مؤسسة البادية للحوم (محاكاة)'),
    ('40000000-0000-0000-0000-000000000002', 'ING-CHICKEN', 'صدر وفيليه دجاج طازج', 'Fresh Chicken Fillet', 'kg',    78000,  'chilled', NULL,       true,  4,  'مزارع الساحل للدواجن (محاكاة)'),
    ('40000000-0000-0000-0000-000000000003', 'ING-RICE',    'أرز بسمتي فاخر',       'Basmati Rice',         'kg',    28000,  'dry',     NULL,       false, 365,'شركة الغوطة للحبوب (محاكاة)'),
    ('40000000-0000-0000-0000-000000000004', 'ING-CHICKPEA','حمص حب مجفف',          'Dry Chickpeas',        'kg',    22000,  'dry',     NULL,       false, 365,'شركة الغوطة للحبوب (محاكاة)'),
    ('40000000-0000-0000-0000-000000000005', 'ING-TAHINI',  'طحينة سمسم بلدي',      'Sesame Tahini',        'kg',    65000,  'dry',     'سمسم',     false, 180,'معصرة الشام (محاكاة)'),
    ('40000000-0000-0000-0000-000000000006', 'ING-OLIVEOIL','زيت زيتون بكر ممتاز',  'Extra Virgin Olive Oil','liter', 95000, 'dry',     NULL,       false, 365,'معاصر عفرين والساحل (محاكاة)'),
    ('40000000-0000-0000-0000-000000000007', 'ING-TOMATO',  'بندورة طازجة',         'Fresh Tomatoes',       'kg',    12000,  'produce', NULL,       true,  6,  'سوق الهال المركزي (محاكاة)'),
    ('40000000-0000-0000-0000-000000000008', 'ING-PARSLEY', 'بقدونس وخضار ورقية',   'Fresh Parsley & Greens','kg',   14000,  'produce', NULL,       true,  3,  'سوق الهال المركزي (محاكاة)'),
    ('40000000-0000-0000-0000-000000000009', 'ING-EGGPLANT','باذنجان بلدي',         'Fresh Eggplant',       'kg',    11000,  'produce', NULL,       true,  6,  'سوق الهال المركزي (محاكاة)'),
    ('40000000-0000-0000-0000-000000000010', 'ING-FLOUR',   'طحين قمح فاخر للمعجنات','Artisan Wheat Flour', 'kg',    15000,  'dry',     'غلوتين',   false, 180,'مطاحن الفرات (محاكاة)'),
    ('40000000-0000-0000-0000-000000000011', 'ING-MOZZ',    'جبنة موزاريلا وعكاوي',  'Mozzarella & Akkawi', 'kg',    110000, 'chilled', 'ألبان',    true,  21, 'ألبان القلمون (محاكاة)'),
    ('40000000-0000-0000-0000-000000000012', 'ING-YOGURT',  'لبن رائب وكريمة طبخ',  'Yogurt & Dairy Cream', 'kg',    32000,  'chilled', 'ألبان',    true,  7,  'ألبان القلمون (محاكاة)'),
    ('40000000-0000-0000-0000-000000000013', 'ING-LEMON',   'ليمون طازج',           'Fresh Lemons',         'kg',    16000,  'produce', NULL,       true,  10, 'مزارع طرطوس (محاكاة)'),
    ('40000000-0000-0000-0000-000000000014', 'ING-MINT',    'نعناع أخضر طازج',      'Fresh Mint',           'kg',    18000,  'produce', NULL,       true,  3,  'سوق الهال المركزي (محاكاة)'),
    ('40000000-0000-0000-0000-000000000015', 'ING-ORANGE',  'برتقال عصير طازج',     'Juicing Oranges',      'kg',    14000,  'produce', NULL,       true,  12, 'مزارع اللاذقية (محاكاة)'),
    ('40000000-0000-0000-0000-000000000016', 'ING-PISTACH', 'فستق حلبي مقشور',      'Aleppo Pistachios',    'kg',    320000, 'dry',     'مكسرات',   false, 180,'تجار حلب للمكسرات (محاكاة)'),
    ('40000000-0000-0000-0000-000000000017', 'ING-KUNAFA',  'عجينة كنافة طازجة',    'Fresh Kunafa Dough',   'kg',    42000,  'chilled', 'غلوتين',   true,  5,  'مخبز الشام للحلويات (محاكاة)'),
    ('40000000-0000-0000-0000-000000000018', 'ING-SUGAR',   'سكر وقطر الحلويات',    'Sugar & Syrup Base',   'kg',    19000,  'dry',     NULL,       false, 365,'شركة الغوطة للحبوب (محاكاة)'),
    ('40000000-0000-0000-0000-000000000019', 'ING-POTATO',  'بطاطا طازجة للقلي',    'Fresh Potatoes',       'kg',    13000,  'produce', NULL,       true,  20, 'سوق الهال المركزي (محاكاة)'),
    ('40000000-0000-0000-0000-000000000020', 'ING-COFFEE',  'بن عربي محمص بالهال',  'Arabic Coffee Blend',  'kg',    195000, 'dry',     NULL,       false, 180,'محمصة الفيحاء (محاكاة)');

  -- Create initial inventory_stock rows with realistic healthy + 2 low/critical items to trigger purchase_suggestions
  INSERT INTO public.inventory_stock (
    ingredient_id, on_hand_qty, reserved_qty, min_threshold, critical_threshold, target_par_level, last_restocked_at, updated_by
  )
  SELECT
    ing.id,
    CASE
      WHEN ing.code = 'ING-PISTACH' THEN 2.400   -- Low stock scenario
      WHEN ing.code = 'ING-KUNAFA'  THEN 1.800   -- Critical stock scenario
      ELSE 45.000
    END,
    0.000,
    CASE WHEN ing.code IN ('ING-PISTACH', 'ING-COFFEE') THEN 4.000 ELSE 12.000 END,
    CASE WHEN ing.code IN ('ING-PISTACH', 'ING-COFFEE') THEN 1.500 ELSE 4.000 END,
    CASE WHEN ing.code IN ('ING-PISTACH', 'ING-COFFEE') THEN 12.000 ELSE 55.000 END,
    now() - interval '3 days',
    v_inv1_id
  FROM public.ingredients ing;

  -- Record opening initial_stock transactions in immutable audit ledger
  INSERT INTO public.inventory_transactions (
    ingredient_id, transaction_type, quantity_delta,
    on_hand_before, on_hand_after, reserved_before, reserved_after,
    unit_cost_snapshot, performed_by, notes, created_at
  )
  SELECT
    st.ingredient_id,
    'initial_stock',
    st.on_hand_qty,
    0.000,
    st.on_hand_qty,
    0.000,
    0.000,
    ing.unit_cost,
    v_inv1_id,
    '[SYNTHETIC] رصيد افتتاحي للمحاكاة قبل 65 يوماً',
    now() - interval '65 days'
  FROM public.inventory_stock st
  JOIN public.ingredients ing ON ing.id = st.ingredient_id;

  -- 2.2 Menu Items (16 signature dishes across 6 categories)
  INSERT INTO public.menu_items (id, category_id, sku, name_ar, name_en, description_ar, price, prep_time_minutes, calories, tags, is_featured, popularity_score)
  VALUES
    ('50000000-0000-0000-0000-000000000001', v_cat_appetizers, 'APP-001', 'حمص شامي بزيت الزيتون',     'Damascene Hummus',       'حمص ناعم بالطحينة وزيت الزيتون البكر', 28000, 6,  380, ARRAY['نباتي','شامي'], true,  92.5),
    ('50000000-0000-0000-0000-000000000002', v_cat_appetizers, 'APP-002', 'متبل باذنجان مشوي',         'Smoky Baba Ghanoush',    'باذنجان مشوي على الفحم مع طحينة وليمون', 30000, 7,  320, ARRAY['نباتي'],        false, 84.0),
    ('50000000-0000-0000-0000-000000000003', v_cat_appetizers, 'APP-003', 'تبولة شامية طازجة',         'Fresh Tabbouleh',        'بقدونس مفروم مع بندورة وعصير ليمون وزيت زيتون', 26000, 8, 240, ARRAY['صحي','نباتي'], true, 88.2),
    ('50000000-0000-0000-0000-000000000004', v_cat_appetizers, 'APP-004', 'بطاطا مقلية مقرمشة',        'Crispy French Fries',    'بطاطا طازجة مقلية تقدم ساخنة', 24000, 9,  410, ARRAY['عائلي'],        false, 86.0),
    ('50000000-0000-0000-0000-000000000005', v_cat_grills,     'GRL-001', 'مشاوي مشكلة فاخرة',         'Royal Mixed Grill',      'تشكيلة كباب وشقف وشيش طاووق على الفحم', 145000, 22, 890, ARRAY['مشويات','الأكثر_طلباً'], true, 98.4),
    ('50000000-0000-0000-0000-000000000006', v_cat_grills,     'GRL-002', 'كباب حلبي بالفستق',         'Aleppo Pistachio Kebab', 'كباب غنم طازج متبل وممزوج بالفستق الحلبي', 135000, 20, 840, ARRAY['مشويات','حلبي'], true, 94.1),
    ('50000000-0000-0000-0000-000000000007', v_cat_grills,     'GRL-003', 'شيش طاووق متبل',            'Charcoal Shish Tawook',  'قطع صدر دجاج متبلة باللبن والثوم والليمون', 98000, 18, 640, ARRAY['دجاج','مشويات'], true, 91.7),
    ('50000000-0000-0000-0000-000000000008', v_cat_mains,      'MAN-001', 'كبسة دجاج بالفرن',          'Spiced Chicken Kabsa',   'أرز بسمتي مبهر مع نصف فروج محمر ومكسرات', 92000, 20, 780, ARRAY['أرز','دجاج'],   false, 87.3),
    ('50000000-0000-0000-0000-000000000009', v_cat_mains,      'MAN-002', 'شاكرية بلحم الغنم والأرز',  'Lamb Shakriyeh & Rice',  'لحم غنم مطهو باللبن العربي يقدم مع الأرز', 125000, 24, 820, ARRAY['تراثي','ألبان'], false, 85.9),
    ('50000000-0000-0000-0000-000000000010', v_cat_mains,      'MAN-003', 'فتة حمص بالسمن والفستق',    'Damascene Chickpea Fatteh','فتة شامية باللبن والطحينة والفستق الحلبي', 52000, 12, 590, ARRAY['تراثي'],        false, 83.4),
    ('50000000-0000-0000-0000-000000000011', v_cat_bakery,     'BAK-001', 'بيتزا مارغريتا الحجرية',    'Stone-Oven Margherita',  'صلصة بندورة طازجة وجبنة موزاريلا وزيت زيتون', 68000, 15, 720, ARRAY['فرن','جبنة'],   false, 89.0),
    ('50000000-0000-0000-0000-000000000012', v_cat_bakery,     'BAK-002', 'صفيحة شامية باللحم (دزينة)','Damascene Meat Sfiha',   'عجينة رقيقة بلحم الغنم والبندورة ودبس الرمان', 78000, 16, 690, ARRAY['فرن','شامي'],   true,  90.6),
    ('50000000-0000-0000-0000-000000000013', v_cat_drinks,     'DRK-001', 'ليموناضة بالنعناع الأخضر',  'Mint Lemonade',          'عصير ليمون طبيعي مضروب مع أوراق النعناع', 22000, 4,  140, ARRAY['منعش'],         true,  95.0),
    ('50000000-0000-0000-0000-000000000014', v_cat_drinks,     'DRK-002', 'عصير برتقال طبيعي طازج',    'Fresh Orange Juice',     'عصير برتقال ساحلي معصور عند الطلب', 24000, 4,  150, ARRAY['صحي'],          false, 88.5),
    ('50000000-0000-0000-0000-000000000015', v_cat_drinks,     'DRK-003', 'ركوة قهوة عربية بالهال',    'Cardamom Arabic Coffee', 'قهوة محضرة على الرمل تقدم لضيفين', 20000, 5,  30,  ARRAY['ساخن'],         false, 81.2),
    ('50000000-0000-0000-0000-000000000016', v_cat_desserts,   'DST-001', 'كنافة نابلسية بالجبنة والفستق','Hot Cheese Kunafa',   'كنافة ساخنة بالجبنة العكاوي والفستق الحلبي', 58000, 14, 540, ARRAY['حلويات','ساخن'], true,  96.2);

  SELECT array_agg(id ORDER BY sku) INTO v_menu_ids FROM public.menu_items;

  -- 2.3 Menu Item Ingredients (BOM / Recipes linking every dish to raw ingredients)
  INSERT INTO public.menu_item_ingredients (menu_item_id, ingredient_id, quantity_required, waste_factor_pct)
  VALUES
    -- APP-001 Hummus
    ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000004', 0.140, 2.0),
    ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000005', 0.045, 1.0),
    ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000006', 0.020, 0.0),
    ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000013', 0.030, 0.0),
    -- APP-002 Mutabbal
    ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000009', 0.280, 8.0),
    ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000005', 0.040, 0.0),
    ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000006', 0.015, 0.0),
    -- APP-003 Tabbouleh
    ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000008', 0.150, 5.0),
    ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000007', 0.120, 3.0),
    ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000006', 0.025, 0.0),
    ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000013', 0.050, 0.0),
    -- APP-004 Fries
    ('50000000-0000-0000-0000-000000000004', '40000000-0000-0000-0000-000000000019', 0.300, 5.0),
    -- GRL-001 Mixed Grill
    ('50000000-0000-0000-0000-000000000005', '40000000-0000-0000-0000-000000000001', 0.240, 4.0),
    ('50000000-0000-0000-0000-000000000005', '40000000-0000-0000-0000-000000000002', 0.160, 3.0),
    ('50000000-0000-0000-0000-000000000005', '40000000-0000-0000-0000-000000000007', 0.080, 0.0),
    -- GRL-002 Pistachio Kebab
    ('50000000-0000-0000-0000-000000000006', '40000000-0000-0000-0000-000000000001', 0.300, 4.0),
    ('50000000-0000-0000-0000-000000000006', '40000000-0000-0000-0000-000000000016', 0.035, 1.0),
    -- GRL-003 Shish Tawook
    ('50000000-0000-0000-0000-000000000007', '40000000-0000-0000-0000-000000000002', 0.320, 3.0),
    ('50000000-0000-0000-0000-000000000007', '40000000-0000-0000-0000-000000000012', 0.045, 0.0),
    ('50000000-0000-0000-0000-000000000007', '40000000-0000-0000-0000-000000000019', 0.120, 3.0),
    -- MAN-001 Chicken Kabsa
    ('50000000-0000-0000-0000-000000000008', '40000000-0000-0000-0000-000000000002', 0.350, 3.0),
    ('50000000-0000-0000-0000-000000000008', '40000000-0000-0000-0000-000000000003', 0.200, 1.0),
    ('50000000-0000-0000-0000-000000000008', '40000000-0000-0000-0000-000000000007', 0.080, 0.0),
    -- MAN-002 Lamb Shakriyeh
    ('50000000-0000-0000-0000-000000000009', '40000000-0000-0000-0000-000000000001', 0.260, 3.0),
    ('50000000-0000-0000-0000-000000000009', '40000000-0000-0000-0000-000000000012', 0.280, 2.0),
    ('50000000-0000-0000-0000-000000000009', '40000000-0000-0000-0000-000000000003', 0.180, 1.0),
    -- MAN-003 Chickpea Fatteh
    ('50000000-0000-0000-0000-000000000010', '40000000-0000-0000-0000-000000000004', 0.160, 1.0),
    ('50000000-0000-0000-0000-000000000010', '40000000-0000-0000-0000-000000000012', 0.120, 0.0),
    ('50000000-0000-0000-0000-000000000010', '40000000-0000-0000-0000-000000000005', 0.035, 0.0),
    ('50000000-0000-0000-0000-000000000010', '40000000-0000-0000-0000-000000000016', 0.015, 0.0),
    -- BAK-001 Margherita Pizza
    ('50000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000010', 0.220, 2.0),
    ('50000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000011', 0.150, 1.0),
    ('50000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000007', 0.100, 2.0),
    -- BAK-002 Meat Sfiha
    ('50000000-0000-0000-0000-000000000012', '40000000-0000-0000-0000-000000000010', 0.200, 2.0),
    ('50000000-0000-0000-0000-000000000012', '40000000-0000-0000-0000-000000000001', 0.180, 2.0),
    ('50000000-0000-0000-0000-000000000012', '40000000-0000-0000-0000-000000000007', 0.070, 0.0),
    -- DRK-001 Mint Lemonade
    ('50000000-0000-0000-0000-000000000013', '40000000-0000-0000-0000-000000000013', 0.180, 5.0),
    ('50000000-0000-0000-0000-000000000013', '40000000-0000-0000-0000-000000000014', 0.025, 2.0),
    ('50000000-0000-0000-0000-000000000013', '40000000-0000-0000-0000-000000000018', 0.030, 0.0),
    -- DRK-002 Fresh Orange Juice
    ('50000000-0000-0000-0000-000000000014', '40000000-0000-0000-0000-000000000015', 0.450, 5.0),
    -- DRK-003 Arabic Coffee
    ('50000000-0000-0000-0000-000000000015', '40000000-0000-0000-0000-000000000020', 0.025, 0.0),
    -- DST-001 Kunafa
    ('50000000-0000-0000-0000-000000000016', '40000000-0000-0000-0000-000000000017', 0.140, 2.0),
    ('50000000-0000-0000-0000-000000000016', '40000000-0000-0000-0000-000000000011', 0.110, 1.0),
    ('50000000-0000-0000-0000-000000000016', '40000000-0000-0000-0000-000000000016', 0.020, 0.0),
    ('50000000-0000-0000-0000-000000000016', '40000000-0000-0000-0000-000000000018', 0.050, 0.0);

  -- ==========================================================================
  -- 3. Restaurant Tables (14 tables: 9 Indoor + 5 Outdoor Terrace)
  -- ==========================================================================
  FOR i IN 1..14 LOOP
    v_tid := ('60000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid;
    v_table_ids := array_append(v_table_ids, v_tid);

    INSERT INTO public.restaurant_tables (id, table_number, label, capacity, zone, status)
    VALUES (
      v_tid,
      i,
      CASE WHEN i <= 9 THEN format('طاولة الصالة الداخلية #%s', i) ELSE format('طاولة التراس الخارجي #%s', i) END,
      CASE
        WHEN i IN (1, 2, 10) THEN 2
        WHEN i IN (3, 4, 5, 11, 12) THEN 4
        WHEN i IN (6, 7, 13, 14) THEN 6
        ELSE 8
      END,
      CASE WHEN i <= 9 THEN 'indoor'::public.table_zone ELSE 'outdoor'::public.table_zone END,
      'available'
    );
  END LOOP;

  -- ==========================================================================
  -- 4. Simulate 64 Historical Days of Restaurant Activity (Day -64 to Day -1)
  --    Covers: orders, order_items, inventory_transactions, restocks,
  --            reservations, waitlist_entries, invoices, payments,
  --            order_reviews, item_reviews, recommendation_events.
  -- ==========================================================================
  FOR v_day_offset IN REVERSE 64..1 LOOP
    v_day_date := CURRENT_DATE - v_day_offset;
    -- Higher volume on Thursday/Friday weekend peak (6 orders/day vs 4 orders/day)
    v_orders_today := CASE WHEN EXTRACT(DOW FROM v_day_date) IN (4, 5) THEN 6 ELSE 4 END;

    -- 4.1 Daily Reservations (2 non-overlapping reservations per day)
    FOR r_slot IN 1..2 LOOP
      v_chosen_customer := v_cust_ids[((v_day_offset + r_slot * 7) % 40) + 1];
      v_chosen_table := v_table_ids[((v_day_offset + r_slot * 3) % 7) + 3]; -- tables 3..9 all have capacity 4..8

      INSERT INTO public.reservations (
        confirmation_code,
        customer_id,
        table_id,
        party_size,
        preferred_zone,
        reserved_from,
        reserved_until,
        status,
        reminder_sent_at,
        seated_at,
        special_requests,
        created_by,
        created_at
      ) VALUES (
        format('SYN-%s-%s', to_char(v_day_date, 'MMDD'), lpad((v_day_offset * 10 + r_slot)::text, 4, '0')),
        v_chosen_customer,
        v_chosen_table,
        CASE WHEN r_slot = 1 THEN 3 ELSE 4 END,
        CASE WHEN r_slot = 1 THEN 'indoor'::public.table_zone ELSE 'outdoor'::public.table_zone END,
        (v_day_date::text || CASE WHEN r_slot = 1 THEN ' 13:30:00+03' ELSE ' 20:00:00+03' END)::timestamptz,
        (v_day_date::text || CASE WHEN r_slot = 1 THEN ' 15:30:00+03' ELSE ' 22:00:00+03' END)::timestamptz,
        CASE WHEN (v_day_offset + r_slot) % 11 = 0 THEN 'no_show'::public.reservation_status ELSE 'completed'::public.reservation_status END,
        (v_day_date::text || CASE WHEN r_slot = 1 THEN ' 12:30:00+03' ELSE ' 19:00:00+03' END)::timestamptz,
        CASE WHEN (v_day_offset + r_slot) % 11 = 0 THEN NULL ELSE (v_day_date::text || CASE WHEN r_slot = 1 THEN ' 13:35:00+03' ELSE ' 20:05:00+03' END)::timestamptz END,
        '[SYNTHETIC] حجز محاكاة تاريخي',
        v_rec1_id,
        (v_day_date - 1)::timestamptz
      );
    END LOOP;

    -- 4.2 Waitlist entries on busy weekend days
    IF EXTRACT(DOW FROM v_day_date) IN (4, 5) THEN
      INSERT INTO public.waitlist_entries (
        customer_id, party_size, preferred_zone, requested_for,
        estimated_wait_minutes, queue_position, status, assigned_table_id,
        notified_at, notes, created_at
      ) VALUES (
        v_cust_ids[((v_day_offset * 3) % 40) + 1],
        4,
        'indoor',
        (v_day_date::text || ' 20:30:00+03')::timestamptz,
        20,
        1,
        CASE WHEN v_day_offset % 4 = 0 THEN 'expired'::public.waitlist_status ELSE 'seated'::public.waitlist_status END,
        v_table_ids[4],
        (v_day_date::text || ' 20:45:00+03')::timestamptz,
        '[SYNTHETIC] قائمة انتظار ذروة نهاية الأسبوع',
        (v_day_date::text || ' 20:30:00+03')::timestamptz
      );
    END IF;

    -- 4.3 Historical Completed Orders + Invoices + Payments + Reviews
    FOR v_ord_idx IN 1..v_orders_today LOOP
      v_oid := gen_random_uuid();
      v_chosen_customer := v_cust_ids[((v_day_offset * 5 + v_ord_idx * 3) % 40) + 1];
      v_order_type := CASE WHEN v_ord_idx % 4 = 0 THEN 'takeaway'::public.order_type ELSE 'dine_in'::public.order_type END;
      v_chosen_table := CASE WHEN v_order_type = 'takeaway' THEN NULL ELSE v_table_ids[((v_day_offset + v_ord_idx) % 14) + 1] END;
      v_chosen_chef := v_chef_emp_ids[((v_day_offset + v_ord_idx) % array_length(v_chef_emp_ids, 1)) + 1];
      v_placed_ts := (v_day_date::text || ' 00:00:00+03')::timestamptz
                     + make_interval(hours => 11 + (v_ord_idx * 2), mins => (v_day_offset * 7) % 50);

      INSERT INTO public.orders (
        id, order_number, customer_id, table_id, created_by, assigned_chef_id,
        order_type, order_status, payment_status, inventory_state,
        priority_score, subtotal, discount_amount, tax_amount, total_amount,
        estimated_prep_minutes, actual_prep_minutes, customer_notes,
        placed_at, confirmed_at, prep_started_at, ready_at, served_at, completed_at, created_at
      ) VALUES (
        v_oid,
        format('SYN-%s-%s', to_char(v_day_date, 'YYYYMMDD'), lpad(v_ord_idx::text, 3, '0')),
        v_chosen_customer,
        v_chosen_table,
        CASE WHEN v_order_type = 'takeaway' THEN v_chosen_customer ELSE v_rec1_id END,
        v_chosen_chef,
        v_order_type,
        'completed',
        'paid',
        'consumed',
        65.00,
        0.00, 0.00, 0.00, 0.00,
        20,
        18 + ((v_day_offset + v_ord_idx) % 9),
        '[SYNTHETIC_HISTORICAL_ORDER]',
        v_placed_ts,
        v_placed_ts + interval '2 minutes',
        v_placed_ts + interval '3 minutes',
        v_placed_ts + interval '21 minutes',
        v_placed_ts + interval '23 minutes',
        v_placed_ts + interval '48 minutes',
        v_placed_ts
      );

      v_item_count := 2 + ((v_day_offset + v_ord_idx) % 2); -- 2 or 3 distinct dishes
      v_subtotal := 0.00;

      FOR v_k IN 1..v_item_count LOOP
        v_chosen_menu := v_menu_ids[((v_day_offset * 3 + v_ord_idx * 5 + v_k * 2) % 15) + 1]; -- keep Kunafa stock preserved
        SELECT price INTO v_item_price FROM public.menu_items WHERE id = v_chosen_menu;
        v_qty := 1 + ((v_ord_idx + v_k) % 2);

        INSERT INTO public.order_items (
          order_id, menu_item_id, quantity, unit_price, item_status,
          prepared_by, started_at, ready_at, created_at
        ) VALUES (
          v_oid, v_chosen_menu, v_qty, v_item_price, 'served',
          v_chosen_chef, v_placed_ts + interval '3 minutes', v_placed_ts + interval '20 minutes', v_placed_ts
        );

        v_subtotal := v_subtotal + (v_item_price * v_qty);

        -- Recommendation telemetry for first item of every second order
        IF v_k = 1 AND v_ord_idx % 2 = 0 THEN
          INSERT INTO public.recommendation_events (
            customer_id, menu_item_id, order_id, strategy, decision_source,
            score, rank_position, event_type, context_payload, created_at
          ) VALUES (
            v_chosen_customer,
            v_chosen_menu,
            v_oid,
            CASE WHEN v_day_offset < 45 THEN 'personalized_history'::public.recommendation_strategy ELSE 'popular_fallback'::public.recommendation_strategy END,
            CASE WHEN v_day_offset % 3 = 0 THEN 'gemini'::public.ai_decision_source ELSE 'statistical_rule'::public.ai_decision_source END,
            0.892,
            1,
            'ordered',
            jsonb_build_object('synthetic', true, 'day_offset', v_day_offset),
            v_placed_ts - interval '4 minutes'
          );
        END IF;
      END LOOP;

      v_tax := ROUND(v_subtotal * 0.05, 2);
      v_total := v_subtotal + v_tax;

      UPDATE public.orders
         SET subtotal = v_subtotal,
             tax_amount = v_tax,
             total_amount = v_total
       WHERE id = v_oid;

      -- Update customer profile cumulative metrics
      UPDATE public.customer_profiles
         SET total_orders_count = total_orders_count + 1,
             total_spent = total_spent + v_total
       WHERE user_id = v_chosen_customer;

      -- Issue Invoice & Payment(s) (including simulated failed card retry on every 15th order)
      v_inv_id := gen_random_uuid();
      INSERT INTO public.invoices (
        id, invoice_number, order_id, customer_id, issued_by,
        subtotal, discount_amount, tax_rate_pct, tax_amount, total_amount,
        status, issued_at, paid_at, created_at
      ) VALUES (
        v_inv_id,
        format('INV-SYN-%s-%s', to_char(v_day_date, 'YYYYMMDD'), lpad(v_ord_idx::text, 3, '0')),
        v_oid,
        v_chosen_customer,
        v_rec1_id,
        v_subtotal,
        0.00,
        5.00,
        v_tax,
        v_total,
        'paid',
        v_placed_ts + interval '40 minutes',
        v_placed_ts + interval '46 minutes',
        v_placed_ts + interval '40 minutes'
      );

      v_pay_method := CASE
        WHEN (v_day_offset + v_ord_idx) % 3 = 0 THEN 'card'::public.payment_method_type
        WHEN (v_day_offset + v_ord_idx) % 5 = 0 THEN 'electronic'::public.payment_method_type
        ELSE 'cash'::public.payment_method_type
      END;

      IF (v_day_offset + v_ord_idx) % 15 = 0 THEN
        INSERT INTO public.payments (
          invoice_id, order_id, processed_by, payment_method, amount,
          status, attempt_number, failure_reason, created_at
        ) VALUES (
          v_inv_id, v_oid, v_rec2_id, 'card', v_total,
          'failed', 1, '[SYNTHETIC] تعذر الاتصال ببوابة الدفع — إعادة المحاولة', v_placed_ts + interval '43 minutes'
        );

        INSERT INTO public.payments (
          invoice_id, order_id, processed_by, payment_method, amount,
          status, attempt_number, external_reference, paid_at, created_at
        ) VALUES (
          v_inv_id, v_oid, v_rec2_id, v_pay_method, v_total,
          'succeeded', 2, format('SYN-TX-%s-%s', v_day_offset, v_ord_idx), v_placed_ts + interval '46 minutes', v_placed_ts + interval '46 minutes'
        );
      ELSE
        INSERT INTO public.payments (
          invoice_id, order_id, processed_by, payment_method, amount,
          status, attempt_number, external_reference, paid_at, created_at
        ) VALUES (
          v_inv_id, v_oid, v_rec1_id, v_pay_method, v_total,
          'succeeded', 1, format('SYN-TX-%s-%s', v_day_offset, v_ord_idx), v_placed_ts + interval '45 minutes', v_placed_ts + interval '45 minutes'
        );
      END IF;

      -- Customer Order & Dish Reviews on ~45% of historical orders
      IF (v_day_offset + v_ord_idx) % 2 = 0 THEN
        v_rating := CASE
          WHEN (v_day_offset + v_ord_idx) % 18 = 0 THEN 2 -- Occasional negative review triggering manager alert
          WHEN (v_day_offset + v_ord_idx) % 6 = 0  THEN 4
          ELSE 5
        END;
        v_rev_id := gen_random_uuid();

        INSERT INTO public.order_reviews (
          id, order_id, customer_id, service_rating, overall_rating, comment,
          sentiment_label, sentiment_score, requires_manager_followup, created_at
        ) VALUES (
          v_rev_id,
          v_oid,
          v_chosen_customer,
          v_rating,
          v_rating,
          CASE
            WHEN v_rating <= 2 THEN '[SYNTHETIC] تأخر تقديم الطلب وقت الذروة، نرجو تحسين السرعة'
            WHEN v_rating = 4  THEN '[SYNTHETIC] الطعام لذيذ جداً والخدمة جيدة'
            ELSE '[SYNTHETIC] تجربة ممتازة ومشاوي طازجة وخدمة سريعة'
          END,
          CASE WHEN v_rating <= 2 THEN 'negative'::public.sentiment_category WHEN v_rating = 3 THEN 'neutral'::public.sentiment_category ELSE 'positive'::public.sentiment_category END,
          CASE WHEN v_rating <= 2 THEN -0.720 ELSE 0.880 END,
          (v_rating <= 2),
          v_placed_ts + interval '65 minutes'
        );

        FOR v_oi_rec IN SELECT id, menu_item_id FROM public.order_items WHERE order_id = v_oid LOOP
          INSERT INTO public.item_reviews (
            order_review_id, order_item_id, menu_item_id, customer_id, rating, comment, created_at
          ) VALUES (
            v_rev_id,
            v_oi_rec.id,
            v_oi_rec.menu_item_id,
            v_chosen_customer,
            LEAST(5, GREATEST(1, v_rating + ((v_ord_idx % 2)))),
            '[SYNTHETIC] تقييم صنف ضمن بيانات المحاكاة',
            v_placed_ts + interval '66 minutes'
          );
        END LOOP;
      END IF;
    END LOOP;

    -- 4.4 Periodic Warehouse Supplier Restock & Consumption Audit Entries Every 8 Days
    IF v_day_offset % 8 = 0 THEN
      FOR v_ing_rec IN
        SELECT st.ingredient_id, st.on_hand_qty, st.reserved_qty, ing.unit_cost
        FROM public.inventory_stock st
        JOIN public.ingredients ing ON ing.id = st.ingredient_id
        WHERE ing.code IN ('ING-LAMB', 'ING-CHICKEN', 'ING-TOMATO', 'ING-RICE', 'ING-MOZZ')
      LOOP
        -- Record periodic batch consumption & replenishment keeping stock strictly positive
        INSERT INTO public.inventory_transactions (
          ingredient_id, transaction_type, quantity_delta,
          on_hand_before, on_hand_after, reserved_before, reserved_after,
          unit_cost_snapshot, performed_by, notes, created_at
        ) VALUES (
          v_ing_rec.ingredient_id,
          'restock',
          18.000,
          v_ing_rec.on_hand_qty,
          v_ing_rec.on_hand_qty + 18.000,
          v_ing_rec.reserved_qty,
          v_ing_rec.reserved_qty,
          v_ing_rec.unit_cost,
          v_inv1_id,
          format('[SYNTHETIC] توريد دوري من المورد بتاريخ %s', v_day_date),
          (v_day_date::text || ' 09:30:00+03')::timestamptz
        );

        INSERT INTO public.inventory_transactions (
          ingredient_id, transaction_type, quantity_delta,
          on_hand_before, on_hand_after, reserved_before, reserved_after,
          unit_cost_snapshot, performed_by, notes, created_at
        ) VALUES (
          v_ing_rec.ingredient_id,
          'adjustment',
          -16.500,
          v_ing_rec.on_hand_qty + 18.000,
          v_ing_rec.on_hand_qty + 1.500,
          v_ing_rec.reserved_qty,
          v_ing_rec.reserved_qty,
          v_ing_rec.unit_cost,
          v_inv2_id,
          format('[SYNTHETIC] تسوية جرد واستهلاك تشغيلي دوري بتاريخ %s', v_day_date),
          (v_day_date::text || ' 23:15:00+03')::timestamptz
        );

        UPDATE public.inventory_stock
           SET on_hand_qty = v_ing_rec.on_hand_qty + 1.500,
               last_restocked_at = (v_day_date::text || ' 09:30:00+03')::timestamptz,
               last_counted_at = (v_day_date::text || ' 23:15:00+03')::timestamptz
         WHERE ingredient_id = v_ing_rec.ingredient_id;
      END LOOP;
    END IF;
  END LOOP;

  -- ==========================================================================
  -- 5. Live Day (Today = Day 65) Atomic RPC Execution Tests
  --    Exercises create_order_atomic, consume_order_inventory_atomic,
  --    cancel_order_atomic, and record_payment_atomic!
  -- ==========================================================================

  -- 5.1 Live Dine-In Order #1: Placed -> Consumed in Kitchen (preparing, unpaid)
  v_live_result := public.create_order_atomic(
    p_customer_id     => v_cust_ids[1],
    p_order_type      => 'dine_in',
    p_items           => jsonb_build_array(
      jsonb_build_object('menu_item_id', '50000000-0000-0000-0000-000000000005', 'quantity', 2, 'special_instructions', 'مشوي متوسط'),
      jsonb_build_object('menu_item_id', '50000000-0000-0000-0000-000000000001', 'quantity', 1),
      jsonb_build_object('menu_item_id', '50000000-0000-0000-0000-000000000013', 'quantity', 2)
    ),
    p_table_id        => v_table_ids[3],
    p_created_by      => v_rec1_id,
    p_tax_rate_pct    => 5.00,
    p_customer_notes  => '[SYNTHETIC_LIVE_ORDER] طلب صالة قيد التحضير الفعلي'
  );
  PERFORM public.consume_order_inventory_atomic((v_live_result ->> 'order_id')::uuid, v_kch1_id);
  UPDATE public.restaurant_tables SET status = 'occupied' WHERE id = v_table_ids[3];

  -- 5.2 Live Takeaway Order #2: Placed (table_id IS NULL, reserved stock, paid upfront electronically!)
  v_live_result := public.create_order_atomic(
    p_customer_id     => v_cust_ids[2],
    p_order_type      => 'takeaway',
    p_items           => jsonb_build_array(
      jsonb_build_object('menu_item_id', '50000000-0000-0000-0000-000000000007', 'quantity', 2),
      jsonb_build_object('menu_item_id', '50000000-0000-0000-0000-000000000004', 'quantity', 1)
    ),
    p_table_id        => NULL,
    p_created_by      => v_cust_ids[2],
    p_tax_rate_pct    => 5.00,
    p_customer_notes  => '[SYNTHETIC_LIVE_TAKEAWAY] طلب خارجي سفري مدفوع إلكترونياً'
  );
  PERFORM public.record_payment_atomic(
    p_order_id           => (v_live_result ->> 'order_id')::uuid,
    p_payment_method     => 'electronic',
    p_amount             => (v_live_result ->> 'total_amount')::numeric,
    p_succeeded          => true,
    p_actor_id           => v_cust_ids[2],
    p_external_reference => 'SYN-LIVE-EPAY-001'
  );

  -- 5.3 Live Order #3: Placed then Cancelled before preparation -> Released back to available stock!
  v_live_result := public.create_order_atomic(
    p_customer_id     => v_cust_ids[3],
    p_order_type      => 'takeaway',
    p_items           => jsonb_build_array(
      jsonb_build_object('menu_item_id', '50000000-0000-0000-0000-000000000011', 'quantity', 1)
    ),
    p_created_by      => v_cust_ids[3],
    p_customer_notes  => '[SYNTHETIC_CANCELLED_ORDER]'
  );
  PERFORM public.cancel_order_atomic(
    (v_live_result ->> 'order_id')::uuid,
    v_cust_ids[3],
    '[SYNTHETIC] رغبة الزبون بتغيير الطلب قبل بدء التحضير'
  );

  -- 5.4 Upcoming Active Reservation for Today
  INSERT INTO public.reservations (
    confirmation_code, customer_id, table_id, party_size, preferred_zone,
    reserved_from, reserved_until, status, special_requests, created_by
  ) VALUES (
    'SYN-TODAY-001',
    v_cust_ids[5],
    v_table_ids[6],
    5,
    'indoor',
    now() + interval '3 hours',
    now() + interval '5 hours',
    'confirmed',
    '[SYNTHETIC] حجز عائلي قادم لليوم الحالي',
    v_rec1_id
  );
  UPDATE public.restaurant_tables SET status = 'reserved' WHERE id = v_table_ids[6];

  -- ==========================================================================
  -- 6. Purchase Suggestions (Low/Critical Ingredients)
  -- ==========================================================================
  INSERT INTO public.purchase_suggestions (
    ingredient_id, current_available_qty, projected_demand_qty, suggested_qty,
    estimated_unit_cost, urgency_score, generation_source, rationale_ar, status, reviewed_by, reviewed_at
  ) VALUES
    (
      '40000000-0000-0000-0000-000000000017', 1.800, 8.500, 15.000, 42000, 95,
      'gemini',
      '[SYNTHETIC] وصول عجينة الكنافة إلى المستوى الحرج مع توقع ارتفاع طلب نهاية الأسبوع بنسبة 38%',
      'pending', NULL, NULL
    ),
    (
      '40000000-0000-0000-0000-000000000016', 2.400, 6.200, 10.000, 320000, 84,
      'statistical_rule',
      '[SYNTHETIC] انخفاض رصيد الفستق الحلبي دون الحد الأدنى (4 كغ) استناداً لمتوسط استهلاك آخر 14 يوماً',
      'approved', v_mgr1_id, now() - interval '2 hours'
    );

  -- ==========================================================================
  -- 7. Staff Schedules (9 Weekly Schedules Across 63 Days) + Shifts + Swap Requests
  -- ==========================================================================
  FOR w IN 0..8 LOOP
    v_sched_id := gen_random_uuid();
    INSERT INTO public.staff_schedules (
      id, title, period_start, period_end, schedule_type, status,
      generated_by_ai, peak_forecast_summary, created_by, approved_by, published_at
    ) VALUES (
      v_sched_id,
      format('[SYNTHETIC] جدول مناوبات الأسبوع #%s', w + 1),
      (CURRENT_DATE - 56) + (w * 7),
      (CURRENT_DATE - 56) + (w * 7) + 6,
      'weekly',
      CASE WHEN w < 8 THEN 'published'::public.schedule_lifecycle_status ELSE 'published'::public.schedule_lifecycle_status END,
      true,
      jsonb_build_object('synthetic', true, 'peak_days', ARRAY['Thursday','Friday'], 'expected_dinner_load', 'high'),
      v_mgr1_id,
      v_mgr1_id,
      ((CURRENT_DATE - 57) + (w * 7))::timestamptz
    );

    -- Create non-overlapping shifts for 6 core staff across days of that week
    FOR d IN 0..5 LOOP
      v_day_date := (CURRENT_DATE - 56) + (w * 7) + d;
      FOR emp_idx IN 3..8 LOOP
        v_uid := gen_random_uuid();
        INSERT INTO public.shifts (
          id, schedule_id, employee_id, shift_date, start_at, end_at,
          assigned_role, station, expected_workload_score, status
        ) VALUES (
          v_uid,
          v_sched_id,
          v_emp_ids[emp_idx],
          v_day_date,
          (v_day_date::text || CASE WHEN emp_idx % 2 = 1 THEN ' 10:00:00+03' ELSE ' 16:00:00+03' END)::timestamptz,
          (v_day_date::text || CASE WHEN emp_idx % 2 = 1 THEN ' 18:00:00+03' ELSE ' 23:30:00+03' END)::timestamptz,
          CASE WHEN emp_idx <= 5 THEN 'receptionist'::public.user_role ELSE 'kitchen_staff'::public.user_role END,
          CASE WHEN emp_idx = 6 THEN 'grill' WHEN emp_idx = 7 THEN 'hot_line' WHEN emp_idx = 8 THEN 'bakery' ELSE 'front_desk' END,
          CASE WHEN EXTRACT(DOW FROM v_day_date) IN (4, 5) THEN 88.5 ELSE 64.0 END,
          CASE WHEN v_day_date < CURRENT_DATE THEN 'completed'::public.shift_lifecycle_status ELSE 'confirmed'::public.shift_lifecycle_status END
        );

        IF w = 8 AND d = 2 AND emp_idx = 6 THEN
          v_shift_a := v_uid;
        ELSIF w = 8 AND d = 3 AND emp_idx = 7 THEN
          v_shift_b := v_uid;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;

  -- Shift Swap Request between two chefs
  INSERT INTO public.shift_swap_requests (
    requester_shift_id, requester_employee_id, target_employee_id, target_shift_id,
    reason, status, peer_responded_at
  ) VALUES (
    v_shift_a,
    v_emp_ids[6],
    v_emp_ids[7],
    v_shift_b,
    '[SYNTHETIC] طلب تبديل وردية لظرف عائلي طارئ',
    'pending_manager',
    now() - interval '1 hour'
  );

  -- ==========================================================================
  -- 8. Notifications, Reports & AI Workflow Logs
  -- ==========================================================================
  INSERT INTO public.notifications (
    user_id, type, channel, title_ar, message_ar, related_entity_type,
    delivery_status, is_read, retry_count, sent_at
  ) VALUES
    (v_inv1_id, 'low_stock_alert', 'in_app', 'تنبيه مخزون حرج (محاكاة)', 'اقترب مخزون عجينة الكنافة والفستق الحلبي من الحد الحرج.', 'inventory_stock', 'sent', false, 0, now() - interval '90 minutes'),
    (v_mgr1_id, 'negative_review_alert', 'in_app', 'تنبيه تقييم سلبي يحتاج متابعة (محاكاة)', 'تم رصد تقييم بدرجة نجمتين بسبب تأخر وقت الذروة.', 'order_reviews', 'sent', false, 0, now() - interval '2 hours'),
    (v_kch1_id, 'shift_published', 'in_app', 'نشر جدول المناوبات الأسبوعي (محاكاة)', 'تم اعتماد ونشر جدول ورديات الأسبوع الحالي.', 'staff_schedules', 'sent', true, 0, now() - interval '1 day'),
    (v_cust_ids[5], 'reservation_confirmation', 'in_app', 'تأكيد حجز طاولة #SYN-TODAY-001 (محاكاة)', 'تم تأكيد حجزكم لـ 5 أشخاص اليوم.', 'reservations', 'sent', false, 0, now() - interval '30 minutes');

  INSERT INTO public.reports (
    title_ar, report_type, period_start, period_end, filters, summary_payload, export_format, file_storage_path, generated_by, created_at
  ) VALUES
    (
      '[SYNTHETIC] التقرير الشهري للمبيعات والأصناف الأكثر طلباً - الشهر الأول',
      'sales', CURRENT_DATE - 60, CURRENT_DATE - 31,
      '{"synthetic": true, "include_takeaway": true}'::jsonb,
      '{"orders_count": 136, "top_item": "مشاوي مشكلة فاخرة", "synthetic": true}'::jsonb,
      'pdf', 'reports/synthetic/monthly-sales-m1.pdf', v_owner_id, now() - interval '30 days'
    ),
    (
      '[SYNTHETIC] التقرير الشهري للأداء التشغيلي والمخزون - الشهر الثاني',
      'performance', CURRENT_DATE - 30, CURRENT_DATE - 1,
      '{"synthetic": true, "departments": ["kitchen","inventory"]}'::jsonb,
      '{"avg_prep_minutes": 21.4, "sla_compliance_pct": 94.2, "synthetic": true}'::jsonb,
      'excel', 'reports/synthetic/monthly-performance-m2.xlsx', v_mgr1_id, now() - interval '1 day'
    ),
    (
      '[SYNTHETIC] تقرير جرد وتكاليف المخزون الأسبوعي',
      'inventory', CURRENT_DATE - 7, CURRENT_DATE,
      '{"synthetic": true}'::jsonb,
      '{"low_stock_items": 2, "out_of_stock_items": 0, "synthetic": true}'::jsonb,
      'pdf', 'reports/synthetic/weekly-inventory.pdf', v_inv1_id, now() - interval '3 hours'
    );

  INSERT INTO public.ai_workflow_logs (
    workflow_name, n8n_execution_id, feature_key, decision_source, model_name,
    fallback_used, fallback_reason, input_summary, output_payload,
    prompt_tokens, completion_tokens, latency_ms, succeeded, triggered_by, created_at
  ) VALUES
    (
      'wf-01-smart-recommendations', 'syn-exec-1001', 'menu_recommendations',
      'gemini', 'gemini-2.5-flash', false, NULL,
      '{"customer_orders": 9, "synthetic": true}'::jsonb,
      '{"recommended_skus": ["GRL-001","APP-001","DRK-001"]}'::jsonb,
      410, 128, 640, true, v_cust_ids[1], now() - interval '6 hours'
    ),
    (
      'wf-04-procurement-forecasting', 'syn-exec-1002', 'purchase_suggestions',
      'deterministic_fallback', NULL, true, 'GEMINI_API_KEY not configured in local simulation — used moving-average statistical rule',
      '{"window_days": 14, "synthetic": true}'::jsonb,
      '{"suggestions_created": 2}'::jsonb,
      NULL, NULL, 18, true, v_inv1_id, now() - interval '2 hours'
    ),
    (
      'wf-07-smart-staff-scheduling', 'syn-exec-1003', 'staff_scheduling',
      'statistical_rule', NULL, false, NULL,
      '{"schedule_week": 9, "synthetic": true}'::jsonb,
      '{"shifts_assigned": 36, "conflicts": 0}'::jsonb,
      NULL, NULL, 34, true, v_mgr1_id, now() - interval '1 day'
    );
END
$$;

COMMIT;
