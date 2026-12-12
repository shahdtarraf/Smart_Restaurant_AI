# التصميم الهندسي الكامل لقاعدة البيانات — المرحلة الثانية (DATABASE_DESIGN)

**المشروع:** نظام إدارة المطاعم الذكي القائم على AI Workflow  
**محرك قاعدة البيانات:** PostgreSQL 16 (متوافق كلياً مع Supabase Cloud وPostgreSQL المحلي)  
**العدد النهائي المُحقق للجداول:** **27 جدولاً علائقياً (3NF)**  
**المراجع الملزمة:** التوصيف الأكاديمي الأصلي (`docs/مشروع فصلي نهائي 2025-2026_٠٤١٨٤٧.pdf`) + وثيقة القرارات المعمارية (`docs/ENGINEERING_REPORT.md`).

---

## 1. تصحيح العدد الفعلي للجداول ومعالجة عيوب مخطط ERD الأكاديمي الأصلي

### 1.1 إعادة حساب العدد النهائي للجداول (27 جدولاً بدلاً من 21)

أشار ملخص التقرير الهندسي التأسيسي سابقاً إلى رقم تقريبي (**21 جدولاً**)، في حين أن قائمة الكيانات التفصيلية المطلوبة لدعم الأدوار الستة وحالات الاستخدام الأربع عشرة (UC-01 إلى UC-14) تتضمن أربعة محاور مزدوجة الكيانات بالإضافة إلى تسعة عشر كياناً مستقلاً:

1. **المستخدمون وملفات الزبائن:** `users` + `customer_profiles` (جدولان).
2. **الموظفون وتوافر الموظفين:** `employees` + `employee_availability` (جدولان).
3. **فئات القائمة وأصناف القائمة:** `menu_categories` + `menu_items` (جدولان).
4. **المكونات والمخزون الحي:** `ingredients` + `inventory_stock` (جدولان — لفصل فهرس المكونات العام المقروء في القائمة عن أرصدة المستودع الساخنة الخاضعة لأقفال الصفوف `FOR UPDATE`).
5. **بقية الكيانات التشغيلية والتحليلية المستقلة:** 19 جدولاً (`menu_item_ingredients`، `inventory_transactions`، `purchase_suggestions`، `restaurant_tables`، `reservations`، `waitlist_entries`، `orders`، `order_items`، `invoices`، `payments`، `order_reviews`، `item_reviews`، `staff_schedules`، `shifts`، `shift_swap_requests`، `notifications`، `reports`، `ai_workflow_logs`، `recommendation_events`).

> **النتيجة الهندسية المعتمدة:** يتكون المخطط النهائي المصحح من **27 جدولاً** في المخطط العام (`public`)، دون أي تكرار أو دمج يخلّ بالتطبيع الثالث (**3NF**) أو يعرّض أرصدة المخزون للتزاحم مع استعلامات تصفح القائمة.

---

### 1.2 سجل التصحيحات المعمارية لعيوب مخطط ERD الأصلي (صفحة 52 من ملف PDF)

احتوى مخطط ERD الأصلي في التقرير الأكاديمي على **11 جدولاً فقط** مع فجوات بنيوية حرجة مقارنةً بحالات الاستخدام ومخطط الأصناف (صفحة 35) ومخططات التتابع. يوضح الجدول التالي كيف تمت معالجة كل خلل جذرياً:

