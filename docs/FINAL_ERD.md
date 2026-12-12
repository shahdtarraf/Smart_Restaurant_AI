# المخطط النهائي المصحح لعلاقات الكيانات (FINAL_ERD)

**المشروع:** نظام إدارة المطاعم الذكي القائم على AI Workflow  
**إجمالي الجداول الفعلي:** **27 جدولاً**  
**حالة المخطط:** معتمد ومطابق لملفات الترحيل في `supabase/migrations/`

---

## 1. مخطط العلاقات الشامل (Mermaid ER Diagram — 27 Tables)

```mermaid
erDiagram
    users {
        uuid id PK
        uuid auth_user_id UK
        varchar email UK
        varchar phone
        text full_name
        user_role role
        account_status account_status
        int failed_login_attempts
        timestamptz locked_until
        boolean notifications_enabled
    }

    customer_profiles {
        uuid user_id PK,FK
        uuid favorite_category_id FK
        table_zone default_seating_zone
        int loyalty_points
        int total_orders_count
        numeric total_spent
    }

    employees {
        uuid id PK
        uuid user_id UK,FK
        varchar employee_code UK
        staff_department department
        text kitchen_station
        numeric salary_monthly
        numeric hourly_rate
        boolean is_active
    }

    employee_availability {
        uuid id PK
        uuid employee_id FK
        smallint day_of_week
        date specific_date
        time start_time
        time end_time
        boolean is_available
    }

    menu_categories {
        uuid id PK
        varchar slug UK
        text name_ar
        int display_order
        boolean is_active
    }

    menu_items {
        uuid id PK
        uuid category_id FK
        varchar sku UK
        text name_ar
        numeric price
        int prep_time_minutes
        boolean is_available
        text auto_disabled_reason
        numeric average_rating
        int ratings_count
    }

    ingredients {
        uuid id PK
        varchar code UK
        text name_ar
        measurement_unit unit
        numeric unit_cost
        boolean is_perishable
    }

    inventory_stock {
        uuid ingredient_id PK,FK
        numeric on_hand_qty
        numeric reserved_qty
        numeric available_qty
        numeric min_threshold
        numeric critical_threshold
        stock_level_status stock_status
    }

    menu_item_ingredients {
        uuid id PK
        uuid menu_item_id FK
        uuid ingredient_id FK
        numeric quantity_required
        numeric waste_factor_pct
    }

    inventory_transactions {
        uuid id PK
        uuid ingredient_id FK
        inventory_tx_type transaction_type
        numeric quantity_delta
        numeric on_hand_before
        numeric on_hand_after
        numeric reserved_before
        numeric reserved_after
        uuid reference_order_id FK
        uuid performed_by FK
        timestamptz created_at
    }

    purchase_suggestions {
        uuid id PK
        uuid ingredient_id FK
        numeric suggested_qty
        numeric estimated_cost
        suggestion_status status
        uuid reviewed_by FK
    }

    restaurant_tables {
        uuid id PK
        int table_number UK
        int capacity
        table_zone zone
        restaurant_table_status status
        boolean is_active
    }

    reservations {
        uuid id PK
        varchar confirmation_code UK
        uuid customer_id FK
        uuid table_id FK
        int party_size
        table_zone preferred_zone
        timestamptz reserved_from
        timestamptz reserved_until
        reservation_status status
        uuid created_by FK
    }

    waitlist_entries {
        uuid id PK
        uuid customer_id FK
        int party_size
        table_zone preferred_zone
        timestamptz requested_for
        waitlist_status status
        uuid assigned_table_id FK
    }

    orders {
        uuid id PK
        varchar order_number UK
        uuid customer_id FK
        uuid table_id FK
        uuid reservation_id FK
        uuid created_by FK
        uuid assigned_chef_id FK
        order_type order_type
        order_lifecycle_status order_status
        order_payment_status payment_status
        inventory_commitment_state inventory_state
        numeric subtotal
        numeric discount_amount
        numeric tax_amount
        numeric total_amount
        int estimated_prep_minutes
        int actual_prep_minutes
        timestamptz placed_at
    }

    order_items {
        uuid id PK
        uuid order_id FK
        uuid menu_item_id FK
        int quantity
        numeric unit_price
        numeric line_total
        order_item_status item_status
    }

    invoices {
        uuid id PK
        varchar invoice_number UK
        uuid order_id UK,FK
        uuid issued_by FK
        numeric subtotal
        numeric discount_amount
        numeric tax_amount
        numeric total_amount
        invoice_lifecycle_status status
        text pdf_storage_path
    }

    payments {
        uuid id PK
        uuid invoice_id FK
        uuid order_id FK
        uuid processed_by FK
        payment_method_type payment_method
        numeric amount
        payment_tx_status status
        int attempt_number
    }

    order_reviews {
        uuid id PK
        uuid order_id UK,FK
        uuid customer_id FK
        smallint service_rating
        smallint overall_rating
        sentiment_category sentiment_label
        boolean requires_manager_followup
    }

    item_reviews {
        uuid id PK
        uuid order_review_id FK
        uuid order_item_id UK,FK
        uuid menu_item_id FK
        uuid customer_id FK
        smallint rating
    }

    staff_schedules {
        uuid id PK
        date period_start
        date period_end
        schedule_period_type schedule_type
        schedule_lifecycle_status status
        uuid created_by FK
        uuid approved_by FK
    }

    shifts {
        uuid id PK
        uuid schedule_id FK
        uuid employee_id FK
        date shift_date
        timestamptz start_at
        timestamptz end_at
        shift_lifecycle_status status
    }

    shift_swap_requests {
        uuid id PK
        uuid requester_shift_id FK
        uuid requester_employee_id FK
        uuid target_employee_id FK
        uuid target_shift_id FK
        swap_request_status status
        uuid reviewed_by FK
    }

    notifications {
        uuid id PK
        uuid user_id FK
        notification_category type
        notification_channel channel
        notification_delivery_status delivery_status
        boolean is_read
        int retry_count
        timestamptz reminder_sent_at
    }

    reports {
        uuid id PK
        report_category report_type
        date period_start
        date period_end
        report_export_format export_format
        uuid generated_by FK
    }

    ai_workflow_logs {
        uuid id PK
        text workflow_name
        ai_decision_source decision_source
        boolean fallback_used
        int latency_ms
        uuid triggered_by FK
    }

    recommendation_events {
        uuid id PK
        uuid customer_id FK
        uuid menu_item_id FK
        uuid substituted_for_item_id FK
        uuid order_id FK
        recommendation_strategy strategy
        recommendation_action event_type
    }

    users ||--o| customer_profiles : "1:0..1 profile"
    users ||--o| employees : "1:0..1 employment"
    menu_categories ||--o{ customer_profiles : "favorite_category"
    employees ||--o{ employee_availability : "declares"

    menu_categories ||--o{ menu_items : "classifies"
    menu_items ||--o{ menu_item_ingredients : "requires (BOM)"
    ingredients ||--o{ menu_item_ingredients : "used_in"
    ingredients ||--|| inventory_stock : "1:1 live_balance"
    ingredients ||--o{ inventory_transactions : "audited_by"
    ingredients ||--o{ purchase_suggestions : "triggers"

    users ||--o{ inventory_transactions : "performed_by"
    users ||--o{ purchase_suggestions : "reviewed_by"

    restaurant_tables ||--o{ reservations : "booked_for"
    users ||--o{ reservations : "books"
    users ||--o{ waitlist_entries : "waits"
    restaurant_tables ||--o{ waitlist_entries : "assigned_to"

    users ||--o{ orders : "places"
    restaurant_tables ||--o{ orders : "serves (nullable)"
    reservations ||--o{ orders : "linked_to"
    employees ||--o{ orders : "assigned_chef"
    orders ||--|{ order_items : "contains"
    menu_items ||--o{ order_items : "ordered_as"
    orders ||--o{ inventory_transactions : "reference_order"

    orders ||--o| invoices : "billed_by"
    invoices ||--o{ payments : "settled_via"
    orders ||--o{ payments : "paid_for"

    orders ||--o| order_reviews : "reviewed_by"
    order_reviews ||--o{ item_reviews : "includes"
    order_items ||--o| item_reviews : "rated_by"
    menu_items ||--o{ item_reviews : "receives_rating"

    staff_schedules ||--o{ shifts : "contains"
    employees ||--o{ shifts : "works"
    shifts ||--o{ shift_swap_requests : "requester_shift"
    employees ||--o{ shift_swap_requests : "requests_or_receives"

    users ||--o{ notifications : "receives"
    users ||--o{ reports : "generates"
    users ||--o{ ai_workflow_logs : "triggers"
    users ||--o{ recommendation_events : "interacts"
    menu_items ||--o{ recommendation_events : "recommended"
    orders ||--o{ recommendation_events : "converts_to"
```

