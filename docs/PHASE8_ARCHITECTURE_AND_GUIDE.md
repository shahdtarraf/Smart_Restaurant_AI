# توثيق المرحلة الثامنة — الأتمتة، الذكاء الاصطناعي، التحليلات، الجدولة، والتقارير المتقدمة
# Phase 8 Technical Documentation & Operations Guide

> **حالة الدقة والتصنيف (Verification Classification):** تميّز هذه الوثيقة بصراحة تامة بين:
> - **Implemented:** مُنفّذ بالكامل في الكود (Backend + Frontend + Workflows).
> - **Tested Locally:** مُختبر محلياً عبر اختبارات الوحدات واختبارات التكامل E2E وخادم Webhook محلي حقيقي.
> - **Tested Against Live Service:** مُختبر ضد قاعدة بيانات Supabase PostgreSQL الحية (`lhhcjkkjsbqvtzgekcay`) داخل معاملات قابلة للتراجع.
> - **Requires External Configuration:** يتطلب ضبطاً خارجياً قبل التشغيل الحي (مفتاح `GEMINI_API_KEY` حقيقي، `N8N_WEBHOOK_SECRET`، وتشغيل حاوية `n8n` عبر Docker Desktop).
> - **Pending Approval:** مقترح ترحيل SQL اختياري (`docs/PHASE8_OPTIONAL_MIGRATION.sql`) غير مطبّق على قاعدة الإنتاج وبانتظار موافقة المالك الصريحة.

---

## 1. خريطة مصادر البيانات والمعمارية (Architecture & Data Sources)

تعمل المرحلة الثامنة بالكامل فوق الترحيلات الخمسة المنشورة على Supabase (**27 جدولاً**، **61 سياسة RLS**) دون أي تعديل على المخطط المنشور:

| المجال | جداول المصدر في PostgreSQL | الوحدة المسؤولة | الحالة |
|---|---|---|---|
| **مركز الإشعارات الذكي** | `public.notifications`, `public.users` | `backend/src/notifications/` | Implemented + Tested Against Live DB |
| **أتمتة n8n والأحداث** | `public.ai_workflow_logs`, `public.reservations`, `public.orders`, `public.inventory_stock`, `public.waitlist_entries` | `backend/src/automation/` + `n8n/workflows/` | Implemented + Tested Locally (HMAC HTTP E2E) + Requires External n8n Container |
| **المساعد الذكي Gemini AI** | `public.ai_workflow_logs` + استعلامات القراءة فقط عبر `AnalyticsService` | `backend/src/ai/` (`@google/genai`) | Implemented + Tested Locally (Unit & E2E) + Requires Live `GEMINI_API_KEY` |
| **التحليلات والتنبؤ الإحصائي** | `public.orders`, `public.order_items`, `public.menu_items`, `public.menu_item_ingredients`, `public.ingredients`, `public.inventory_stock`, `public.inventory_transactions`, `public.reservations`, `public.waitlist_entries`, `public.invoices`, `public.payments` | `backend/src/analytics/` | Implemented + Tested Against Live DB |
| **جدولة الموظفين والورديات** | `public.employees`, `public.employee_availability`, `public.staff_schedules`, `public.shifts` (`GiST`), `public.shift_swap_requests` | `backend/src/staff/` | Implemented + Tested Against Live DB |
| **التقارير المتقدمة والتصدير** | `public.reports` + `AnalyticsService` + `AutomationService` + `Staff` | `backend/src/reports/` (`pdfkit`, `exceljs`) | Implemented + Tested Against Live DB |

---

## 2. معمارية مركز الإشعارات (Notifications Architecture)

- **الفصل الصارم عن سجلات التدقيق القديمة (المراحل 5–7):**
  - استُخدم جدول `public.notifications` في المراحل السابقة لحفظ سجلات `Idempotency` ولقطات الفواتير (`invoiceSnapshot`) وسجل تدقيق الطاولات (`restaurant_table`).
  - تضع المرحلة الثامنة الوسم الصريح `payload.notificationKind = 'user_notification'` على كافة الإشعارات الدائمة الموجهة للمستخدم، وتستبعد استعلامات صندوق الإشعارات كافة السجلات الداخلية وسجلات التفضيلات (`notification_preferences`) والإشعارات المكتومة (`suppressed`) أو المنتهية الصلاحية (`expiresAt`).