| الخلل في ERD الأصلي (صفحة 52) | الأثر التشغيلي لو بقي دون تصحيح | الحل الهندسي المطبق في المخطط النهائي |
|---|---|---|
| فصل `CUSTOMER` و`EMPLOYEE` في جدولين مستقلين بلا هوية موحدة | كسر المصادقة الموحدة (UC-01) وكسر المفتاح الأجنبي في `NOTIFICATION` (`user-id` + `user-type`) | جدول هوية موحد `users` يدعم الأدوار الستة ويرتبط بـ `auth.users`، مع جدولَي امتداد `customer_profiles` و`employees` بعلاقة `1:1` |
| غياب جدول الوصفات (`BOM / Recipes`) بين `MENU-ITEM` و`INVENTORY` | استحالة خصم المكونات تلقائياً عند الطلب (UC-03) أو إيقاف الأصناف عند نفاد مكون (UC-05) | إضافة جدول `menu_item_ingredients` بقيود كميات موجبة ومفتاح مركب فريد `(menu_item_id, ingredient_id)` |
| استخدام `FLOAT` للأسعار والفواتير وكميات المخزون | أخطاء تقريب عشرية في الفوترة المالية وأرصدة المخزون التراكمية | استخدام `NUMERIC(12,2)` للمبالغ المالية و`NUMERIC(12,3)` لكميات المكونات والمخزون |
| غياب فصل الرصيد الفعلي عن المحجوز في المخزون | بيع مفرط (**Overselling**) عند تزامن الطلبات أو خصم مزدوج عند انتقال الطلب للمطبخ | فصل `on_hand_qty` و`reserved_qty` وعمود محسوب `available_qty` في `inventory_stock` مع آلة حالة `orders.inventory_state` |
| غياب سجل تدقيق حركات المخزون واقتراحات الشراء | مخالفة صريحة لـ UC-06 (توثيق اسم المسؤول والتوقيت واقتراح كميات الشراء) | إضافة جدول `inventory_transactions` (سجل غير قابل للتلاعب) وجدول `purchase_suggestions` |
| حقل `table_id` إلزامي في `ORDER` | استحالة تسجيل الطلبات الخارجية / السفرية (**Takeaway / Pickup**) | جعل `orders.table_id` قابلاً للقيمة الفارغة (`NULL`) مع قيد `CHECK (order_type <> 'dine_in' OR table_id IS NOT NULL)` |
| دمج حالة تحضير الطلب مع حالة الدفع في حقل `status` واحد | تعذر تمثيل طلب داخلي قُدِّم للزبون قبل السداد أو فشل دفع إلكتروني مع بقاء الطلب جاهزاً | فصل تام بين `orders.order_status` و`orders.payment_status` و`orders.inventory_state` |
| غياب التاريخ والوقت ورمز التأكيد في `RESEVATION` ودمج حالتها مع حالة الطاولة | استحالة منع تداخل الحجوزات مستقبلاً أو إرسال تذكير قبل الموعد بساعة (UC-08) | فصل `reservations.status` عن `restaurant_tables.status` وإضافة نطاق زمني محمي بقيد `EXCLUDE USING gist` لمنع التداخل |
| غياب كيان قائمة الانتظار (**Waitlist**) | تعذر تنفيذ المسار البديل في UC-08 ومخطط الحالة في صفحة 50 | إضافة جدول `waitlist_entries` لتتبع قائمة الانتظار وترقيتها تلقائياً عند تحرر طاولة |
| غياب كيانات التقييم (`REVIEW`) عن ERD رغم وجودها في UC-14 ومخطط الأصناف | استحالة تقييم الخدمة العامة وتقييم كل صنف مستلم (1–5 نجوم) وتحديث متوسط الصنف | إضافة جدولَي `order_reviews` (تقييم الخدمة والمشاعر) و`item_reviews` (تقييم الأصناف مع Trigger لتحديث المتوسط) |
| غياب كيانات جدولة الموظفين والورديات وتبديلها | استحالة تنفيذ UC-10 ومخطط التتابع في صفحة 62 | إضافة `employee_availability` و`staff_schedules` و`shifts` (مع منع تداخل ورديات الموظف) و`shift_swap_requests` |
| غياب سجلات التقارير وسجلات AI وأحداث التوصيات | تعذر حفظ نسخ التقارير المُصدَّرة (UC-12) أو قياس دقة التوصيات وحالات الـ Fallback | إضافة `reports` و`ai_workflow_logs` و`recommendation_events` |

---

## 2. قاموس الجداول الكامل (27 جدولاً)

