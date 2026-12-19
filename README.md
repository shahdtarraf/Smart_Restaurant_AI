# نظام إدارة المطاعم الذكي القائم على AI Workflow

**Smart Restaurant Management System Based on AI Workflow**

مستودع موحّد (**Monorepo**) لنظام إدارة مطاعم ذكي يجمع بين واجهة تفاعلية حديثة (**React + TypeScript + Vite**)، وخادم معياري (**NestJS + TypeScript**)، وقاعدة بيانات علائقية وبث لحظي (**PostgreSQL عبر Supabase**)، ومحرك أتمتة تدفقات العمل (**n8n Community Edition**)، وطبقة ذكاء اصطناعي هجينة (**Google Gemini API** + التحليل الإحصائي الحتمي).

> **الحالة الحالية:** اكتمال المراحل 1 و2 و3 و4 و5 و6 بنجاح — البنية التحتية، ونشر قاعدة البيانات السحابية على Supabase (**27 جدولاً** مع **27/27 RLS** و**61 سياسة**)، ووحدة **المصادقة وإدارة المستخدمين والأدوار الستة**، ووحدة **إدارة قائمة الطعام والمكونات والوصفات المعيارية (Menu & BOM)**، ووحدة **إدارة المخزون والمستودع وحركات المواد وتقييم المورّدين وتكامل الوصفات (Phase 5)**، ووحدة **إدارة الطلبات، سلة التسوق POS، التكامل الذري مع المخزون، وشاشة المطبخ الحية KDS مع البث اللحظي Realtime (Phase 6)** مع اجتياز كامل الاختبارات (`61/61` وحدات و`26/26` E2E). راجع [PROJECT_STATUS.md](./PROJECT_STATUS.md) و[TASKS.md](./TASKS.md).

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
│   │   ├── components/       # شريط التنقل الذكي وحارس المسارات المحمية (ProtectedRoute)
│   │   ├── config/           # قراءة متغيرات البيئة العامة (VITE_*) مع حارس منع تسريب الأسرار
│   │   ├── context/          # إدارة الجلسة والمصادقة والتجديد الاستباقي للتوكن (AuthProvider)
│   │   ├── hooks/            # خطاف البث اللحظي المحصّن (useOrdersRealtime) مع إعادة الاتصال ومنع التكرار
│   │   ├── lib/              # عميل Supabase للمتصفح والتقاط رموز استعادة كلمة المرور
│   │   ├── pages/            # واجهات المصادقة، القائمة والوصفات، إدارة المخزون، الطلبات POS، وشاشة المطبخ KDS (RTL)
│   │   ├── router/           # موجه مسارات SPA خفيف ومكتوب بـ TypeScript
│   │   └── services/         # عميل HTTP مع Single-Flight Refresh وخدمات المصادقة والقائمة والمخزون والطلبات وKDS
│   └── .env.example          # قالب متغيرات الواجهة
├── backend/                  # الخادم الخلفي (NestJS 12 + TypeScript — المنفذ 3000، البادئة /api/v1)
│   ├── src/
│   │   ├── auth/             # تكامل Supabase Auth، حارسا JWT وRBAC، القفل المؤقت، واستعادة كلمة المرور
│   │   ├── common/           # أنبوب التحقق الصارم JoiValidationPipe لمنع التعيين الجماعي وتصعيد الصلاحيات
│   │   ├── config/           # إعدادات النظام والتحقق من البيئة عبر Joi
│   │   ├── database/         # بنية الاتصال المزدوجة (pg Pool المتوافق مع Transaction Pooler + Supabase)
│   │   ├── health/           # نقاط فحص الحياة والجاهزية العامة (/health و /health/ready)
│   │   ├── inventory/        # إدارة المخزون الذرية، تحويل الوحدات، الجرد، الدفتر، التنبيهات، المورّدون، وتقييم المخزون
│   │   ├── menu/             # إدارة الفئات، الأصناف، المكونات، الوصفات وحساب التكلفة/الهامش الحتمي، وصور Storage
│   │   ├── orders/           # إدارة الطلبات، معاينة السلة، التكامل الذري مع المخزون، شاشة المطبخ KDS، والبث اللحظي
│   │   └── users/            # إدارة الملفات الشخصية، الموظفين، حالات الحساب، والأدوار الستة
│   ├── test/                 # اختبارات التكامل الشاملة واختبارات عزل RLS الحية (Vitest + Supertest)
│   └── .env.example          # قالب متغيرات الخادم
├── supabase/                 # إعدادات وترحيلات قاعدة البيانات (PostgreSQL 16 / Supabase — 27 جدولاً)
│   ├── migrations/           # 5 ملفات ترحيل SQL مرتبة (الأنواع، الجداول الـ 27، الفهارس، الدوال الذرية، RLS)
│   ├── seed/                 # بيانات محاكاة اصطناعية لمدة 65 يوماً (01_synthetic_60day_restaurant_seed.sql)
│   └── README.md             # دليل ربط وترحيل Supabase السحابي أو المحلي
├── n8n/                      # محرك أتمتة سير العمل (n8n Community Edition — المنفذ 5678)
│   ├── workflows/            # ملفات JSON المُصدّرة للـ Workflows (تُبنى لاحقاً)
│   ├── credentials/          # تنبيه أمني (يُمنع تخزين الأسرار في Git)
│   └── README.md             # دليل تشغيل وإعداد n8n
├── docker/
│   └── postgres/init/        # سكربت تهيئة قاعدة بيانات n8n الداخلية تلقائياً (LF)
├── docs/                     # التوصيف الجامعي (PDF)، تصميم قاعدة البيانات، FINAL_ERD، وجاهزية المرحلة 2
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
ستظهر **لوحة فحص صحة الخدمات** باللغة العربية (RTL) وتعرض حالة الواجهة الأمامية، وحالة اتصال الخادم، وحالة كلٍّ من قاعدة البيانات ومحرك n8n لحظياً.

