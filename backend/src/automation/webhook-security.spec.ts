import { describe, expect, it } from 'vitest';
import {
  buildSignedWebhookHeaders,
  computeWebhookSignature,
  sanitizeAutomationPayload,
  verifyWebhookSignature,
} from './webhook-security.js';

describe('webhook-security (HMAC-SHA256 & Replay Protection)', () => {
  const secret = 'test_super_secret_webhook_key_123456';

  it('يتحقق بنجاح من توقيع HMAC صحيح ضمن نافذة الوقت المسموحة', () => {
    const rawBody = JSON.stringify({ eventType: 'inventory.low_stock', qty: 2 });
    const nowMs = 1_750_000_000_000;
    const headers = buildSignedWebhookHeaders({
      secret,
      rawBody,
      eventId: 'evt-1',
      timestampSeconds: Math.floor(nowMs / 1000) - 30,
    });

    const result = verifyWebhookSignature({
      secret,
      timestampHeader: headers['x-n8n-timestamp'],
      signatureHeader: headers['x-n8n-signature'],
      rawBody,
      replayWindowSeconds: 300,
      nowMs,
    });

    expect(result.valid).toBe(true);
  });

  it('يرفض التوقيع المزوّر أو الحمولة المعدّلة', () => {
    const rawBody = JSON.stringify({ eventType: 'payment.recorded', amount: 500 });
    const nowMs = 1_750_000_000_000;
    const headers = buildSignedWebhookHeaders({
      secret,
      rawBody,
      eventId: 'evt-2',
      timestampSeconds: Math.floor(nowMs / 1000),
    });

    const tampered = verifyWebhookSignature({
      secret,
      timestampHeader: headers['x-n8n-timestamp'],
      signatureHeader: headers['x-n8n-signature'],
      rawBody: JSON.stringify({ eventType: 'payment.recorded', amount: 99999 }),
      replayWindowSeconds: 300,
      nowMs,
    });
    expect(tampered.valid).toBe(false);
    expect(tampered.reason).toBe('INVALID_SIGNATURE');
  });

  it('يرفض الطوابع الزمنية المنتهية (Replay Attack) والمستقبلية', () => {
    const rawBody = '{}';
    const nowMs = 1_750_000_000_000;
    const expiredTs = Math.floor(nowMs / 1000) - 600;
    const expiredSig = computeWebhookSignature(secret, expiredTs, rawBody);

    const expiredRes = verifyWebhookSignature({
      secret,
      timestampHeader: String(expiredTs),
      signatureHeader: expiredSig,
      rawBody,
      replayWindowSeconds: 300,
      nowMs,
    });
    expect(expiredRes.valid).toBe(false);
    expect(expiredRes.reason).toBe('EXPIRED_TIMESTAMP');

    const futureTs = Math.floor(nowMs / 1000) + 120;
    const futureSig = computeWebhookSignature(secret, futureTs, rawBody);
    const futureRes = verifyWebhookSignature({
      secret,
      timestampHeader: String(futureTs),
      signatureHeader: futureSig,
      rawBody,
      replayWindowSeconds: 300,
      nowMs,
    });
    expect(futureRes.valid).toBe(false);
    expect(futureRes.reason).toBe('FUTURE_TIMESTAMP');
  });

  it('ينقّي الحمولة من الأسرار والبيانات الشخصية الحساسة قبل الإرسال إلى n8n', () => {
    const clean = sanitizeAutomationPayload({
      orderNumber: 'ORD-2026-001',
      customerEmail: 'secret@example.com',
      phone: '+96399999999',
      geminiApiKey: 'AIzaSecret',
      nested: {
        password: '123',
        database_url: 'postgres://...',
        totalAmount: 150,
      },
    });

    expect(clean.orderNumber).toBe('ORD-2026-001');
    expect(clean).not.toHaveProperty('customerEmail');
    expect(clean).not.toHaveProperty('phone');
    expect(clean).not.toHaveProperty('geminiApiKey');
    expect(clean.nested).toEqual({ totalAmount: 150 });
  });
});