### المحور الأول: الهوية، الصلاحيات، والموارد البشرية (4 جداول)

1. **`users`** — السجل الموحد لكافة حسابات النظام بالأدوار الستة (`customer`, `receptionist`, `kitchen_staff`, `inventory_officer`, `manager`, `owner`). يتضمن حقول الحماية من التخمين وفق UC-01 (`failed_login_attempts`, `locked_until`, `account_status`) وإعدادات الإشعارات (`notifications_enabled`) وربطاً اختيارياً بـ `auth.users` عبر `auth_user_id`.
2. **`customer_profiles`** — امتداد `1:1` لحسابات الزبائن؛ يحفظ التفضيلات الغذائية، الحساسية، القسم المفضل، المنطقة المفضلة للجلوس (`indoor`/`outdoor`)، نقاط الولاء، وإحصاءات الطلبات التراكمية لتغذية محرك التوصيات (UC-07).
3. **`employees`** — امتداد `1:1` لحسابات الموظفين والإدارة؛ يحفظ الرقم الوظيفي (`employee_code`)، القسم، محطة المطبخ، الراتب الشهري/بالساعة، الحد الأقصى لساعات العمل الأسبوعية، والمهارات التشغيلية لتوزيع المهام الذكي.
4. **`employee_availability`** — نوافذ التوافر الأسبوعية أو التاريخية لكل موظف (`day_of_week` أو `specific_date`, `start_time`, `end_time`, `is_available`) المستخدمة في توليد الجداول الذكية وكشف التعارضات (UC-10).

### المحور الثاني: قائمة الطعام والوصفات المعيارية BOM (3 جداول)

5. **`menu_categories`** — فئات القائمة المهيكلة (مقبلات، مشويات، أطباق رئيسية، بيتزا ومعجنات، مشروبات، حلويات) مع ترتيب العرض (`display_order`) وحالة التفعيل.
6. **`menu_items`** — أصناف الطعام والمشروبات؛ تشمل السعر الدقيق `NUMERIC(10,2)`، زمن التحضير المعياري بالدقائق (`prep_time_minutes`)، التوافر (`is_available`)، سبب الإيقاف التلقائي عند نفاد المخزون (`auto_disabled_reason`)، متوسط التقييم (`average_rating`)، وعدد التقييمات (`ratings_count`).
7. **`menu_item_ingredients`** — جدول الوصفات (**Bill of Materials / Recipes**) الذي يربط كل صنف بالمكونات اللازمة لتحضير وحدة واحدة منه (`quantity_required NUMERIC(12,3) > 0`) مع معامل هدر تحضيري اختياري (`waste_factor_pct`).

### المحور الثالث: المكونات، المخزون الحي، والتوريد (4 جداول)

8. **`ingredients`** — دليل المواد الأولية والمكونات (الاسم العربي/الإنجليزي، وحدة القياس `unit`، التكلفة المعيارية للوحدة، فئة التخزين، مسببات الحساسية، قابلية التلف). متاح للقراءة العامة لعرض مكونات الأطباق للزبون بأمان (UC-02).
9. **`inventory_stock`** — الرصيد المخزني الحي (`1:1` مع `ingredients`)؛ يفصل بدقة بين:
   - `on_hand_qty`: الكمية الفعلية الموجودة في المستودع (`>= 0`).
   - `reserved_qty`: الكمية المحجوزة لطلبات قائمة لم تُستهلك فعلياً بعد (`>= 0` و`<= on_hand_qty`).
   - `available_qty`: عمود مخزّن محسوب تلقائياً (`on_hand_qty - reserved_qty`) لا يمكن أن يصبح سالباً أبداً.
   - الحدود التحذيرية: `min_threshold` (منخفض)، `critical_threshold` (حرج)، و`target_par_level` (المستوى المستهدف)، مع حالة المخزون (`normal`, `low`, `critical`, `out_of_stock`).
