# نظام إدارة المطاعم الذكي القائم على AI Workflow

**Smart Restaurant Management System Based on AI Workflow**

مستودع موحّد (**Monorepo**) لنظام إدارة مطاعم ذكي يجمع بين واجهة تفاعلية حديثة (**React + TypeScript + Vite**)، وخادم معياري (**NestJS + TypeScript**)، وقاعدة بيانات علائقية وبث لحظي (**PostgreSQL عبر Supabase**)، ومحرك أتمتة تدفقات العمل (**n8n Community Edition**)، وطبقة ذكاء اصطناعي هجينة (**Google Gemini API** + التحليل الإحصائي الحتمي).

> **الحالة الحالية:** اكتمال جميع المراحل الثماني + تدقيق المطابقة الأكاديمية الشامل وإغلاق الفجوات الوظيفية وإعادة التصميم التجارية للواجهات (**Post-Phase 8 Complete & Verified**) — قاعدة بيانات Supabase السحابية (**27 جدولاً** مع **27/27 RLS** و**61 سياسة** دون أي تعديل DDL)، المصادقة والأدوار الستة، القائمة والوصفات BOM، المخزون الذري، الطلبات وSmart KDS الحي، الحجوزات وأتمتة No-Show والانتظار، الفوترة وفواتير PDF العربية، **توصيات الطعام المخصصة للزبائن (`RecommendationsModule`)، التقييمات وتحليل المشاعر (`ReviewsModule`)، الجدولة الذكية للموظفين (`SmartSchedulerEngine`)**، مركز الإشعارات مع تذكير الساعة وإعادة المحاولة، أتمتة `n8n`، المساعد الذكي `Gemini AI`، التحليلات والتنبؤ و10 تقارير إدارية، وإعادة تصميم UI/UX كاملة بهوية Deep Forest Green / Warm Cream / Soft Gold، مع اجتياز كامل الاختبارات (`129/129` وحدات و`42/42` E2E وتزامن حي وعزل RLS وقياس `NFR-01 <= 3s`). راجع [PROJECT_STATUS.md](./PROJECT_STATUS.md)، [TASKS.md](./TASKS.md)، [docs/PDF_REQUIREMENTS_TRACEABILITY.md](./docs/PDF_REQUIREMENTS_TRACEABILITY.md)، [docs/UI_UX_DESIGN_SYSTEM.md](./docs/UI_UX_DESIGN_SYSTEM.md)، و[docs/FINAL_ACCEPTANCE_REPORT.md](./docs/FINAL_ACCEPTANCE_REPORT.md).

---

## 1. المتطلبات المسبقة (Prerequisites)

تأكد من تثبيت الأدوات التالية على جهاز التطوير:

| الأداة | الإصدار المطلوب | أمر التحقق |
|---|---|---|
| **Node.js** | `>= 20.x` (مُختبر على `v22.20.0`) | `node -v` |
| **npm** | `>= 10.x` (يُفضّل `11+` لتفادي خطأ Arborist في Windows) | `npm -v` |
| **Docker Desktop** | أحدث إصدار مستقر مع **Docker Compose v2+** | `docker --version` و `docker compose version` |
| **Git** | `>= 2.40` | `git --version` |

---

## 2. هيكل المستودع (Monorepo Structure)

