# Supabase — دليل ترحيل قاعدة البيانات وبيانات المحاكاة (المرحلة الثانية)

يحتوي هذا المجلد على التنفيذ الكامل والمصحح لقاعدة بيانات **نظام إدارة المطاعم الذكي القائم على AI Workflow** فوق محرك **PostgreSQL 17 / Supabase** (متوافق أيضاً مع PostgreSQL 16 المحلي)، بإجمالي **27 جدولاً علائقياً (3NF)** تدعم الأدوار الستة وجميع حالات الاستخدام الأربع عشرة.

> **مراجع التصميم المعماري:**
> - التوثيق الهندسي الشامل: [docs/DATABASE_DESIGN.md](../docs/DATABASE_DESIGN.md)
> - مخطط العلاقات النهائي (ERD): [docs/FINAL_ERD.md](../docs/FINAL_ERD.md)
> - قائمة الجاهزية للمرحلة الثانية: [docs/PHASE2_READINESS.md](../docs/PHASE2_READINESS.md)

---

## 1. هيكل ملفات الترحيل والبيانات الاصطناعية

يجب تنفيذ ملفات الترحيل بالترتيب الزمني التصاعدي التالي:

```text
supabase/
├── migrations/
│   ├── 20261212000100_extensions_and_enums.sql   # الإضافات (pgcrypto, btree_gist)، التوافق مع auth، وأنواع ENUM
│   ├── 20261212000200_core_tables.sql            # إنشاء الجداول الـ 27 والمفاتيح والقيود الصارمة
│   ├── 20261212000300_indexes_and_triggers.sql   # الفهارس التشغيلية، منع الخصم المزدوج، وحماية سجل التدقيق
│   ├── 20261212000400_atomic_functions.sql       # الدوال الذرية (FOR UPDATE) للطلبات والمخزون والمدفوعات
│   └── 20261212000500_rls_and_grants.sql         # تفعيل RLS على الجداول الـ 27 وسياسات الأدوار الستة والصلاحيات
└── seed/
    └── 01_synthetic_60day_restaurant_seed.sql    # بيانات محاكاة اصطناعية لـ 65 يوماً (موسومة بوضوح كبيانات غير حقيقية)
```

---

## 2. متطلبات الاتصال الآمن بـ Supabase السحابي

### 2.1 متغيرات البيئة المطلوبة

- **في `backend/.env` (خاص بالخادم الخلفي حصراً):**
  - `SUPABASE_URL`: رابط المشروع (`https://<project_ref>.supabase.co`).
  - `SUPABASE_PUBLISHABLE_KEY`: المفتاح العام القابل للنشر (`sb_publishable_...`).
  - `SUPABASE_SECRET_KEY`: المفتاح السري للخادم (`sb_secret_...`) — **يُحظر تماماً وضعه في الواجهة الأمامية**.
  - `DATABASE_URL`: رابط اتصال PostgreSQL (يُفضّل **Session Pooler** على المنفذ `5432` لدعم المعاملات الذرية وأقفال الصفوف `FOR UPDATE`).
  - `DATABASE_SSL`: القيمة الافتراضية `auto` تفعل TLS تلقائياً لمضيفات `*.supabase.co` و`*.pooler.supabase.com` وتبقيه معطلاً لـ Docker المحلي.

- **في `frontend/.env` (الواجهة الأمامية):**
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` فقط.

### 2.2 ملاحظات حرجة حول سلسلة اتصال `DATABASE_URL`

1. **ترميز الرموز الخاصة في كلمة المرور (URL-Encoding):** إذا احتوت كلمة مرور قاعدة البيانات على رموز مثل `@` أو `#` أو `%`، يجب ترميزها قبل وضعها في الرابط (مثلاً الرمز `@` يُكتب `%40`).
2. **التحقق من مضيف المجمّع الفعلي (Pooler Hostname):** انسخ رابط **Session Pooler** حرفياً من لوحة تحكم Supabase (`Connect -> ORMs / Connection String -> Session Pooler`)، لأن البادئة الإقليمية تختلف من مشروع لآخر (`aws-0-<region>.pooler.supabase.com` أو `aws-1-<region>.pooler.supabase.com`).

---

## 3. طرق تطبيق ملفات الترحيل (Migrations)

> **تنبيه تشغيلي:** لا تطبّق الترحيلات على قاعدة Supabase السحابية إلا بعد التحقق النهائي من بيانات الاتصال المحلية في `backend/.env`.

### الطريقة أ: الاختبار المعزول محلياً عبر حاوية PostgreSQL في Docker (دون المساس بقاعدة `n8n`)