- **منع التكرار (Deduplication):** قفل معاملاتي `pg_advisory_xact_lock(hashtext('notif:' || userId || ':' || dedupKey))` مع نافذة تهدئة زمنية (`dedupWindowMinutes`).
- **البث اللحظي (Realtime):** توسيع `OperationsRealtimePublisher` بقناة مخصصة لكل مستخدم `user-notifications:<userId>` تُحدّث عداد الإشعارات غير المقروءة في شريط التنقل فوراً.
- **القنوات الخارجية:** قناة داخل النظام (`in_app`) مفعّلة بالكامل؛ أما `Email` و`SMS` و`Telegram` فتُعرض بوضوح كـ `غير مفعّلة (not_configured)` ولا يدّعي النظام إرسال أي رسالة خارجية دون مزود وموافقة صريحة.

---

## 3. إعداد محرك الأتمتة وتدفقات العمل (n8n Setup & Workflows)

### التدفق المعماري الآمن
`NestJS Backend -> Sanitized Domain Event -> HMAC-SHA256 Signed Webhook -> n8n Workflow -> Backend Internal API (/api/v1/internal/n8n/*) -> Persistent Notification & Audit Log`

- **ممنوعات أمنية مُطبّقة:**
  - لا يتصل `n8n` بقاعدة البيانات مباشرة أبداً.
  - لا تُحفظ أي مفاتيح أو كلمات مرور داخل ملفات JSON؛ تقرأ العقد `{{$env.BACKEND_INTERNAL_URL}}` و`{{$env.N8N_WEBHOOK_SECRET}}`.
  - تُنقى الحمولة عبر `sanitizeAutomationPayload` لحذف أي مفاتيح سرية أو أرقام هواتف أو بريد إلكتروني غير لازم.
  - كل استدعاء وارد أو صادر محمي بتوقيع `x-n8n-signature: sha256=<HMAC_SHA256(secret, timestamp + "." + rawBody)>` والتحقق من نافذة الطابع الزمني (`N8N_WEBHOOK_REPLAY_WINDOW_SECONDS`, افتراضياً 300 ثانية) ومفتاح `idempotencyKey`.
  - **عزل الأعطال:** فشل `n8n` أو انقطاعه يُسجل في `ai_workflow_logs` مع إمكانية إعادة الإرسال اليدوية (`POST /api/v1/automation/events/:logId/retry`) ولا يوقف أو يُفشل أي طلب أو حجز أو دفعة أو حركة مخزون.

### التدفقات الستة الجاهزة للاستيراد (`n8n/workflows/`)
1. `01-low-stock-alert.json` — تنبيه انخفاض ونفاد المخزون (Webhook).
2. `02-reservation-reminder.json` — التذكير التلقائي بالحجوزات القادمة مع منع التكرار (Schedule كل 15 دقيقة).
3. `03-delayed-order-alert.json` — تنبيه الطلبات المتجاوزة لـ SLA مع تهدئة 15 دقيقة (Schedule كل 5 دقائق).
4. `04-daily-restaurant-summary.json` — الملخص اليومي التنفيذي للمدير والمالك (Schedule يومياً 23:30).
5. `05-payment-notification.json` — إشعار إصدار الفواتير وتسجيل المدفوعات (Webhook).
6. `06-waitlist-notification.json` — إشعار توفر طاولة لقائمة الانتظار (Webhook).

---

## 4. تكامل Google Gemini AI وأمن الذكاء الاصطناعي (Gemini Integration & AI Security)

- **المسار الآمن:** `React Frontend -> POST /api/v1/ai/chat (JWT + Roles: manager|owner) -> AiAssistantService -> @google/genai -> Google Gemini API`.
- **المفتاح والنموذج:** `GEMINI_API_KEY` محفوظ حصراً في `backend/.env` ولا يُمرّر أبداً للواجهة الأمامية أو Git. اسم النموذج قابل للتعديل عبر `GEMINI_MODEL` (افتراضياً `gemini-2.5-flash`).
- **الأدوات المصرح بها فقط (Read-Only Function Calling):**
  - `get_sales_summary`, `get_menu_performance`, `get_inventory_analytics`, `get_reservations_analytics`, `get_billing_analytics`, `get_demand_forecast`, `get_ingredient_demand_forecast`, `get_staff_summary`.
- **الضوابط الأمنية:**
  - إعادة فحص RBAC في الخادم قبل تنفيذ كل أداة (تعليمات المحادثة لا تتجاوز RBAC).
  - حظر استباقي لمحاولات حقن التعليمات (`Prompt Injection`)، واستخراج أسرار `.env`، وتنفيذ SQL، وتعديل الفواتير/المخزون، وسحب بيانات العملاء الشخصية (`detectForbiddenAiPrompt`).
  - حدود المعدل: `GEMINI_PER_USER_MINUTE_LIMIT` (افتراضياً 15/دقيقة) و`GEMINI_DAILY_REQUEST_LIMIT` (افتراضياً 200/يوم) ومهلة `GEMINI_REQUEST_TIMEOUT_MS` و`GEMINI_MAX_OUTPUT_TOKENS`.
  - **الفشل الصادق:** عند غياب المفتاح أو خطأ المصادقة أو انتهاء المهلة، يعيد الخادم خطأً منظماً (`503` / `504` / `429` / `502`) ولا يختلق أي إجابة وهمية، وتستمر كافة وحدات المطعم بالعمل دون تأثر.

