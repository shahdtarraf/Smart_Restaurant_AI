# تقرير الجاهزية النهائية لنشر المرحلة الثانية (PHASE2_READINESS)

**المشروع:** نظام إدارة المطاعم الذكي القائم على AI Workflow  
**نقطة التوقف الحالية:** جاهز تماماً للتنفيذ اليدوي لسير عمل النشر من مالك المشروع (**Awaiting Project Owner's Manual Deployment Action**)  
**محرك القاعدة السحابية المستهدف:** Supabase PostgreSQL `17.12` (`aarch64-unknown-linux-gnu`) — المشروع `lhhcjkkjsbqvtzgekcay`  
**حالة القاعدة السحابية (متحقق منها حياً عبر Preflight Run #4):** فارغة ونظيفة تماماً (`current_database = postgres`، `0` جداول في `public`، `0` أنواع `ENUM`، `0` ترحيلات مطبقة)  
**أداة الترحيل المعتمدة:** Supabase CLI `v3.6.0`  
**تاريخ التحديث:** 2026-12-12

---

## 1. مراجعة توصيات الاتصال الرسمية في Supabase ولماذا لا يكفي نجاح `--dry-run` عبر المنفذ `6543`

وفق التوثيق الرسمي لمنصة **Supabase / Supavisor** وآلية عمل **Supabase CLI `v3.6.0`**:

1. **لماذا لا يُثبت نجاح `--dry-run` عبر Transaction Pooler (`6543`) سلامة الدفع الفعلي؟**
   - أثناء تنفيذ `supabase db push --dry-run`، يكتفي الـ CLI باستعلام قراءة خفيف للتحقق من وجود جدول `supabase_migrations.schema_migrations` ومقارنة أرقام النسخ المحلية دون تنفيذ أي عبارة `DDL`، ودون فتح معاملة ترحيل متعددة العبارات، ودون الكتابة في سجل الترحيلات.
   - أما الدفع الفعلي (`supabase db push`) فينفّذ **`224` عبارة SQL/DDL** موزعة على خمسة ملفات (`CREATE EXTENSION`، و`33` نوع `ENUM`، و`27` جدولاً مع قيود `EXCLUDE USING gist`، و`16` دالة ومشغلاً، و`61` سياسة `RLS`، وصلاحيات `GRANT/REVOKE`) ويسجل كل نسخة ذرياً في `supabase_migrations.schema_migrations`.
   - في وضع **Transaction Mode (`Port 6543`)**، يقوم Supavisor بتدوير الاتصال الخلفي بعد كل معاملة، ولا يحافظ على حالة الجلسة (`SET`، والأقفال الاستشارية، والعبارات المحضّرة)، مما قد يسبب فشل أو تعليق عمليات `DDL` أو عدم اتساق الجلسة أثناء الترحيل. لذلك توصي Supabase رسمياً بحصر ترحيلات المخطط (`db push`) في **Session Mode (`Port 5432`)** أو الاتصال المباشر (`Port 5432`).

---

## 2. نتائج الاختبار النهائي لاتصال الترحيل (Direct IPv6 `:5432` مقابل Session Pooler IPv4 `:5432`)

تم تنفيذ الفحص النهائي لاتصال نشر الترحيلات للمشروع السحابي `lhhcjkkjsbqvtzgekcay` دون كشف أي كلمات مرور أو سلاسل اتصال، ودون تعديل ملفات `.env`، ودون المساس بجدار الحماية:

### 2.1 فحص تهيئة `MIGRATION_DATABASE_URL` الحالية
- تم فحص `backend/.env` و`.env` في جذر المشروع ومتغيرات العملية بأمان: المتغير **`MIGRATION_DATABASE_URL` غير مضبوط حالياً** في `backend/.env` أو `.env` (موجود كقالب موثق ومتحقق منه عبر `Joi` في `backend/.env.example` و`backend/src/config/env.validation.ts` مع رفض برمجي صريح للمنفذ `:6543`).
- المتغير `DATABASE_URL` الخاص بوقت تشغيل `NestJS` مضبوط حالياً على `aws-0-eu-west-1.pooler.supabase.com` عبر المنفذ `6543`.

### 2.2 مصفوفة نتائج فحص `DNS` و`IPv6` والاتصال عبر `TCP 5432`

| البند المختبر | النطاق / الهدف | النتيجة الفعلية | التفاصيل التشخيصية الدقيقة |
|---|---|---|---|
| **تحليل DNS (`AAAA` — IPv6) للاتصال المباشر** | `db.lhhcjkkjsbqvtzgekcay.supabase.co` | **PASS (`IPv6 Only`)** | يُحلَّل إلى سجل `AAAA` وحيد: `2a05:d018:184f:1e00:968d:7e7f:5e77:1841` |
| **تحليل DNS (`A` — IPv4) للاتصال المباشر** | `db.lhhcjkkjsbqvtzgekcay.supabase.co` | **`ENODATA` (`0` سجلات)** | خطة Supabase المجانية تستخدم `IPv6` حصراً للاتصال المباشر بدون عنوان `IPv4` |
| **توجيه `IPv6` المحلي واتصال `TCP 5432` المباشر** | `[2a05:d018:184f:1e00:968d:7e7f:5e77:1841]:5432` | **FAIL (`ENETUNREACH`)** | الجهاز/مزود الإنترنت المحلي يعمل بـ `IPv4` فقط (`0` واجهات `Global Unicast IPv6`)؛ ويفشل `getaddrinfo` بـ `ENOTFOUND` والاتصال المباشر بـ `connect ENETUNREACH` (`7ms`) |
| **تحليل DNS (`A` — IPv4) لمجمّع الجلسة البديل** | `aws-0-eu-west-1.pooler.supabase.com` | **PASS (`3` سجلات IPv4)** | يُحلَّل بنجاح إلى `34.241.16.247` و`52.209.89.87` و`108.128.216.176` |
| **اتصال Session Pooler البديل (`TCP/PG Port 5432`)** | `aws-0-eu-west-1.pooler.supabase.com:5432` | **BLOCKED (`ETIMEDOUT`)** | حجب خارجي لمنفذ `TCP 5432` في مسار الشبكة/المزود الحالي (`7,116ms` TCP / `timeout expired` عند `8,002ms` PG) |
| **التحقق القرائي من هوية القاعدة والإصدار (قراءة فقط)** | عبر القناة القرائية المشفرة المتاحة (دون أي `DDL`) | **PASS (`Read-Only`)** | `SELECT 1 -> 1`، المحرك `PostgreSQL 17.12 on aarch64-unknown-linux-gnu`، القاعدة `postgres`، الدور `postgres`، المنطقة الزمنية `UTC`، `0` جداول في `public`، `has_schema_migrations_table = false` |
| **جرد ملفات الترحيل عبر `supabase db push --dry-run`** | جرد قرائي فقط (`dryRun: true`, `seeds: []`) | **PASS (`5/5` ملفات)** | رصد الملفات الخمسة المتوقعة حصراً بالترتيب الزمني (`20261212000100` حتى `20261212000500`) — **مع حظر تام لاستخدام المنفذ `6543` في الدفع الفعلي** |

### 2.3 التشخيص الدقيق لقيد الشبكة المزدوج والبيئات البديلة الموصى بها للنشر الآمن

يتعذر فتح جلسة ترحيل على المنفذ `5432` من الشبكة المحلية الحالية بسبب تقاطع قيدين شبكيين مستقلين:
1. **المضيف المباشر (`db.lhhcjkkjsbqvtzgekcay.supabase.co:5432`)** يتطلب توجيه **`IPv6`** أصلي (خطة Supabase Free)، بينما الشبكة المحلية الحالية لا توفر أي عنوان أو مسار `IPv6` عالمي (`ENETUNREACH`).
2. **مجمّع الجلسة المتوافق مع IPv4 (`aws-0-eu-west-1.pooler.supabase.com:5432`)** يعالج غياب `IPv6` بالكامل، **لكن مزود الإنترنت/الموجّه الحالي يحجب حزم `TCP` الخارجة إلى المنفذ `5432` (`ETIMEDOUT`)** بينما يسمح بالمنفذين `443` و`6543`.
3.*(تأكيد تقني في `supabase/cli v3.6.0`)*: حتى عند استخدام `supabase login`، يكتفي الـ CLI بـ `HTTPS 443` لتهيئة الدور المؤقت (`initLoginRole`) ثم يفتح اتصال `TCP 5432` لنقل `DDL`؛ لذا لا يجوز تجاوز ذلك بدفع `DDL` عبر المنفذ `6543`.

#### بيئات النشر البديلة الموصى بها (تضمن اتصال `Port 5432` سليم 100%):
1. **الخيار الأول (الموصى به هندسياً للإنتاج — GitHub Actions CI/CD `ubuntu-latest`):**
   - عمال GitHub Actions القياسيون يملكون وصولاً مفتوحاً بالكامل إلى `TCP 5432` عبر `IPv4`.
   - يُضبط سر المستودع `MIGRATION_DATABASE_URL` على رابط **Supavisor Session Pooler (`aws-0-eu-west-1.pooler.supabase.com:5432`)** (وليس المضيف المباشر `db.*.supabase.co` لأن عمال GitHub القياسيين يدعمون `IPv4` فقط)، ثم يُشغَّل `supabase db push --dry-run` يليه `supabase db push` بعد الاعتماد.
2. **الخيار الثاني (نقطة اتصال هاتف محمول 4G/5G أو شبكة بديلة غير حاجبة من نفس الجهاز):**
   - شبكات الجيل الرابع/الخامس توفر غالباً توجيه **`IPv6` ثنائي التكديس** (يشغّل الاتصال المباشر `db.lhhcjkkjsbqvtzgekcay.supabase.co:5432` فوراً) ولا تحجب المنفذ `5432` على `IPv4` (يشغّل `aws-0-eu-west-1.pooler.supabase.com:5432`).
   - يُتحقق قبل الضبط بأمر:
     `Test-NetConnection db.lhhcjkkjsbqvtzgekcay.supabase.co -Port 5432` أو `Test-NetConnection aws-0-eu-west-1.pooler.supabase.com -Port 5432`، وعند ظهور `TcpTestSucceeded : True` يُضبط `MIGRATION_DATABASE_URL` على المسار الناجح على المنفذ `5432` ويُنفَّذ `--dry-run` ثم الدفع المعتمد.

---

## 3. فصل استراتيجية اتصال وقت التشغيل (NestJS) عن اتصال نشر الترحيلات (Migrations)

تم فرض فصل معماري وبرمجي كامل في `backend/src/config/configuration.ts` و`env.validation.ts` و`database.module.ts`:

| المحور | اتصال وقت التشغيل المستمر (`NestJS DatabaseModule`) | اتصال نشر الترحيلات (`Supabase CLI Migrations`) |
|---|---|---|
| **المتغير البيئي** | `DATABASE_URL` حصراً (لا يقرأ `DatabaseModule` متغير الترحيل مطلقاً) | `MIGRATION_DATABASE_URL` (أو أسرار CI المستقلة `SUPABASE_DB_URL`) |
| **الوضع المفضل** | **Session Pooler (`Port 5432`)** (`poolMode: 'session'`) متى سمحت بيئة الاستضافة/الشبكة، لكون NestJS خادماً مستمراً يستفيد من الجلسات المستقرة | **Session Pooler (`Port 5432`)** حصراً (مرفوض برمجياً استخدام `:6543` عبر مخطط التحقق `Joi`) |
| **وضع التوافق المحلي عند حجب `5432`** | يدعم **Transaction Pooler (`Port 6543`)** (`poolMode: 'transaction'`) بأمان مع تفعيل الحارس `assertTransactionPoolerSafeQuery` لمنع العبارات المحضرة المسماة وأوامر الجلسة وتثبيت المعاملات عبر `withTransaction()` | **لا يوجد تراجع إلى `6543`** — يُنفَّذ النشر حصراً من بيئة تسمح بمنفذ `5432` (مثل GitHub Actions أو شبكة غير محجوبة) |

---

## 4. مراجعة تثبيت `btree_gist` في مخطط `extensions` وعمل قيود `EXCLUDE USING gist`

1. **التوافق الفعلي مع القاعدة السحابية (`PostgreSQL 17.12`):**
   - أظهر الفحص القرائي للقاعدة السحابية أن المخطط `extensions` موجود مسبقاً ومملوك للدور `postgres` (`can_create: true`) مع تثبيت مسبق لـ `pgcrypto 1.3` وتوفر `btree_gist 1.7` للتثبيت (`trusted = true` في PG 17 حتى مع `rolsuper = false`).
   - في الترحيل الأول (`20261212000100_extensions_and_enums.sql`)، يتم تثبيت `pgcrypto` و`btree_gist` صراحةً داخل مخطط `extensions` (`WITH SCHEMA extensions`) بحيث يبقى مخطط `public` خالياً تماماً من الإضافات (`0` إضافات في `public`).
2. **استمرار عمل قيود عدم التداخل الزمني تحت أي `search_path`:**
   - تم تأهيل فئة المعاملات صراحةً بـ `extensions.gist_uuid_ops` في كلا القيدين داخل `20261212000200_core_tables.sql`:
     - `excl_reservations_no_table_overlap` على جدول `public.reservations`.
     - `excl_shifts_no_employee_overlap` على جدول `public.shifts`.
   - تم التحقق فعلياً على `PostgreSQL 17.12` مع ضبط `search_path = public, pg_temp` (بدون `extensions`) من قبول الفترات المتتالية، ورفض الفترات المتداخلة النشطة برمز `23P01` (`exclusion_violation`)، والسماح بالحجوزات الملغاة في نفس النافذة الزمنية بفضل شرط `WHERE` الجزئي.

---

## 5. مراجعة سياسات RLS والصلاحيات ودوال `SECURITY DEFINER` وتثبيت `search_path`

1. **تغطية RLS الشاملة:** تفعيل `ENABLE ROW LEVEL SECURITY` على **`27/27` جدولاً** في `public` بإجمالي **`61` سياسة RLS** تعزل بيانات الزبائن والأدوار الستة (`customer`, `receptionist`, `kitchen_staff`, `inventory_officer`, `manager`, `owner`).
2. **تثبيت `search_path` على 100% من دوال المشروع:** جميع الدوال والمشغلات الـ **`16`** في مخطط `public` (`11` دالة `SECURITY DEFINER` + `5` دوال مشغلات `SECURITY INVOKER`) مضبوطة صراحةً بـ `SET search_path = public, pg_temp` (`0` دوال بمسار بحث متغير — متوافق كلياً مع فحص Supabase Security Advisor `0011`).
3. **تحصينات أمنية إضافية مطبقة ومختبرة فعلياً:**
   - **إبطال فوري لصلاحية الحسابات المقفولة أو الموقوفة تحت RLS:** توحيد شرط `auth.uid() IS NOT NULL AND account_status = 'active' AND (locked_until IS NULL OR locked_until <= now())` في كل من `current_app_user_id()` و`current_app_user_role()` بحيث يفقد الحساب المقفول صلاحية الوصول عبر RLS فوراً حتى قبل انتهاء صلاحية رمز JWT.
   - **منع تصعيد الصلاحيات والتلاعب بالمؤشرات المالية/الولاء:**
     - المشغل `protect_user_privileged_columns()` على `public.users` يمنع أي مستخدم عادي (`current_user IN ('anon', 'authenticated')` من غير `manager`/`owner`) من تعديل `role` أو `account_status` أو `failed_login_attempts` أو `locked_until` أو `auth_user_id` (`42501`)، مع السماح لخادم الخلفية (`postgres` / `service_role`) والدوال الموثوقة بتحديث حالة القفل بأمان.
     - المشغل `protect_customer_profile_metrics()` على `public.customer_profiles` يمنع الزبون من تعديل أو حقن `loyalty_points` أو `total_orders_count` أو `total_spent` ذاتياً (`42501`).
   - **عزل الدوال الذرية الحرجة وسجل التدقيق المالي:**
     - سحب صلاحية `EXECUTE` من `PUBLIC, anon, authenticated` عن جميع الدوال الذرية الست (`create_order_atomic`، `consume_order_inventory_atomic`، `cancel_order_atomic`، `restock_ingredient_atomic`، `record_payment_atomic`، `sync_menu_availability_for_ingredients`) وحصر استدعائها بـ `service_role` ومالك القاعدة في الخادم الخلفي (`NestJS`).
     - سحب `UPDATE, DELETE` عن `inventory_transactions` (مدعوم بمشغل عدم قابلية التغيير `55000`)، وسحب `DELETE` من `anon, authenticated` عن الجداول المالية والتدقيقية (`users`, `employees`, `orders`, `invoices`, `payments`, `reports`, `ai_workflow_logs`).
     - قصر دور `anon` على قراءة جداول العرض العام فقط (`menu_categories`, `menu_items`, `ingredients`, `menu_item_ingredients`, `item_reviews`) ومنعه من `inventory_stock` وكافة الجداول التشغيلية.

---

## 6. آلية سجل الترحيلات وأمر النشر الرسمي الدقيق في Supabase CLI `v3.6.0`

### 6.1 جدول تتبع تاريخ الترحيلات (`supabase_migrations.schema_migrations`)
ينشئ `Supabase CLI v3.6.0` تلقائياً المخطط والجدول:
```sql
supabase_migrations.schema_migrations (
  version    text NOT NULL PRIMARY KEY,
  statements text[],
  name       text
)
```
وقد تم التحقق من تسجيل الملفات الخمسة بالبصمة التالية عند الدفع الفعلي على حاوية `PostgreSQL 17.12` المعزولة:

| الترتيب | `version` | `name` | ملف الترحيل | عدد العبارات المسجلة (`cardinality(statements)`) |
|---|---|---|---|---|
| 1 | `20261212000100` | `extensions_and_enums` | `20261212000100_extensions_and_enums.sql` | `41` |
| 2 | `20261212000200` | `core_tables` | `20261212000200_core_tables.sql` | `28` |
| 3 | `20261212000300` | `indexes_and_triggers` | `20261212000300_indexes_and_triggers.sql` | `48` |
| 4 | `20261212000400` | `atomic_functions` | `20261212000400_atomic_functions.sql` | `9` |
| 5 | `20261212000500` | `rls_and_grants` | `20261212000500_rls_and_grants.sql` | `98` |

### 6.2 أمر النشر الرسمي المعتمد (في بيئة تسمح بالمنفذ `5432` — بدون `--include-seed`)
> في `Supabase CLI v3.6.0`، يستهدف `supabase db push` القاعدة المحلية افتراضياً ما لم يُمرَّر الخيار `--remote`، ولا يُحمِّل أي بيانات بذر (`seeds: []`) طالما لم يُمرَّر `--include-seed`.

```powershell
# يُنفَّذ من شبكة غير محجوبة لمنفذ 5432 أو من GitHub Actions باستخدام رابط Supavisor Session Pooler (:5432)
# 1. معاينة الترحيلات الخمسة دون تطبيق
npx supabase@3.6.0 db push --dry-run "--remote=$env:MIGRATION_DATABASE_URL"

# 2. تطبيق الترحيلات الخمسة ذرياً وتسجيلها في supabase_migrations.schema_migrations (بدون بيانات seed)
npx supabase@3.6.0 db push "--remote=$env:MIGRATION_DATABASE_URL"

# 3. التحقق من تطابق السجل المحلي والسحابي (Local == Remote للنسخ الخمس)
npx supabase@3.6.0 migration list "--remote=$env:MIGRATION_DATABASE_URL"
```

### 6.3 سير عمل الفحص التمهيدي (`Preflight Run #4 — PASS`) وسير عمل النشر الفعلي على GitHub Actions

لتجاوز حجب المنفذ `5432` في الشبكة المحلية بأمان إنتاجي تام، تم إعداد مسارَي GitHub Actions منفصلين ومحدّثين للعمل على إصدارات الإجراءات الرسمية الداعمة لـ **Node.js 24** (`actions/checkout@v6` و`actions/setup-node@v6` مع `supabase/setup-cli@v3` المثبّت على `3.6.0`) ضمن مجموعة تزامن موحدة (`supabase-migration-deployment-lhhcjkkjsbqvtzgekcay`, `cancel-in-progress: false`):

1. **الفحص التمهيدي القرائي (`.github/workflows/supabase-migration-preflight.yml`) — اكتمل بنجاح (`Run #4` على الالتزام `971feae`):**
   - اتصال **Supavisor Session Pooler (`TCP Port 5432`)**: **PASS**.
   - مصادقة PostgreSQL وهوية القاعدة السحابية (`PostgreSQL 17.12`, `postgres`): **PASS**.
   - رصد ملفات الترحيل الخمسة المتوقعة حصراً بالترتيب الزمني (`seeds: []`): **PASS**.
   - اختبارات الوحدات وبناء الخادم: **PASS** — ولم يُطبَّق أي ترحيل على القاعدة السحابية (`0` جداول، `0` أنواع، `0` ترحيلات).

2. **سير عمل النشر الفعلي اليدوي (`.github/workflows/supabase-migration-deploy.yml`) — جاهز وبانتظار التشغيل اليدوي من مالك المشروع (لم يُشغَّل بعد):**
   - **آلية التشغيل والتأكيد الصريح:** يعمل عبر `workflow_dispatch` حصراً، ويشترط إدخال حقل التأكيد الإلزامي `confirm_project_ref` بالقيمة المطابقة حرفياً لمعرف المشروع `lhhcjkkjsbqvtzgekcay` قبل الاتصال.
   - **بوابات الأمان قبل النشر:**
     - يقرأ `MIGRATION_DATABASE_URL` من GitHub Secrets حصراً ويتحقق من استخدام **Session Pooler على المنفذ `5432`** (يرفض `6543`).
     - يفحص القاعدة السحابية قراءةً فقط ويوقف العملية فوراً إذا وُجد أي جدول أو نوع `ENUM` أو دالة أو سياسة `RLS` أو سجل ترحيل سابق غير متوقع.
     - ينفّذ معاينة تمهيدية جديدة (`supabase db push --dry-run`) ويتحقق من مطابقة الملفات الخمسة وخلوّها من أي بذور (`0 seeds`).
   - **تنفيذ الدفع الفعلي بدون بيانات بذر:** ينفّذ `supabase db push --yes --remote="$MIGRATION_DATABASE_URL"` (بدون أي خيار بذر).
   - **التحقق الشامل بعد النشر وتوليد الملخص (`GITHUB_STEP_SUMMARY`):** يتحقق آلياً داخل معاملة قراءة فقط من وجود:
     - **`27` جدولاً** متوقعاً في `public` (`27/27` مفعّل عليها `RLS`).
     - **`33` نوع `ENUM`** في `public`.
     - **`61` سياسة `RLS`** في `public`.
     - **`5` سجلات تاريخ ترحيل** في `supabase_migrations.schema_migrations` (`20261212000100` حتى `20261212000500`).
     - **`16` دالة ومشغلاً** في `public` (`0` دوال بـ `search_path` متغير)، و**`40` فهرساً تشغيلياً صريحاً** + قيدَي `EXCLUDE USING gist` + `57` مفتاحاً أجنبياً + إضافتَي `btree_gist` و`pgcrypto` في `extensions` (`0` في `public`).
     - **`0` صفوف** عبر الجداول الـ 27 كافة (تأكيد عدم إدراج أي بيانات بذر).

---

## 7. ملخص نتائج الاختبارات الفعلية المنفذة قبل النشر

| الاختبار الفعلي المنفذ | البيئة / الأداة | الحالة | النتيجة الموثقة |
|---|---|---|---|
| **اختبار الاتصال المباشر (`Direct IPv6 :5432`) ومجمّع الجلسة (`Session Pooler IPv4 :5432`)** | `Resolve-DnsName` + Node.js `dns`/`net`/`pg` | **TESTED (NETWORK BLOCKED)** | المباشر يُحلَّل إلى `IPv6` فقط (`2a05:d018:184f:1e00:968d:7e7f:5e77:1841`) ويفشل محلياً بـ `ENETUNREACH` لغياب `IPv6`؛ و`Session Pooler :5432` يُحلَّل إلى `3` عناوين `IPv4` ويفشل بـ `ETIMEDOUT` لحجب المنفذ `5432` لدى المزود |
| **دفع الترحيلات الفعلي عبر `supabase db push` على PG 17 معزول** | `postgres:17-alpine` (`17.12`) + دور `NOSUPERUSER` يحاكي Supabase | **PASS** | تطبيق الملفات الـ 5 وتسجيلها في `supabase_migrations.schema_migrations` مع `seeds: []` (`0` صفوف بذر) |
| **اختبار `btree_gist` في `extensions` وقيود `EXCLUDE USING gist`** | `PostgreSQL 17.12` تحت `search_path = public, pg_temp` | **PASS** | `0` إضافات في `public`؛ منع التداخل الزمني للحجوزات والورديات (`23P01`) وقبول الحجوزات الملغاة |
| **تدقيق `search_path` والصلاحيات وسياسات RLS والمشغلات** | `PostgreSQL 17.12` تحت الأدوار `anon` و`authenticated` و`service_role` | **PASS** | `27/27` جدول RLS، `61` سياسة، `16/16` دالة بـ `search_path` مثبت، منع تصعيد الدور وتزوير نقاط الولاء (`42501`)، وإيقاف فوري للحساب المقفول |
| **اختبار الدوال الذرية والتزامن وبذر الـ 65 يوماً على PG 17 معزول** | `PostgreSQL 17.12` معزول (حُذف بالكامل بعد التحقق) | **PASS** | منع البيع المفرط والخصم المزدوج، الإيقاف/التفعيل التلقائي للأصناف، استقلالية الدفع متعدد المحاولات، وتوافق الـ 27 جدولاً مع `3,144` صف محاكاة |
| **إعادة تشغيل معاينة `supabase db push --dry-run` السحابية** | `Supabase CLI v3.6.0` (مع تنقية المخرجات من الأسرار) | **PASS** | رصد الملفات الخمسة بالترتيب (`dryRun: true`, `seeds: []`) والتأكد بعده من بقاء القاعدة السحابية فارغة (`0` جداول، `0` أنواع، `has_schema_migrations: false`) |
| **اختبارات الكود الخلفي والأمامي (`lint`, `build`, `unit`, `e2e`)** | `oxlint`, `nest build`, `vite build`, `vitest` | **PASS** | `0` أخطاء/تحذيرات، بناء إنتاجي سليم، `19/19` اختبارات وحدات ناجحة (شاملة المحلل وبوابات ما قبل النشر وما بعده)، و`2/2` اختبارات `E2E` ناجحة |
| **تشغيل الفحص التمهيدي الحي على GitHub Actions (`Preflight Run #4`)** | `.github/workflows/supabase-migration-preflight.yml` (الالتزام `971feae`) | **PASS** | نجاح اتصال `Session Pooler TCP 5432` والمصادقة وهوية القاعدة ورصد الملفات الـ 5 و`17/17` اختباراً دون تطبيق أي ترحيل |
| **إعداد وتدقيق سير عمل النشر الفعلي اليدوي على GitHub Actions** | `.github/workflows/supabase-migration-deploy.yml` (`checkout@v6`, `setup-node@v6`, `CLI 3.6.0`) | **READY (NOT RUN)** | تم التحقق من `YAML` والشيفرة المدمجة عبر `PyYAML` و`node --check` ومحاكاة فحص ما بعد النشر على `PG 17.12` معزول (`27` جدولاً، `33` `ENUM`، `61` سياسة، `5` سجلات، `0` صفوف بذر) — متوقف بانتظار التشغيل اليدوي من مالك المشروع |