10. **`inventory_transactions`** — سجل التدقيق المحاسبي غير القابل للتعديل أو الحذف (**Append-Only Ledger**)؛ يوثق كل حركة (`initial_stock`, `restock`, `reservation`, `consumption`, `release`, `waste`, `adjustment`) مع الأرصدة قبل وبعد الحركة، والطلب المرجعي، والموظف المنفذ، والتوقيت (UC-06).
11. **`purchase_suggestions`** — اقتراحات الشراء المتولدة آلياً (إحصائياً أو عبر AI/n8n) عند هبوط الرصيد أو توقع ذروة الطلب؛ تتضمن الكمية المقترحة، التكلفة التقديرية، درجة الأولوية، المبرر التحليلي، ودورة الاعتماد (`pending`, `approved`, `ordered`, `received`, `rejected`).

### المحور الرابع: صالة المطعم، الحجوزات، وقائمة الانتظار (3 جداول)

12. **`restaurant_tables`** — طاولات المطعم برقم الطاولة، السعة (`capacity`)، الموقع (`indoor` داخلي / `outdoor` خارجي كما في UC-08)، وحالة الطاولة الفيزيائية المستقلة (`available`, `reserved`, `occupied`, `cleaning`, `out_of_service`).
13. **`reservations`** — حجوزات الطاولات المسبقة؛ تتضمن `reserved_from` و`reserved_until`، عدد الضيوف (`party_size`)، رمز التأكيد الفريد (`confirmation_code`)، حالة الحجز المستقلة (`pending`, `confirmed`, `reminded`, `seated`, `completed`, `cancelled`, `no_show`)، مهلة الحضور (`grace_period_minutes`)، وتوقيت إرسال التذكير، مع قيد `EXCLUDE USING gist` يمنع تداخل حجزين نشطين على نفس الطاولة.
14. **`waitlist_entries`** — قائمة الانتظار الذكية عند امتلاء الطاولات (UC-08)؛ تحفظ بيانات الزبون، عدد الأفراد، المنطقة المفضلة، الوقت المطلوب، الترتيب، وحالة الانتظار (`waiting`, `notified`, `seated`, `expired`, `cancelled`).

### المحور الخامس: الطلبات، شاشة المطبخ (KDS)، الفوترة، والمدفوعات (4 جداول)

15. **`orders`** — رأس الطلب؛ يدعم الأنواع الثلاثة (`dine_in`, `takeaway`) مع `table_id` اختياري للطلبات الخارجية، ويفصل ثلاث حالات مستقلة تماماً:
    - `order_status`: `pending` -> `confirmed` -> `preparing` -> `ready` -> `served` -> `completed` / `cancelled`.
    - `payment_status`: `unpaid`, `pending`, `partially_paid`, `paid`, `failed`, `refunded`.
    - `inventory_state`: `none`, `reserved`, `consumed`, `released`.
    كما يحفظ درجة الأولوية الذكية (`priority_score`)، الزمن التقديري والفعلي للتحضير (`estimated_prep_minutes`, `actual_prep_minutes`)، ومؤشر تجاوز اتفاقية مستوى الخدمة (`sla_breached_at`).
16. **`order_items`** — بنود الطلب التفصيلية؛ تحفظ الكمية، سعر الوحدة وقت الشراء (`unit_price` Snapshot)، الإجمالي الفرعي، حالة تحضير البند في المطبخ (`pending`, `preparing`, `ready`, `served`, `cancelled`)، والملاحظات الخاصة.
17. **`invoices`** — الفواتير الضريبية/المالية المرتبطة بالطلبات (`1:1` مع الطلب الفعال)؛ تحفظ رقم الفاتورة المتسلسل، المجموع الفرعي، الخصم، الضريبة، الإجمالي النهائي، حالة الفاتورة (`draft`, `issued`, `paid`, `void`, `refunded`)، ورابط ملف PDF في Supabase Storage (`pdf_storage_path`).
18. **`payments`** — معاملات السداد؛ ترتبط بالفاتورة بعلاقة `N:1` لدعم إعادة المحاولة عند فشل البطاقة أو تقسيم الدفع (UC-11)، وتحفظ طريقة الدفع (`cash`, `card`, `electronic`)، المبلغ، حالة العملية (`pending`, `succeeded`, `failed`, `refunded`)، رقم المحاولة (`attempt_number`)، وسبب الفشل إن وُجد.