---

## 5. منهجية التحليلات والتنبؤ الإحصائي (Analytics Metrics & Forecasting)

### التمييز المحاسبي الصارم
- **مبيعات الطلبات (Gross Order Sales):** مجموع `orders.total_amount` للطلبات غير الملغاة.
- **الإيرادات المفوترة (Total Invoiced):** مجموع `invoices.total_amount` للفواتير غير الملغاة (`status <> 'void'`).
- **صافي النقد المقبوض (Net Collected Cashflow):** `SUM(succeeded payments) - SUM(refunded payments)`.
- **الأرصدة غير المسددة (Outstanding Balances):** المتبقي غير المحصّل على الفواتير المفتوحة.
- **هامش المساهمة الإجمالي (BOM Gross Margin):** `price - recipeCost` المحسوب من `menu_item_ingredients` شاملاً `waste_factor_pct`. **لا يُسمّى صافي ربح** أبداً لعدم شمول المصاريف التشغيلية الثابتة.

### نماذج التنبؤ وكفاية البيانات
- **أقل من 7 أيام فعلية (`insufficient`):** يرفض المحرك إصدار توقعات مضللة ويعرض التحليل الوصفي المتاح فقط.
- **7 إلى 13 يوماً (`limited`):** التمهيد الأسي البسيط (`Simple Exponential Smoothing`, `α = 0.35`) مع حساب أخطاء الاختبار الخلفي الحقيقية (`MAE`, `RMSE`, `WAPE`) ونطاق التباين التجريبي.
- **14 يوماً فأكثر (`sufficient`):** التمهيد الأسي المعدّل بموسمية أيام الأسبوع (`Seasonal SES`) مع تطبيع معاملات الأيام وحساب الأخطاء الحقيقية.
- **توقع استهلاك المكونات (`BOM Ingredient Demand Forecast`):** يربط سرعة مبيعات كل صنف بالوصفة المعتمدة ومعامل الهدر والكمية المتاحة والمحجوزة لتوليد **توصيات شراء استرشادية قابلة للمراجعة والموافقة فقط** (دون إنشاء أوامر شراء تلقائياً).

---

## 6. جدولة الموظفين والتقارير المتقدمة

- **جدولة الموظفين (`backend/src/staff/`):** تعيد استخدام `public.users` و`public.employees` دون إنشاء نظام مصادقة مكرر؛ تمنع التداخل عبر `pg_advisory_xact_lock` + `SELECT FOR UPDATE` + فحص `tstzrange &&` + قيد قاعدة البيانات `GiST excl_shifts_no_employee_overlap`؛ وتتحقق من نشاط الموظف والحد اليومي (`STAFF_MAX_DAILY_SHIFT_HOURS`) والحد الأسبوعي (`max_weekly_hours`) وفترة الراحة الدنيا (`STAFF_MIN_REST_HOURS_BETWEEN_SHIFTS`).
- **التقارير العشرة والتصدير (`backend/src/reports/`):** تدعم التصدير الفوري إلى **PDF عربي RTL** (`pdfkit` + `Vazirmatn` + `bidi-js`) و**Excel XLSX RTL** (`exceljs`) و**CSV UTF-8 BOM** مع حماية ضد حقن الصيغ، وتُسجل كل عملية تصدير في `public.reports`.

---

## 7. متغيرات البيئة المطلوبة (Environment Setup)

راجع [backend/.env.example](../backend/.env.example) و[.env.example](../.env.example):
- **Gemini:** `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_REQUEST_TIMEOUT_MS`, `GEMINI_MAX_OUTPUT_TOKENS`, `GEMINI_DAILY_REQUEST_LIMIT`, `GEMINI_PER_USER_MINUTE_LIMIT`.
- **n8n & Automation:** `N8N_BASE_URL`, `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`, `N8N_WEBHOOK_TIMEOUT_MS`, `N8N_WEBHOOK_REPLAY_WINDOW_SECONDS`, `AUTOMATION_ENABLED`, `AUTOMATION_RETRY_LIMIT`, `AUTOMATION_RETRY_DELAY_MS`.
- **Scheduling:** `STAFF_SCHEDULING_ENABLED`, `STAFF_MAX_DAILY_SHIFT_HOURS`, `STAFF_MIN_REST_HOURS_BETWEEN_SHIFTS`.