```text
Smart_Restaurant_AI/
├── frontend/                 # الواجهة الأمامية (React 19 + TypeScript + Vite 8 — المنفذ 5173)
│   ├── public/health.json    # نقطة فحص صحة الواجهة الساكنة
│   ├── src/
│   │   ├── components/       # شريط التنقل الذكي، أشرطة التنقل الفرعية، وحارس المسارات المحمية (ProtectedRoute)
│   │   ├── config/           # قراءة متغيرات البيئة العامة (VITE_*) مع حارس منع تسريب الأسرار
│   │   ├── context/          # إدارة الجلسة والمصادقة والتجديد الاستباقي للتوكن (AuthProvider)
│   │   ├── hooks/            # خطافات البث اللحظي المحصّنة (useOrdersRealtime, useDomainRealtime) مع إعادة الاتصال
│   │   ├── lib/              # عميل Supabase للمتصفح والتقاط رموز استعادة كلمة المرور
│   │   ├── pages/            # واجهات المصادقة، القائمة، المخزون، الطلبات وKDS، الطاولات وFloor Plan، الحجوزات، قائمة الانتظار، الفوترة والمدفوعات والتقارير (RTL)
│   │   ├── router/           # موجه مسارات SPA خفيف ومكتوب بـ TypeScript
│   │   └── services/         # عميل HTTP (JSON + Blob) مع Single-Flight Refresh وخدمات جميع الوحدات
│   └── .env.example          # قالب متغيرات الواجهة
├── backend/                  # الخادم الخلفي (NestJS 12 + TypeScript — المنفذ 3000، البادئة /api/v1)
│   ├── src/
│   │   ├── ai/               # المساعد الذكي عبر Google Gemini (@google/genai)، أدوات التحليل للقراءة فقط، وحماية Prompt Injection
│   │   ├── analytics/        # التحليلات الحقيقية (مبيعات، مخزون، قائمة/BOM، حجوزات، فوترة) ومحرك التنبؤ الإحصائي
│   │   ├── auth/             # تكامل Supabase Auth، حارسا JWT وRBAC، القفل المؤقت، واستعادة كلمة المرور
│   │   ├── automation/       # محرك أتمتة n8n، توقيع HMAC-SHA256، حماية Replay، Idempotency، ونقاط /internal/n8n/*
│   │   ├── billing/          # الفواتير بـ Snapshot ثابت، الأرقام المتسلسلة، الحاسبة المالية الدقيقة، المدفوعات الذرية، الاسترجاعات، الإلغاء، ومولّد PDF العربي (RTL)
│   │   ├── common/           # أنبوب التحقق الصارم JoiValidationPipe، مساعد توقيت المطعم (timezone.helper)، وناشر البث اللحظي (OperationsRealtimeModule)
│   │   ├── config/           # إعدادات النظام (المطعم، التوقيت، الحجوزات، الفوترة، n8n، Gemini، الجدولة) والتحقق عبر Joi
│   │   ├── database/         # بنية الاتصال المزدوجة (pg Pool المتوافق مع Transaction Pooler + Supabase)
│   │   ├── health/           # نقاط فحص الحياة والجاهزية العامة (/health و /health/ready)
│   │   ├── inventory/        # إدارة المخزون الذرية، تحويل الوحدات، الجرد، الدفتر، التنبيهات، المورّدون، وتقييم المخزون
│   │   ├── menu/             # إدارة الفئات، الأصناف، المكونات، الوصفات وحساب التكلفة/الهامش الحتمي، وصور Storage
│   │   ├── notifications/    # مركز الإشعارات الدائم، التفضيلات، منع التكرار، تذكير 60د، إعادة المحاولة، والبث اللحظي
│   │   ├── orders/           # إدارة الطلبات، معاينة السلة بالبدائل وطاقة المطبخ، التكامل الذري مع المخزون، Smart KDS، والبث اللحظي
│   │   ├── recommendations/  # توصيات الطعام المخصصة للزبائن (شخصي + Cold-Start + BOM + بدائل + تفاعلات)
│   │   ├── reports/          # التقارير الإدارية الـ 10 ومولّدات التصدير (Arabic RTL PDF + Excel XLSX + CSV)
│   │   ├── reservations/     # إدارة الحجوزات، آلة الحالة، أقرب وقت شاغر، منع التضارب بـ GiST والأقفال، وأتمتة No-Show
│   │   ├── reviews/          # تقييم الأصناف والخدمة (1-5)، تحليل المشاعر العربي/الإنجليزي، وتنبيه ومتابعة المدير
│   │   ├── staff/            # إدارة الموظفين، التوفر، مولّد الجدولة الذكية (SmartSchedulerEngine)، منع التداخل بـ GiST، والتبديل
│   │   ├── tables/           # إدارة الطاولات، خريطة المطعم Floor Plan، وحساب التوفر الزمني
│   │   ├── users/            # إدارة الملفات الشخصية، الموظفين، حالات الحساب، والأدوار الستة
│   │   └── waitlist/         # قائمة الانتظار، تقدير وقت الانتظار الشفاف، الأولوية المدققة، وتخصيص الطاولات الذري
│   ├── test/                 # اختبارات التكامل الشاملة والتزامن الحي واختبارات عزل RLS الحية (Vitest + Supertest)
│   └── .env.example          # قالب متغيرات الخادم
├── supabase/                 # إعدادات وترحيلات قاعدة البيانات (PostgreSQL 16 / Supabase — 27 جدولاً)
│   ├── migrations/           # 5 ملفات ترحيل SQL مرتبة (الأنواع، الجداول الـ 27، الفهارس، الدوال الذرية، RLS)
│   ├── seed/                 # بيانات محاكاة اصطناعية لمدة 65 يوماً (01_synthetic_60day_restaurant_seed.sql)
│   └── README.md             # دليل ربط وترحيل Supabase السحابي أو المحلي
├── n8n/                      # محرك أتمتة سير العمل (n8n Community Edition — المنفذ 5678)
│   ├── workflows/            # 6 ملفات JSON جاهزة للاستيراد (01..06) خالية من الأسرار
│   ├── credentials/          # تنبيه أمني (يُمنع تخزين الأسرار في Git)
│   └── README.md             # دليل تشغيل وإعداد n8n
├── docker/
│   └── postgres/init/        # سكربت تهيئة قاعدة بيانات n8n الداخلية تلقائياً (LF)
├── docs/                     # التوصيف الجامعي، تصميم قاعدة البيانات، FINAL_ERD، وتوثيق المرحلة الثامنة ومقترح الترحيل الاختياري
├── docker-compose.yml        # تشغيل PostgreSQL 16 + n8n محلياً
├── .env.example              # قالب متغيرات Docker Compose في الجذر
├── PROJECT_STATUS.md         # حالة المشروع ونتائج الاختبارات الفعلية
└── TASKS.md                  # خطة المهام المرحلية
```

