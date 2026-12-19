import { createHmac, timingSafeEqual } from 'node:crypto';

export const N8N_SIGNATURE_HEADER = 'x-n8n-signature';
export const N8N_TIMESTAMP_HEADER = 'x-n8n-timestamp';
export const N8N_EVENT_ID_HEADER = 'x-n8n-event-id';
export const N8N_EXECUTION_ID_HEADER = 'x-n8n-execution-id';

export interface SignedWebhookHeaders {
  'x-n8n-timestamp': string;
  'x-n8n-signature': string;
  'x-n8n-event-id': string;
}

export interface WebhookVerificationResult {
  valid: boolean;
  reason?:
    | 'SECRET_NOT_CONFIGURED'
    | 'MISSING_HEADERS'
    | 'INVALID_TIMESTAMP'
    | 'EXPIRED_TIMESTAMP'
    | 'FUTURE_TIMESTAMP'
    | 'INVALID_SIGNATURE';
  timestampSeconds?: number;
}

/**
 * يحسب توقيع HMAC-SHA256 للحمولة مسبوقة بالطابع الزمني لمنع إعادة الاستخدام والتعديل:
 * signature = "sha256=" + HMAC_SHA256(secret, `${timestamp}.${rawBody}`)
 */
export function computeWebhookSignature(
  secret: string,
  timestampSeconds: string | number,
  rawBody: string,
): string {
  const payloadToSign = `${String(timestampSeconds)}.${rawBody}`;
  const hex = createHmac('sha256', secret)
    .update(payloadToSign, 'utf8')
    .digest('hex');
  return `sha256=${hex}`;
}

export function buildSignedWebhookHeaders(params: {
  secret: string;
  rawBody: string;
  eventId: string;
  timestampSeconds?: number;
}): SignedWebhookHeaders {
  const ts = params.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const sig = computeWebhookSignature(params.secret, ts, params.rawBody);
  return {
    'x-n8n-timestamp': String(ts),
    'x-n8n-signature': sig,
    'x-n8n-event-id': params.eventId,
  };
}

export function verifyWebhookSignature(params: {
  secret: string | null | undefined;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: string;
  replayWindowSeconds?: number;
  nowMs?: number;
}): WebhookVerificationResult {
  if (!params.secret || params.secret.trim() === '') {
    return { valid: false, reason: 'SECRET_NOT_CONFIGURED' };
  }
  if (!params.timestampHeader || !params.signatureHeader) {
    return { valid: false, reason: 'MISSING_HEADERS' };
  }

  const tsNum = Number(params.timestampHeader.trim());
  if (!Number.isInteger(tsNum) || tsNum <= 0) {
    return { valid: false, reason: 'INVALID_TIMESTAMP' };
  }

  const nowSeconds = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const maxAge = params.replayWindowSeconds ?? 300;
  const age = nowSeconds - tsNum;

  if (age > maxAge) {
    return { valid: false, reason: 'EXPIRED_TIMESTAMP', timestampSeconds: tsNum };
  }
  if (age < -60) {
    return { valid: false, reason: 'FUTURE_TIMESTAMP', timestampSeconds: tsNum };
  }

  const expected = computeWebhookSignature(
    params.secret,
    tsNum,
    params.rawBody,
  );
  const provided = params.signatureHeader.trim();

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (
    expectedBuf.length !== providedBuf.length ||
    !timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return { valid: false, reason: 'INVALID_SIGNATURE', timestampSeconds: tsNum };
  }

  return { valid: true, timestampSeconds: tsNum };
}

/**
 * ينقي الحمولة قبل إرسالها إلى n8n لإزالة أي أسرار أو بيانات شخصية غير ضرورية.
 */
export function sanitizeAutomationPayload(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const forbiddenKeyPattern =
    /password|secret|token|apiKey|api_key|authorization|jwt|database_url|service_role|credit_card|cvv|email|phone/i;

  const sanitizeValue = (val: unknown, depth: number): unknown => {
    if (depth > 4) return '[TRUNCATED]';
    if (val === null || val === undefined) return val;
    if (Array.isArray(val)) {
      return val.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
    }
    if (typeof val === 'object') {
      const clean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (forbiddenKeyPattern.test(k)) continue;
        clean[k] = sanitizeValue(v, depth + 1);
      }
      return clean;
    }
    return val;
  };

  return sanitizeValue(input, 0) as Record<string, unknown>;
}