### المحور السادس: تقييم الخدمة والأصناف (جدولان)

19. **`order_reviews`** — تقييم الزبون لتجربة الطلب والخدمة بعد التسليم (`1:1` مع `orders` المكتملة، من 1 إلى 5 نجوم)، مع نتائج تحليل المشاعر (`sentiment_label`, `sentiment_score`) وعَلَم التنبيه الفوري للمدير عند التقييم السلبي (`requires_manager_followup`).
20. **`item_reviews`** — تقييم الزبون لكل صنف مستلم ضمن الطلب (`1:1` مع `order_items`، من 1 إلى 5 نجوم)، يحدّث تلقائياً عبر Trigger متوسط تقييم الصنف في `menu_items` لتحسين دقة التوصيات المستقبلية (UC-14).

### المحور السابع: الجدولة الذكية، الورديات، وطلبات التبديل (3 جداول)

21. **`staff_schedules`** — جدول المناوبات المعتمد لفترة زمنية (`period_start`, `period_end`, `schedule_type`) بحالات (`draft`, `published`, `archived`) مع ملخص توقعات الذروة (`peak_forecast_summary JSONB`).
22. **`shifts`** — الورديات الفردية الموزعة على الموظفين؛ تتضمن توقيت البداية والنهاية، المحطة، وحمل العمل المتوقع، مع قيد `EXCLUDE USING gist` يمنع تعيين موظف واحد في ورديتين متداخلتين زمنياً.
23. **`shift_swap_requests`** — طلبات تبديل الورديات بين الموظفين مع مسار موافقة الزميل واعتماد المدير (`pending_peer`, `pending_manager`, `approved`, `rejected`, `cancelled`) وفحص عدم التعارض (UC-10).

### المحور الثامن: الإشعارات، التقارير، وسجلات الذكاء الاصطناعي والأتمتة (4 جداول)

24. **`notifications`** — مركز الإشعارات الموحد المرتبط مباشرة بـ `users(id)`؛ يدعم أنواع التنبيهات التشغيلية، قنوات الإرسال (`in_app`, `email`, `push`)، حالة التسليم، عدد محاولات إعادة الإرسال التلقائية (`retry_count` بحد أقصى محدد)، وتوقيت إرسال التذكير عند عدم القراءة بعد ساعة (`reminder_sent_at`) تنفيذاً حرفياً لـ UC-13.
25. **`reports`** — سجل التقارير الإدارية والمالية المُنشأة والمُصدَّرة (`sales`, `performance`, `inventory`, `financial`, `ai_insights`) مع الفترة الزمنية، معايير التصفية، الملخص الإحصائي (`summary_payload JSONB`)، صيغة التصدير (`pdf`, `excel`, `json`)، ورابط الملف المحفوظ (UC-12).
26. **`ai_workflow_logs`** — سجل الرصد والتدقيق لعمليات الذكاء الاصطناعي الهجين وتدفقات `n8n`؛ يوثق اسم التدفق، مصدر القرار (`gemini`, `deterministic_fallback`, `statistical_rule`)، زمن الاستجابة بالمللي ثانية، استهلاك الرموز، حالة التنفيذ، ومدخلات/مخرجات JSON المقيّدة.
27. **`recommendation_events`** — سجل أحداث نظام التوصيات الذكية للزبائن (UC-07)؛ يتتبع الأصناف المقترحة، استراتيجية التوصية (`personalized_history`, `popular_fallback`, `out_of_stock_substitute`)، وتفاعل الزبون (`impression`, `clicked`, `added_to_cart`, `ordered`) لتغذية حلقة التحسين المستمر.

---

## 3. دورة حياة المخزون والعمليات الذرية ومنع التزاحم (ACID & Concurrency Control)