---

## 3. خطوات الإعداد والتشغيل السريع (Quick Start)

### الخطوة 1: نسخ ملفات البيئة (`.env`)

في **Windows PowerShell** من جذر المشروع:

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

عدّل القيم داخل `.env` في الجذر عند الحاجة (خصيصاً `POSTGRES_PASSWORD` و`N8N_ENCRYPTION_KEY` و`N8N_WEBHOOK_SECRET`).
لربط الخادم بقاعدة PostgreSQL المحلية الخاصة بـ Docker، اضبط في `backend/.env`:

```env
DATABASE_URL=postgresql://restaurant:change_me@localhost:5432/restaurant
```

*(أو ضع رابط اتصال مشروع **Supabase** السحابي ومفاتيحه كما هو مشروح في [supabase/README.md](./supabase/README.md)).*

كما يمكن تخصيص إعدادات المرحلة السابعة في `backend/.env` دون تعديل الكود:
- هوية وتوقيت المطعم: `RESTAURANT_NAME_AR`, `RESTAURANT_NAME_EN`, `RESTAURANT_ADDRESS_AR`, `RESTAURANT_PHONE`, `RESTAURANT_TAX_NUMBER`, `RESTAURANT_TIMEZONE` (افتراضياً `Asia/Damascus`).
- سياسات الحجوزات والانتظار: `RESERVATION_DEFAULT_DURATION_MINUTES`, `RESERVATION_DEFAULT_GRACE_MINUTES`, `WAITLIST_DEFAULT_TURN_MINUTES`, `WAITLIST_DEFAULT_EXPIRY_MINUTES`.
- سياسات الفوترة والضرائب والعملة: `BILLING_CURRENCY_CODE`, `BILLING_CURRENCY_PRECISION`, `BILLING_TAX_RATE_PCT`, `BILLING_PRICES_INCLUDE_TAX`, `BILLING_ROUNDING_POLICY`, `BILLING_MAX_DISCOUNT_PCT`, `BILLING_ENABLED_PAYMENT_METHODS`.

---

### الخطوة 2: تثبيت الحزم البرمجية

من جذر المستودع (يدير `frontend` و`backend` معاً عبر **npm workspaces**):

```powershell
npm install
```