---

## 2. ملخص العلاقات والمفاتيح الأجنبية الحرجة وسلوك الحذف (`ON DELETE`)

| الجدول الابن | المفتاح الأجنبي | الجدول الأب | العلاقة | سلوك `ON DELETE` | المبرر الهندسي |
|---|---|---|---|---|---|
| `customer_profiles` | `user_id` | `users(id)` | `1:1` | `CASCADE` | الملف الشخصي جزء تابع لحساب الزبون |
| `employees` | `user_id` | `users(id)` | `1:1` | `RESTRICT` | منع حذف مستخدم موظف له سجلات رواتب وورديات تاريخية |
| `employee_availability` | `employee_id` | `employees(id)` | `N:1` | `CASCADE` | توافر الموظف يتبع سجله الوظيفي |
| `menu_items` | `category_id` | `menu_categories(id)` | `N:1` | `RESTRICT` | منع حذف فئة تحتوي على أصناف قائمة |
| `inventory_stock` | `ingredient_id` | `ingredients(id)` | `1:1` | `CASCADE` | رصيد المكون جزء لازم لتعريف المكون |
| `menu_item_ingredients` | `menu_item_id` | `menu_items(id)` | `N:1` | `CASCADE` | بنود الوصفة تتبع الصنف |
| `menu_item_ingredients` | `ingredient_id` | `ingredients(id)` | `N:1` | `RESTRICT` | منع حذف مكون مستخدم في وصفة صنف قائم |
| `inventory_transactions` | `ingredient_id` | `ingredients(id)` | `N:1` | `RESTRICT` | حماية سجل التدقيق المحاسبي من الحذف العرضي |
| `inventory_transactions` | `reference_order_id` | `orders(id)` | `N:1` | `RESTRICT` | حفظ الأثر المرجعي لحركات حجز واستهلاك الطلبات |
| `purchase_suggestions` | `ingredient_id` | `ingredients(id)` | `N:1` | `CASCADE` | اقتراحات الشراء تتبع المكون |
| `reservations` | `customer_id` | `users(id)` | `N:1` | `RESTRICT` | حفظ تاريخ الحجوزات |
| `reservations` | `table_id` | `restaurant_tables(id)` | `N:1` | `SET NULL` | السماح بإعادة توزيع الطاولة مع الإبقاء على سجل الحجز |
| `waitlist_entries` | `customer_id` | `users(id)` | `N:1` | `CASCADE` | طلب الانتظار يتبع الزبون |
| `orders` | `customer_id` | `users(id)` | `N:1` | `RESTRICT` | منع حذف زبون له طلبات مالية مسجلة |
| `orders` | `table_id` | `restaurant_tables(id)` | `N:1` (اختياري) | `RESTRICT` | `NULL` للطلبات الخارجية، ومحمي للطلبات الداخلية |
| `order_items` | `order_id` | `orders(id)` | `N:1` | `CASCADE` | بنود الطلب جزء لا يتجزأ من الطلب |
| `order_items` | `menu_item_id` | `menu_items(id)` | `N:1` | `RESTRICT` | منع حذف صنف له مبيعات تاريخية (يُعطل عبر `is_available = false`) |
| `invoices` | `order_id` | `orders(id)` | `1:1` | `RESTRICT` | حماية الفاتورة المالية المرتبطة بالطلب |
| `payments` | `invoice_id` | `invoices(id)` | `N:1` | `RESTRICT` | حماية سجلات السداد ومحاولات الدفع |
| `order_reviews` | `order_id` | `orders(id)` | `1:1` | `CASCADE` | تقييم الطلب يتبع الطلب |
| `item_reviews` | `order_item_id` | `order_items(id)` | `1:1` | `CASCADE` | تقييم الصنف يرتبط ببند الطلب المستلم فعلياً |
| `shifts` | `schedule_id` | `staff_schedules(id)` | `N:1` | `CASCADE` | الورديات تتبع جدول المناوبات |
| `shifts` | `employee_id` | `employees(id)` | `N:1` | `RESTRICT` | منع حذف موظف له ورديات مسجلة |
| `shift_swap_requests` | `requester_shift_id` | `shifts(id)` | `N:1` | `CASCADE` | طلب التبديل يتبع الوردية |
| `notifications` | `user_id` | `users(id)` | `N:1` | `CASCADE` | إشعارات المستخدم تتبع حسابه الموحد |
| `reports` | `generated_by` | `users(id)` | `N:1` | `SET NULL` | بقاء التقارير المؤسسية حتى لو تغير الموظف |
| `ai_workflow_logs` | `triggered_by` | `users(id)` | `N:1` | `SET NULL` | بقاء سجلات الرصد التشغيلي |
| `recommendation_events` | `menu_item_id` | `menu_items(id)` | `N:1` | `CASCADE` | أحداث التوصية تتبع الصنف المقترح |

---

## 3. قائمة الجداول الـ 27 المعتمدة للتحقق النهائي

1. `users`
2. `customer_profiles`
3. `employees`
4. `employee_availability`
5. `menu_categories`
6. `menu_items`
7. `ingredients`
8. `inventory_stock`
9. `menu_item_ingredients`
10. `inventory_transactions`
11. `purchase_suggestions`
12. `restaurant_tables`
13. `reservations`
14. `waitlist_entries`
15. `orders`
16. `order_items`
17. `invoices`
18. `payments`
19. `order_reviews`
20. `item_reviews`
21. `staff_schedules`
22. `shifts`
23. `shift_swap_requests`
24. `notifications`
25. `reports`
26. `ai_workflow_logs`
27. `recommendation_events`
