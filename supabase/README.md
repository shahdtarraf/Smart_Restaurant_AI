# Supabase — بنية قاعدة البيانات

يعتمد المشروع على **PostgreSQL عبر Supabase**. في هذه المرحلة (Phase 1) نُجهّز بنية الاتصال فقط؛
مخطط الجداول (21 جدولاً)، سياسات RLS، ودالة `create_order_atomic` ستُضاف كملفات Migration في المراحل القادمة.

## الخيارات المتاحة

### الخيار 1: مشروع Supabase سحابي (موصى به)
1. أنشئ مشروعاً مجانياً في https://supabase.com
2. من **Project Settings → API** انسخ: `Project URL`، `anon key`، `service_role key`.
3. من **Project Settings → Database → Connection string** انسخ سلسلة الاتصال (يُفضّل Session pooler).
4. ضعها في `backend/.env` (انظر `backend/.env.example`) وضع `URL` و`anon key` فقط في `frontend/.env`.

### الخيار 2: Supabase CLI محلياً
```powershell
npm i -g supabase   # أو استخدم npx supabase
supabase init       # من داخل مجلد المشروع (ينشئ supabase/config.toml)
supabase start      # يتطلب Docker
```
بعد التشغيل يعرض الأمر القيم المحلية (`API URL`, `DB URL`, `anon key`, `service_role key`).

### الخيار 3: PostgreSQL المحلي من Docker Compose
قاعدة `restaurant` متاحة عبر `docker compose up -d` على المنفذ 5432 لأغراض التطوير السريع:
`postgresql://restaurant:<كلمة_المرور>@localhost:5432/restaurant`

## تحذيرات أمنية
- `SUPABASE_SERVICE_ROLE_KEY` **سر خاص بالـ Backend فقط** ولا يجوز وضعه في `frontend/` أبداً.
- لا ترفع أي ملف `.env` إلى Git.

## هيكل المجلد
- `migrations/` — ملفات SQL مرتّبة زمنياً (تُضاف في Phase 2).
- `seed/` — بيانات تجريبية موثّقة كبيانات محاكاة (تُضاف لاحقاً).
