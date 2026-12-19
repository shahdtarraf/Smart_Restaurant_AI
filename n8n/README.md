# n8n Community Edition (Self-hosted) — Smart Restaurant AI

`n8n` هو **منسّق الأتمتة (Orchestrator)** في المشروع. القاعدة المعمارية الصارمة: لا يتصل `n8n` بقاعدة البيانات مباشرة أبداً، ولا ينفّذ عمليات مالية أو مخزنية مباشرة، بل يتواصل حصراً مع Backend APIs المؤمّنة بتوقيع **HMAC-SHA256** والتحقق من الطابع الزمني (`/api/v1/internal/n8n/*`).

## التشغيل عبر Docker Compose

1. تأكد من تشغيل **Docker Desktop**.
2. اضبط القيم التالية في `.env` في جذر المشروع وفي `backend/.env` (بسر مشترك مطابق للطرفين):
   - `POSTGRES_PASSWORD`
   - `N8N_ENCRYPTION_KEY` (32+ حرفاً عشوائياً)
   - `N8N_WEBHOOK_SECRET` (32+ حرفاً عشوائياً — يجب أن يطابق `backend/.env`)
   - `BACKEND_INTERNAL_URL=http://host.docker.internal:3000`
3. شغّل الحاويات:
   ```powershell
   npm run docker:up
   ```
4. افتح http://localhost:5678 وأنشئ حساب المالك المحلي، ثم استورد ملفات JSON الستة من `n8n/workflows/`.

## ملفات التدفقات الجاهزة للاستيراد (`n8n/workflows/`)

| الملف | نوع التشغيل | المسار / الجدولة | الوظيفة |
|---|---|---|---|
| `01-low-stock-alert.json` | Webhook (`POST`) | `/webhook/smart-restaurant/low-stock` | التحقق من HMAC وإشعار مسؤول المخزون والمدير عند انخفاض/نفاد المخزون |
| `02-reservation-reminder.json` | Schedule | كل 15 دقيقة | جلب الحجوزات المستحقة للتذكير وتسجيل التذكير عبر Backend مع منع التكرار |
| `03-delayed-order-alert.json` | Schedule | كل 5 دقائق | رصد الطلبات المتأخرة عن SLA وإشعار المطبخ والمدير مع تهدئة 15 دقيقة |
| `04-daily-restaurant-summary.json` | Schedule | يومياً 23:30 | جلب الملخص اليومي الحقيقي للمطعم وإرساله للمدير والمالك |
| `05-payment-notification.json` | Webhook (`POST`) | `/webhook/smart-restaurant/payment-notification` | التحقق من HMAC وإشعار المخوّلين عند إصدار الفواتير أو تسجيل المدفوعات |
| `06-waitlist-notification.json` | Webhook (`POST`) | `/webhook/smart-restaurant/waitlist-notification` | التحقق من HMAC وإرسال إشعار توفر طاولة لقائمة الانتظار |

## تنبيهات الأمان والشبكة
- **ممنوع** تخزين أي مفاتيح أو كلمات مرور داخل ملفات Workflow JSON أو `n8n/credentials/`.
- عند غياب Docker أو توقف خدمة `n8n`، تبقى كافة عمليات المطعم الأساسية تعمل بصورة مستقلة تماماً مع حفظ سجل المحاولات وإمكانية إعادة الإرسال من صفحة `/automation`.