### 3.1 آلة حالة التزام المخزون للطلب (`inventory_commitment_state`)

لتفادي خطأَي **البيع المفرط (Overselling)** و**الخصم المزدوج (Double Deduction)** في الأنظمة عالية التزامن، يعتمد المخطط دورة حياة من ثلاث مراحل ذرية محكومة بأقفال صفوف مرتّبة (`SELECT ... FOR UPDATE ORDER BY ingredient_id ASC`):

```mermaid
stateDiagram-v2
    [*] --> reserved : create_order_atomic()
    reserved --> consumed : consume_order_inventory_atomic()
    reserved --> released : cancel_order_atomic()
    consumed --> [*]
    released --> [*]
```

1. **مرحلة الحجز عند تأكيد الطلب (`create_order_atomic`):**
   - تحسب الدالة إجمالي احتياج كل مكون بجمع `(menu_item_ingredients.quantity_required * order_item.quantity)` لكل الأصناف في السلة.
   - تقفل صفوف `inventory_stock` المطلوبة مرتّبةً تصاعدياً حسب `ingredient_id` لمنع الجمود المتبادل (**Deadlock Prevention**).
   - تتحقق من شرط `(on_hand_qty - reserved_qty) >= required_qty` لكل مكون؛ وفي حال نقص أي مكون تُجهض المعاملة بالكامل (`RAISE EXCEPTION` برمز `P0001`) دون أي أثر جزئي.
   - تزيد `reserved_qty` فقط وتبقي `on_hand_qty` كما هو، فينخفض `available_qty` فوراً أمام الطلبات المتزامنة الأخرى.
   - تسجل حركة `reservation` في `inventory_transactions` مقيدةً بفهرس فريد جزئي يمنع تكرار الحجز لنفس الطلب والمكون.
   - إذا هبط `available_qty` لمكونٍ ما دون كمية الوصفة، تُحدّث الدالة تلقائياً حالة الأصناف المرتبطة (`is_available = false` مع تعبئة `auto_disabled_reason`).

2. **مرحلة الاستهلاك الفعلي عند بدء التحضير في المطبخ (`consume_order_inventory_atomic`):**
   - تقفل صف الطلب `FOR UPDATE` وتتحقق أن `inventory_state = 'reserved'`. إذا كان `consumed` مسبقاً، ترفض إعادة الخصم فوراً (**منع حتمي للخصم المزدوج**).
   - تقفل صفوف `inventory_stock` بترتيب `ingredient_id ASC`، وتطرح الكمية المحجوزة للطلب من `on_hand_qty` ومن `reserved_qty` في آنٍ واحد (يبقى `available_qty` ثابتاً وينقص الرصيد الفعلي).
   - تحوّل `orders.inventory_state` إلى `'consumed'` وتسجل حركة `consumption` في `inventory_transactions` مع قيد فريد `(reference_order_id, ingredient_id)` لنوع `consumption`.

3. **مرحلة تحرير الحجز عند إلغاء الطلب قبل التحضير (`cancel_order_atomic`):**
   - مسموحة حصراً عندما تكون `inventory_state = 'reserved'` و`order_status IN ('pending', 'confirmed')`.
   - تطرح الكمية المحجوزة من `reserved_qty`، فتعود الكمية فوراً إلى `available_qty`، وتعيد تفعيل الأصناف التي أُوقفت تلقائياً إن اكتملت جميع مكوناتها، مع توثيق حركة `release`.

4. **مرحلة التوريد أو الجرد أو الهدر (`restock_ingredient_atomic`):**
   - تقفل صف `inventory_stock`، وتحدّث `on_hand_qty` و`stock_status`، وتوثق الحركة باسم مسؤول المخزون في `inventory_transactions`، وتعيد تفعيل الأصناف المؤهلة تلقائياً.

---

## 4. هندسة أمن الصفوف (RLS) وتفاعل NestJS مع Supabase