---

## 4. جدول المنافذ ونقاط فحص الصحة (Health-Check Endpoints)

| الخدمة | الرابط | الوظيفة المتوقعة |
|---|---|---|
| **الواجهة الأمامية (UI)** | http://localhost:5173 | واجهة React لفحص حالة المنظومة |
| **صحة الواجهة (Static Health)** | http://localhost:5173/health.json | يعيد `{"status":"ok","service":"frontend"}` |
| **حياة الخادم (Liveness)** | http://localhost:3000/api/v1/health | يعيد `200 OK` مع وقت التشغيل والإصدار |
| **جاهزية الخادم (Readiness)** | http://localhost:3000/api/v1/health/ready | يفحص اتصال PostgreSQL و`n8n /healthz` (`up` / `down` / `not_configured`) |
| **محرك الأتمتة (n8n UI)** | http://localhost:5678 | واجهة تصميم ومراقبة تدفقات العمل |
| **صحة n8n** | http://localhost:5678/healthz | نقطة فحص جاهزية حاوية n8n |

---

## 5. أوامر البناء والفحص والاختبار

من جذر المشروع:

```powershell
# بناء الخادم والواجهة للإنتاج
npm run build

# التدقيق اللغوي والبرمجي (Linter) للواجهة والخادم
npm run lint

# اختبارات الوحدات للخادم (Vitest)
npm test

# اختبارات التكامل الشاملة للخادم (E2E - Vitest & Supertest)
npm run test:e2e

# إيقاف حاويات Docker (مع الحفاظ على البيانات المخزنة في Volumes)
npm run docker:down
```

---

## 6. ضوابط الأمان والمعمارية

1. **حظر رفع الأسرار:** جميع ملفات `.env` و`.env.*` مستثناة عبر `.gitignore`؛ يُسمح فقط بقوالب `.env.example` الخالية من أي مفاتيح حقيقية.
2. **عزل الصلاحيات:** مفتاح `SUPABASE_SECRET_KEY` (أو `SUPABASE_SERVICE_ROLE_KEY` سابقاً) و`DATABASE_URL` و`GEMINI_API_KEY` و`N8N_WEBHOOK_SECRET` تُحفظ في البيئة الخلفية (`backend/.env`) فقط، بينما لا تتلقى الواجهة الأمامية (`frontend/.env`) سوى `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY`.
3. **مركزية قواعد العمل:** الخادم (`backend/`) هو المالك الوحيد للعمليات الذرية على البيانات، بينما يعمل `n8n` كمنسّق أتمتة خارجي يتخاطب مع الخادم عبر واجهات مؤمّنة.

---

## 7. استكشاف الأخطاء الشائعة (Troubleshooting)

- **رسالة `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`:** تعني أن تطبيق **Docker Desktop** غير مُشغّل حالياً على النظام. شغّل Docker Desktop وانتظر حتى تتحول حالته إلى *Engine running* ثم أعد تشغيل `npm run docker:up`.
- **حالة قاعدة البيانات `not_configured` في `/api/v1/health/ready`:** تعني أن المتغير `DATABASE_URL` فارغ في `backend/.env`. هذا سلوك مقصود في المرحلة التأسيسية حتى لا ينهار الخادم قبل ربط قاعدة البيانات.
- **تعارض المنفذ `5173` أو `3000` أو `5678`:** تأكد من عدم وجود عملية سابقة تشغل المنفذ (`Get-NetTCPConnection -LocalPort 3000,5173,5678`) أو عدّل المنفذ في ملف `.env`.
