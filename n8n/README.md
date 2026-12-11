# n8n Community Edition (Self-hosted)

n8n هو **منسّق الأتمتة (Orchestrator)** في المشروع. القاعدة المعمارية: n8n لا يكتب مباشرة في جداول
قاعدة البيانات الحرجة، بل يتواصل مع الـ Backend عبر Internal APIs مؤمّنة (`/internal/n8n/*`).

## التشغيل
```powershell
docker compose up -d
```
افتح http://localhost:5678 — عند أول تشغيل ستُنشئ حساب المالك (Owner) يدوياً. هذا الحساب محلي ولا يُخزَّن في Git.

## فحص الصحة
http://localhost:5678/healthz

## المتغيرات المتاحة داخل n8n
- `BACKEND_INTERNAL_URL` — عنوان الـ Backend (افتراضياً `http://host.docker.internal:3000`).
- `N8N_WEBHOOK_SECRET` — السر المشترك لتوقيع HMAC.
يمكن قراءتها في العقد عبر `{{$env.BACKEND_INTERNAL_URL}}`.

## المجلدات
- `workflows/` — ملفات JSON المُصدَّرة للـ Workflows التسعة (تُبنى في مرحلة لاحقة، لا توجد Workflows الآن).
- `credentials/` — **لا تُخزّن هنا أي بيانات اعتماد**.