> **ملاحظة لمستخدمي Windows مع npm 10.9.x:** إذا ظهر خطأ `Cannot read properties of null (reading 'edgesOut')` أثناء التثبيت الأول بدون `package-lock.json`، شغّل `npx -y npm@latest install` أو حدّث npm عالمياً عبر `npm install -g npm@latest`.

---

### الخطوة 3: تشغيل خدمات البنية التحتية (PostgreSQL + n8n) عبر Docker

تأكد أولاً من تشغيل برنامج **Docker Desktop** وانتظار جاهزية المحرك، ثم نفّذ:

```powershell
npm run docker:up
# يكافئ: docker compose up -d
```

للتحقق من حالة الحاويات وسجلاتها:

```powershell
docker compose ps
npm run docker:logs
```

- عند أول زيارة لـ **n8n** على الرابط http://localhost:5678 سيُطلب منك إنشاء حساب المالك المحلي (**Owner Account**).

---

### الخطوة 4: تشغيل الخادم الخلفي (Backend — NestJS)

في نافذة طرفية أولى من جذر المشروع:

```powershell
npm run dev:backend
```

يعمل الخادم على: http://localhost:3000/api/v1/health

---

### الخطوة 5: تشغيل الواجهة الأمامية (Frontend — React + Vite)

في نافذة طرفية ثانية من جذر المشروع:

```powershell
npm run dev:frontend
```

افتح المتصفح على: http://localhost:5173

---

## 4. واجهات ومسارات المرحلة السابعة (Phase 7 — API & UI Reference)

### 4.1 مسارات الواجهة البرمجية (`/api/v1`)

| الوحدة | نقاط النهاية الأساسية | الصلاحيات (RBAC) |
|---|---|---|
| **الطاولات وخريطة المطعم (`/tables`)** | `GET /tables`, `GET /tables/availability`, `GET /tables/:id`, `POST /tables`, `PATCH /tables/:id`, `PATCH /tables/:id/status`, `POST /tables/:id/deactivate`, `PATCH /tables/floor-plan` | القراءة والتوفر: `customer`, `receptionist`, `manager`, `owner` — تغيير الحالة: `receptionist`, `manager`, `owner` — الإنشاء والتعديل والتعطيل وخريطة المطعم: `manager`, `owner` |
| **الحجوزات (`/reservations`)** | `GET /reservations`, `GET /reservations/calendar`, `GET /reservations/availability`, `GET /reservations/summary`, `POST /reservations`, `GET /reservations/:id`, `PATCH /reservations/:id`, `POST /:id/confirm`, `POST /:id/assign-table`, `POST /:id/seat`, `POST /:id/complete`, `POST /:id/cancel`, `POST /:id/no-show` | الزبون: حجوزاته الخاصة فقط (إنشاء/عرض/تعديل/إلغاء) — `receptionist`, `manager`, `owner`: الإدارة الكاملة — `kitchen_staff` و`inventory_officer`: ممنوع (`403`) |
| **قائمة الانتظار (`/waitlist`)** | `GET /waitlist`, `GET /waitlist/summary`, `GET /waitlist/candidates/:tableId`, `POST /waitlist`, `GET /waitlist/:id`, `PATCH /waitlist/:id`, `POST /:id/notify`, `POST /:id/assign-table`, `POST /:id/seat`, `POST /:id/cancel`, `POST /:id/no-show` | الزبون: سجلاته الخاصة فقط — `receptionist`, `manager`, `owner`: الإدارة والتخصيص — تعديل الأولوية (`priorityLevel`): `manager`, `owner` فقط مع سبب تدقيق |
| **الفواتير والتقارير (`/billing`)** | `GET /billing/settings`, `GET /billing/summary`, `GET /billing/reports`, `GET /billing/eligible-orders`, `POST /billing/invoices`, `GET /billing/invoices`, `GET /billing/invoices/by-order/:orderId`, `GET /billing/invoices/:id`, `GET /billing/invoices/:id/pdf`, `POST /billing/invoices/:id/void` | الزبون: فواتيره الخاصة وPDF الخاص بها فقط — `receptionist`, `manager`, `owner`: الإصدار والعرض والتقارير — إلغاء الفاتورة (`void`): `manager`, `owner` فقط |
| **المدفوعات والاسترجاع (`/payments`)** | `POST /payments`, `GET /payments`, `GET /payments/:id`, `GET /payments/invoice/:invoiceId/balance`, `POST /payments/:id/refund` | الزبون: مدفوعات فواتيره فقط — `receptionist`, `manager`, `owner`: تسجيل المدفوعات — الاسترجاع المالي (`refund`): `manager`, `owner` فقط |