```powershell
# 1. إنشاء قاعدة اختبار مؤقتة معزولة
docker exec restaurant_postgres psql -U restaurant -d postgres -c "CREATE DATABASE restaurant_migration_test;"

# 2. تطبيق ملفات الترحيل الخمسة بالترتيب
Get-ChildItem supabase\migrations\*.sql | Sort-Object Name | ForEach-Object {
  Get-Content $_.FullName -Raw | docker exec -i restaurant_postgres psql -v ON_ERROR_STOP=1 -U restaurant -d restaurant_migration_test
}

# 3. تحميل بيانات المحاكاة الاصطناعية (65 يوماً)
Get-Content supabase\seed\01_synthetic_60day_restaurant_seed.sql -Raw | docker exec -i restaurant_postgres psql -v ON_ERROR_STOP=1 -U restaurant -d restaurant_migration_test
```

### الطريقة ب: التطبيق الرسمي على مشروع Supabase السحابي عبر Supabase CLI (`v3.6.0+`)

> **قاعدة إلزامية:** لا تستخدم منفذ **Transaction Pooler (`6543`)** لدفع الترحيلات الفعلية (`DDL`)؛ يجب أن يتم الدفع عبر **Session Pooler (`Port 5432`)** (من شبكة أو بيئة CI/CD مثل GitHub Actions تسمح بالاتصال الخارجي على TCP `5432`) لضمان جلسة PostgreSQL مستمرة وتسجيل النسخ ذرياً في `supabase_migrations.schema_migrations`.

```powershell
# خيار 1: التمرير الصريح لرابط Session Pooler المنفصل على المنفذ 5432 (بدون --include-seed)
npx supabase@latest db push --dry-run "--remote=$env:MIGRATION_DATABASE_URL"
npx supabase@latest db push "--remote=$env:MIGRATION_DATABASE_URL"
npx supabase@latest migration list "--remote=$env:MIGRATION_DATABASE_URL"

# خيار 2: عبر ربط المشروع (يتطلب أيضاً وصول TCP إلى المنفذ 5432)
npx supabase@latest link --project-ref <PROJECT_REF>
npx supabase@latest db push --dry-run --remote
npx supabase@latest db push --remote
npx supabase@latest migration list --remote
```

---

## 4. تنبيه بخصوص بيانات المحاكاة (`seed/`)

ملف `01_synthetic_60day_restaurant_seed.sql` يولّد **65 يوماً من النشاط التشغيلي المحاكى بالكامل** (موسوماً بـ `[SYNTHETIC]` ونطاق بريد `@synthetic-restaurant.local`) لأغراض اختبار التقارير والتوصيات والجدولة الذكية، ولا يمثل بيانات أي مطعم أو زبائن حقيقيين.

---

## 5. إعداد حاوية Supabase Storage لصور أصناف القائمة (`menu-assets` — المرحلة 4)

جميع عمليات رفع وحذف صور أصناف القائمة تمر **حصراً عبر الخادم الخلفي (`POST/DELETE /api/v1/menu/items/:id/image`)** المحمي بـ `SupabaseAuthGuard` و`@Roles('manager', 'owner')` مع فحص التوقيع الثنائي للملفات (`Magic Bytes: JPEG / PNG / WebP`) وحد الحجم الأقصى (`2 MiB`)، دون منح الواجهة الأمامية أي صلاحية كتابة مباشرة على Storage ودون كشف `SUPABASE_SECRET_KEY`.

لتفعيل رفع الملفات السحابية المباشر في لوحة تحكم مشروع Supabase (`Storage -> New Bucket`):
1. **اسم الحاوية (Bucket Name):** `menu-assets` (أو اضبط المتغير الاختياري `SUPABASE_MENU_IMAGES_BUCKET` في `backend/.env`).
2. **نوع القراءة:** `Public bucket = true` (لعرض روابط صور الأطباق العامة في `menu_items.image_url`).
3. **القيود الموصى بها للحاوية:**
   - `File size limit`: `2MB`
   - `Allowed MIME types`: `image/jpeg, image/png, image/webp`
4. **سياسات الكتابة والحذف (`storage.objects`):** لا حاجة لإضافة أي سياسة `INSERT/UPDATE/DELETE` لدورَي `anon` أو `authenticated`، لأن الخادم الخلفي وحده يملك حق الكتابة والحذف عبر عميل `SUPABASE_SECRET_KEY` بعد التحقق الصارم من صلاحية المدير أو المالك.