### 4.1 معمارية الدفاع المتعمق (Defense-in-Depth)

يجمع النظام بين طبقتَي حماية متكاملتين:

```mermaid
flowchart LR
    UI["Frontend (React + RTL)<br/>Publishable Key فقط"] -->|"HTTPS REST / JWT"| API["NestJS Backend (/api/v1)<br/>JwtAuthGuard + RolesGuard"]
    UI -->|"Realtime Subscriptions<br/>(محكومة بـ RLS)"| SB["Supabase Realtime & PostgREST"]
    N8N["n8n Orchestrator"] -->|"HMAC Signed Webhooks<br/>/internal/n8n/*"| API
    API -->|"ACID RPC & FOR UPDATE<br/>pg.Pool (TLS)"| PG[("PostgreSQL 16 / Supabase DB<br/>27 Tables + RLS + Constraints")]
    API -->|"Admin Auth / Storage<br/>SUPABASE_SECRET_KEY"| SB
    SB --> PG
```

1. **طبقة الخادم الخلفي (NestJS Application Layer):**
   - يتحقق `JwtAuthGuard` من توقيع وصلاحية رمز الدخول (`Supabase JWT`)، ثم يتحقق من حالة الحساب في جدول `public.users` (`account_status = 'active'` وعدم وجود قفل مؤقت ساري المفعول في `locked_until`).
   - يتحقق `RolesGuard` من مصفوفة الصلاحيات للأدوار الستة قبل استدعاء أي خدمة.
   - تُنفَّذ كافة العمليات الحساسة ومتعددة الجداول (إنشاء الطلب، خصم المخزون، إصدار الفاتورة، تسجيل الدفع، اعتماد الجدول، معالجة طلبات `n8n` الداخلية) حصراً عبر `DatabaseService.pool` (`pg.Pool`) داخل معاملات PostgreSQL ذرية أو دوال RPC محمية.

2. **طبقة قاعدة البيانات وأمن الصفوف (PostgreSQL RLS Layer):**
   - جميع الجداول الـ **27** مفعّل عليها `ROW LEVEL SECURITY` بدون أي استثناء.
   - تعتمد السياسات على ثلاث دوال مساعدة آمنة (`SECURITY DEFINER` مع `SET search_path = public`):
     - `public.current_app_user_id()`: تستخرج مُعرّف المستخدم الفعلي من `auth.uid()` بمطابقة `users.id` أو `users.auth_user_id`.
     - `public.current_app_user_role()`: تعيد دور المستخدم إذا كان حسابه `active` وغير مقفل زمنياً.
     - `public.has_any_role(...)`: تتحقق بكفاءة من انتماء المستخدم لأحد الأدوار المصرّح لها.
   - تضمن هذه السياسات أنه حتى عند اشتراك الواجهة الأمامية مباشرة في **Supabase Realtime** (لشاشة المطبخ أو تتبع الطلب أو الإشعارات) باستخدام المفتاح العام `VITE_SUPABASE_PUBLISHABLE_KEY`، لا يستطيع أي مستخدم رؤية أو تعديل أي صف خارج نطاق صلاحياته.

### 4.2 مصفوفة صلاحيات الأدوار الستة على الجداول (RBAC & RLS Matrix)