### 4.2 مسارات الواجهة الأمامية العربية (RTL)
- **المرحلة 7:** `/tables`، `/reservations`، `/reservations/calendar`، `/reservations/new`، `/reservations/:reservationId`، `/reservations/:reservationId/edit`، `/waitlist`، `/billing`، `/billing/new`، `/billing/invoices/:invoiceId`، `/billing/payments`، `/billing/reports`.
- **المرحلة 8:** `/notifications` (مركز الإشعارات الدائم والتفضيلات)، `/automation` (محرك أتمتة n8n وسجلات التنفيذ)، `/ai-assistant` (مساعد المطعم الذكي بـ Gemini)، `/analytics` (لوحة التحليلات والتنبؤ الإحصائي)، `/staff` و`/staff/swaps` (إدارة الموظفين وجداول وتقويم الورديات والتبديلات)، `/staff/my-schedule` (جدول ورديات الموظف)، `/reports` (التقارير الإدارية العشرة وتصدير PDF/XLSX/CSV).

### 4.3 مسارات الواجهة البرمجية للمرحلة الثامنة (`/api/v1`)

| الوحدة | نقاط النهاية الأساسية | الصلاحيات (RBAC) |
|---|---|---|
| **مركز الإشعارات (`/notifications`)** | `GET /notifications`, `GET /notifications/unread-count`, `GET /notifications/preferences`, `PATCH /notifications/preferences`, `GET /notifications/:id`, `PATCH /notifications/:id/read`, `POST /notifications/mark-all-read`, `POST /notifications/dispatch` | جميع الأدوار لإشعاراتهم وتفضيلاتهم فقط — `POST /dispatch`: `manager`, `owner` |
| **أتمتة n8n (`/automation` & `/internal/n8n`)** | `GET /automation/status`, `GET /automation/logs`, `POST /automation/events/:logId/retry`, `POST /automation/triggers/run-check` + نقاط HMAC الداخلية `POST /internal/n8n/actions/notify`, `GET /queries/due-reservation-reminders`, `POST /actions/mark-reservation-reminded`, `GET /queries/delayed-orders`, `GET /queries/daily-summary`, `GET /queries/waitlist-next`, `POST /executions/report` | لوحة الأتمتة: `manager`, `owner` — النقاط الداخلية: توقيع **HMAC-SHA256** + حماية Replay فقط |
| **المساعد الذكي (`/ai`)** | `GET /ai/status`, `POST /ai/chat`, `GET /ai/history`, `POST /ai/sessions/:sessionId/clear` | `manager`, `owner` فقط (أدوات قراءة فقط) |
| **التحليلات والتنبؤ (`/analytics`)** | `GET /analytics/overview`, `GET /analytics/sales`, `GET /analytics/inventory`, `GET /analytics/menu-performance`, `GET /analytics/reservations`, `GET /analytics/billing`, `GET /analytics/forecasts/demand`, `GET /analytics/forecasts/ingredients` | `manager`, `owner` (و`inventory_officer` لتحليلات وتوقعات المخزون و`receptionist` لتحليلات الحجوزات) |
| **جدولة الموظفين (`/staff`)** | `GET /staff/my-schedule`, `GET /staff/peers`, `GET/POST/PATCH /staff/employees`, `GET/PUT /staff/employees/:id/availability`, `GET/POST /staff/templates`, `GET/POST /staff/schedules`, `POST /staff/schedules/:id/publish`, `GET/POST/PATCH /staff/shifts`, `POST /staff/shifts/:id/cancel`, `GET/POST /staff/swaps`, `POST /staff/swaps/:id/peer-response`, `POST /staff/swaps/:id/manager-decision`, `POST /staff/swaps/:id/cancel` | الإدارة والجدولة والاعتماد: `manager`, `owner` — `my-schedule` والتوفر والتبديل: جميع الموظفين (معزول لكل موظف) |
| **التقارير والتصدير (`/reports`)** | `GET /reports/catalog`, `GET /reports/history`, `GET /reports/:reportKind`, `GET /reports/:reportKind/export?format=pdf\|xlsx\|csv` | `manager`, `owner` للجميع — `inventory_officer` لتقارير المخزون والهدر والتنبؤ فقط |

