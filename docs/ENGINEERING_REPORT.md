# البنية المعمارية — ملخص القرارات

> المرجع الكامل: التقرير الهندسي الشامل (المرحلة 0 من المحادثة) + ملف الـ PDF في هذا المجلد.
> هذا الملف يلخّص **القرارات المعمارية الملزمة** فقط ولا يكرّر التحليل.

## المكوّنات والمنافذ

| المكوّن | التقنية | المنفذ | التشغيل في التطوير |
|---|---|---|---|
| الواجهة | React + TypeScript + Vite | 5173 | `npm run dev:frontend` |
| الخادم | NestJS + TypeScript (بادئة `/api/v1`) | 3000 | `npm run dev:backend` |
| قاعدة التطبيق | PostgreSQL عبر Supabase (أو Postgres المحلي من Docker) | 5432 | Docker / Supabase |
| محرك الأتمتة | n8n Community (Self-hosted) | 5678 | `docker compose up -d` |
| الذكاء الاصطناعي | Google Gemini API (لاحقاً) | — | عبر Backend / n8n |

## قواعد معمارية ملزمة
1. **Backend هو مالك قواعد العمل الحساسة** (خصم المخزون، الطلبات، الدفع) عبر معاملات ذرية (`ACID`).
2. **n8n منسّق (Orchestrator) فقط**: لا يكتب مباشرة في الجداول الحرجة، بل عبر `Internal APIs` محمية في `/internal/n8n/*`.
3. **الذكاء الاصطناعي هجين**: طبقة إحصائية حتمية (SQL/Node) + Gemini بمخرجات JSON Schema مع Fallback؛ لا ادعاء بنموذج مدرّب دون بيانات وتقييم.
4. **الأحداث الفورية = Webhooks**، والمؤقتات (Cron) للأحداث الزمنية فقط.
5. **البث اللحظي** عبر Supabase Realtime (شاشة المطبخ، تتبع الطلب، الإشعارات).
6. **مفتاح `service_role` للـ Backend فقط**، ولا أسرار في Git.

## استراتيجية قاعدة البيانات
- بيانات التطبيق: Supabase PostgreSQL (سحابي أو CLI محلي). الاتصال من الـ Backend عبر `@supabase/supabase-js` (service-role) و`pg` Pool (للمعاملات/RPC).
- Docker Compose يوفّر Postgres محلياً: قاعدة `restaurant` (تطوير) وقاعدة `n8n` (داخلية لـ n8n).
- الاتصال اختياري عند الإقلاع: غياب الإعدادات يظهر كـ `not_configured` في `/api/v1/health/ready` ولا يوقف الخادم.

## نقاط الفحص (Health)
- Frontend: `GET http://localhost:5173/health.json`
- Backend (حياة): `GET http://localhost:3000/api/v1/health`
- Backend (جاهزية: قاعدة البيانات + n8n): `GET http://localhost:3000/api/v1/health/ready`
- n8n: `GET http://localhost:5678/healthz`

## خارج نطاق المرحلة 1
المصادقة، القائمة، المخزون، الطلبات، اللوحات، Workflows الـ 9، تكامل Gemini، ومخطط قاعدة البيانات (21 جدولاً).