| المحور / الجداول | Customer | Receptionist | Kitchen Staff | Inventory Officer | Manager | Owner |
|---|---|---|---|---|---|---|
| `users`, `customer_profiles` | قراءة/تحديث ملفه فقط | قراءة الزبائن (للحجز/الطلب) | قراءة ملفه فقط | قراءة ملفه فقط | قراءة الكل + إدارة الموظفين | قراءة وإدارة شاملة |
| `employees`, `employee_availability` | — | قراءة ملفه وتوافره | قراءة ملفه وتوافره | قراءة ملفه وتوافره | قراءة وإدارة كاملة | قراءة شاملة |
| `menu_categories`, `menu_items`, `menu_item_ingredients`, `ingredients` | قراءة الأصناف ومكوناتها | قراءة الكل | قراءة + إيقاف صنف نافد | قراءة الكل | إدارة كاملة (CRUD) | قراءة وإشراف كامل |
| `inventory_stock`, `inventory_transactions`, `purchase_suggestions` | — | — | قراءة الأرصدة فقط | قراءة وتحديث الأرصدة واقتراحات الشراء | قراءة واعتماد اقتراحات الشراء | قراءة شاملة للتكاليف والأرصدة |
| `restaurant_tables`, `reservations`, `waitlist_entries` | قراءة الطاولات المتاحة + إدارة حجوزاته وانتظاره | إدارة كاملة للطاولات والحجوزات والانتظار | — | — | إدارة وإشراف كامل | قراءة شاملة |
| `orders`, `order_items` | إنشاء وقراءة طلباته فقط | إنشاء الطلبات الداخلية ومتابعة الجاهزة | قراءة طابور المطبخ وتحديث حالة التحضير | — | قراءة وإشراف كامل | قراءة شاملة |
| `invoices`, `payments` | قراءة فواتيره ومدفوعاته | إصدار الفواتير وتسجيل الدفع | — | — | قراءة وإشراف مالي | قراءة شاملة |
| `order_reviews`, `item_reviews` | إنشاء وقراءة تقييمات طلباته + قراءة التقييمات العامة | قراءة التقييمات | — | — | قراءة ومتابعة التقييمات السلبية | قراءة شاملة |
| `staff_schedules`, `shifts`, `shift_swap_requests` | — | قراءة وردياته وطلب تبديلها | قراءة وردياته وطلب تبديلها | قراءة وردياته وطلب تبديلها | إنشاء واعتماد الجداول وطلبات التبديل | قراءة شاملة |
| `notifications` | قراءة وتحديث `is_read` لإشعاراته فقط | إشعاراته فقط | إشعاراته فقط | إشعاراته فقط | إشعاراته + إرسال تنبيهات إدارية | إشعاراته فقط |
| `reports`, `ai_workflow_logs`, `recommendation_events` | إدراج/قراءة توصياته الخاصة فقط | — | — | قراءة تقارير المخزون | توليد وتصدير التقارير ومراقبة AI | وصول كامل لكافة التقارير وسجلات AI |

---

## 5. استراتيجية الفهرسة والأداء (Indexing Strategy)

لتحقيق زمن استجابة أقل من 3 ثوانٍ تحت الحمل المتزامن (المتطلب غير الوظيفي رقم 1 في صفحة 17 من ملف PDF)، يتضمن المخطط الفهارس التخصصية التالية:

1. **فهارس المفاتيح الأجنبية الكاملة:** فهرس `B-Tree` على كل مفتاح أجنبي معرّض للربط (`JOIN`) أو الحذف/التحديث المرجعي لمنع المسح المتسلسل (`Seq Scan`).
2. **فهارس جزئية لطوابير العمل الحية (Partial Indexes):**
   - طابور شاشة المطبخ (KDS): `orders (priority_score DESC, placed_at ASC) WHERE order_status IN ('pending', 'confirmed', 'preparing')`.
   - المخزون المنخفض والحرج: `inventory_stock (stock_status, available_qty) WHERE stock_status <> 'normal'`.
   - الإشعارات غير المقروءة والمرشحة للتذكير بعد ساعة: `notifications (user_id, created_at) WHERE is_read = false`.
3. **فهارس `GiST` لمنع التعارض الزمني:**
   - منع تداخل حجوزات الطاولات في `reservations`.
   - منع تداخل ورديات الموظف الواحد في `shifts`.
4. **فهارس مركبة للتقارير والتحليلات الزمنية:**
   - `orders (placed_at DESC, order_status, payment_status)` لتقارير المبيعات اليومية والأسبوعية والشهرية وتحديد ساعات الذروة.
   - `inventory_transactions (ingredient_id, created_at DESC)` لتحليل معدل استهلاك المكونات وتوليد اقتراحات الشراء.