---

## 5. جدول المنافذ ونقاط فحص الصحة (Health-Check Endpoints)

| الخدمة | الرابط | الوظيفة المتوقعة |
|---|---|---|
| **الواجهة الأمامية (UI)** | http://localhost:5173 | واجهة React العربية (RTL) للنظام بالكامل |
| **صحة الواجهة (Static Health)** | http://localhost:5173/health.json | يعيد `{"status":"ok","service":"frontend"}` |
| **حياة الخادم (Liveness)** | http://localhost:3000/api/v1/health | يعيد `200 OK` مع وقت التشغيل والإصدار |
| **جاهزية الخادم (Readiness)** | http://localhost:3000/api/v1/health/ready | يفحص اتصال PostgreSQL و`n8n /healthz` (`up` / `down` / `not_configured`) |
| **محرك الأتمتة (n8n UI)** | http://localhost:5678 | واجهة تصميم ومراقبة تدفقات العمل |
| **صحة n8n** | http://localhost:5678/healthz | نقطة فحص جاهزية حاوية n8n |

---

## 6. أوامر البناء والفحص والاختبار

من جذر المشروع:

```powershell
# بناء الخادم والواجهة للإنتاج
npm run build

# التدقيق اللغوي والبرمجي (Linter) للواجهة والخادم
npm run lint

# اختبارات الوحدات للخادم (Vitest)
npm test

# اختبارات التكامل والتزامن وعزل RLS الشاملة للخادم (E2E - Vitest & Supertest)
npm run test:e2e

# إيقاف حاويات Docker (مع الحفاظ على البيانات المخزنة في Volumes)
npm run docker:down
```

---

## 7. ضوابط الأمان والمعمارية

1. **حظر رفع الأسرار:** جميع ملفات `.env` و`.env.*` مستثناة عبر `.gitignore`؛ يُسمح فقط بقوالب `.env.example` الخالية من أي مفاتيح حقيقية.
2. **عزل الصلاحيات:** مفتاح `SUPABASE_SECRET_KEY` (أو `SUPABASE_SERVICE_ROLE_KEY` سابقاً) و`DATABASE_URL` و`GEMINI_API_KEY` و`N8N_WEBHOOK_SECRET` تُحفظ في البيئة الخلفية (`backend/.env`) فقط، بينما لا تتلقى الواجهة الأمامية (`frontend/.env`) سوى `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY`.
3. **مركزية قواعد العمل وسلامة السجلات المالية:** الخادم الخلفي (`backend/`) وقاعدة PostgreSQL هما مصدر الحقيقة الوحيد؛ الحسابات المالية تنفذ بدقة خادمية، و`invoices` و`payments` محمية بـ `REVOKE DELETE` في PostgreSQL لمنع أي حذف صامت للسجلات المالية التاريخية.

---

## 8. استكشاف الأخطاء الشائعة (Troubleshooting)

- **رسالة `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`:** تعني أن تطبيق **Docker Desktop** غير مُشغّل حالياً على النظام. شغّل Docker Desktop وانتظر حتى تتحول حالته إلى *Engine running* ثم أعد تشغيل `npm run docker:up`.
- **حالة قاعدة البيانات `not_configured` في `/api/v1/health/ready`:** تعني أن المتغير `DATABASE_URL` فارغ في `backend/.env`. هذا سلوك مقصود في المرحلة التأسيسية حتى لا ينهار الخادم قبل ربط قاعدة البيانات.
- **تعارض المنفذ `5173` أو `3000` أو `5678`:** تأكد من عدم وجود عملية سابقة تشغل المنفذ (`Get-NetTCPConnection -LocalPort 3000,5173,5678`) أو عدّل المنفذ في ملف `.env`.
