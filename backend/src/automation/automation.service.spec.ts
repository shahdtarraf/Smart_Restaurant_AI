import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { AppConfig } from '../config/configuration.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { AutomationRepository } from './automation.repository.js';
import { AutomationService } from './automation.service.js';

function makeConfig(overrides: Record<string, unknown> = {}) {
  const map: Record<string, unknown> = {
    'automation.enabled': true,
    'automation.retryLimit': 2,
    'automation.retryDelayMs': 10,
    'n8n.baseUrl': 'http://localhost:5678',
    'n8n.webhookBaseUrl': 'http://localhost:5678/webhook',
    'n8n.webhookSecret': 'test_webhook_secret_key_12345',
    'n8n.webhookTimeoutMs': 2000,
    'restaurant.timezone': 'Asia/Damascus',
    'billing.currencyCode': 'SYP',
    'orders.kdsCriticalDelayMinutes': 5,
    ...overrides,
  };
  return {
    get: vi.fn((key: string) => map[key]),
  } as unknown as ConfigService<AppConfig, true>;
}

describe('AutomationService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('يتجاهل الأحداث المكررة (Idempotency) دون إعادة إرسالها إلى n8n', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const repo = {
      findExecutionByIdempotencyKey: vi.fn().mockResolvedValue({
        id: 'log-existing',
        inputSummary: { eventId: 'evt-old' },
      }),
      logExecution: vi.fn(),
    } as unknown as AutomationRepository;

    const service = new AutomationService(
      repo,
      {} as NotificationsService,
      { publish: vi.fn().mockResolvedValue(undefined) } as unknown as OperationsRealtimePublisher,
      makeConfig(),
    );

    const res = await service.emitDomainEvent({
      eventType: 'inventory.low_stock',
      entityType: 'ingredient',
      entityId: 'ing-1',
      idempotencyKey: 'low-stock:ing-1',
      payload: { availableQty: 1 },
    });

    expect(res.status).toBe('duplicate_ignored');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('يعيد المحاولة عند فشل مؤقت ثم ينجح ويسجل النتيجة (Retry & Recovery)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);

    const logExecution = vi.fn().mockResolvedValue({ id: 'log-1' });
    const repo = {
      findExecutionByIdempotencyKey: vi.fn().mockResolvedValue(null),
      logExecution,
    } as unknown as AutomationRepository;

    const service = new AutomationService(
      repo,
      {} as NotificationsService,
      { publish: vi.fn().mockResolvedValue(undefined) } as unknown as OperationsRealtimePublisher,
      makeConfig(),
    );

    const res = await service.emitDomainEvent({
      eventType: 'payment.recorded',
      entityType: 'payment',
      entityId: 'pay-1',
      payload: { amount: 2500 },
    });

    expect(res.status).toBe('delivered');
    expect(res.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logExecution).toHaveBeenCalledWith(
      expect.objectContaining({ succeeded: true }),
    );
  });

  it('يعزل فشل n8n أو المهلة الزمنية بالكامل ولا يرمي استثناء يعطّل العمليات الأساسية', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new Error('The operation was aborted due to timeout'));
    vi.stubGlobal('fetch', fetchMock);

    const repo = {
      findExecutionByIdempotencyKey: vi.fn().mockResolvedValue(null),
      logExecution: vi.fn().mockResolvedValue({ id: 'log-fail' }),
    } as unknown as AutomationRepository;

    const service = new AutomationService(
      repo,
      {} as NotificationsService,
      { publish: vi.fn().mockResolvedValue(undefined) } as unknown as OperationsRealtimePublisher,
      makeConfig({ 'automation.retryLimit': 1 }),
    );

    const res = await service.emitDomainEvent({
      eventType: 'order.created',
      entityType: 'order',
      entityId: 'ord-1',
      payload: { orderNumber: 'ORD-1' },
    });

    expect(res.status).toBe('failed');
    expect(res.attempts).toBe(2);
    expect(res.errorMessage).toContain('timeout');
  });

  it('يرجع skipped_unconfigured عند غياب N8N_WEBHOOK_SECRET دون تعطل', async () => {
    const repo = {
      findExecutionByIdempotencyKey: vi.fn().mockResolvedValue(null),
      logExecution: vi.fn().mockResolvedValue({
        id: 'log-unconf',
        errorMessage: 'missing secret',
      }),
    } as unknown as AutomationRepository;

    const service = new AutomationService(
      repo,
      {} as NotificationsService,
      { publish: vi.fn().mockResolvedValue(undefined) } as unknown as OperationsRealtimePublisher,
      makeConfig({ 'n8n.webhookSecret': null }),
    );

    const res = await service.emitDomainEvent({
      eventType: 'inventory.out_of_stock',
      entityType: 'ingredient',
      entityId: 'ing-9',
      payload: {},
    });

    expect(res.status).toBe('skipped_unconfigured');
  });
});
