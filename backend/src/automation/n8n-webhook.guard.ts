import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { AppConfig } from '../config/configuration.js';
import {
  N8N_SIGNATURE_HEADER,
  N8N_TIMESTAMP_HEADER,
  verifyWebhookSignature,
} from './webhook-security.js';

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

@Injectable()
export class N8nWebhookGuard implements CanActivate {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequestWithRawBody>();
    const secret = this.config.get('n8n.webhookSecret', { infer: true });
    const replayWindowSeconds = this.config.get(
      'n8n.webhookReplayWindowSeconds',
      { infer: true },
    );

    const timestampHeader = req.header(N8N_TIMESTAMP_HEADER);
    const signatureHeader = req.header(N8N_SIGNATURE_HEADER);

    let rawBody = '';
    if (req.rawBody && Buffer.isBuffer(req.rawBody)) {
      rawBody = req.rawBody.toString('utf8');
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      rawBody = req.originalUrl || req.url || '';
    } else if (req.body && Object.keys(req.body as object).length > 0) {
      rawBody = JSON.stringify(req.body);
    }

    // لطلبات GET التي لا تملك جسماً، نسمح بتوقيع سلسلة فارغة أو المسار الكامل بشكل صريح
    let result = verifyWebhookSignature({
      secret,
      timestampHeader,
      signatureHeader,
      rawBody,
      replayWindowSeconds,
    });

    if (!result.valid && (req.method === 'GET' || req.method === 'HEAD')) {
      result = verifyWebhookSignature({
        secret,
        timestampHeader,
        signatureHeader,
        rawBody: '',
        replayWindowSeconds,
      });
    }

    if (!result.valid) {
      const errorCode =
        result.reason === 'SECRET_NOT_CONFIGURED'
          ? 'N8N_WEBHOOK_SECRET_NOT_CONFIGURED'
          : result.reason === 'EXPIRED_TIMESTAMP' ||
              result.reason === 'FUTURE_TIMESTAMP'
            ? 'WEBHOOK_TIMESTAMP_EXPIRED'
            : 'WEBHOOK_INVALID_SIGNATURE';

      throw new UnauthorizedException({
        statusCode: 401,
        errorCode,
        message:
          result.reason === 'SECRET_NOT_CONFIGURED'
            ? 'سر التحقق من Webhooks غير مضبوط على الخادم (N8N_WEBHOOK_SECRET)'
            : result.reason === 'EXPIRED_TIMESTAMP'
              ? 'انتهت صلاحية الطابع الزمني لطلب الـ Webhook (حماية Replay)'
              : 'فشل التحقق من توقيع HMAC لطلب الـ Webhook',
      });
    }

    return true;
  }
}
