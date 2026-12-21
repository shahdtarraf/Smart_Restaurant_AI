import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { AppConfig } from '../config/configuration.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepository,
} from './automation.repository.js';
import type {
  ListAutomationLogsQueryDto,
  MarkReservationRemindedDto,
  N8nNotifyActionDto,
  ReportN8nExecutionDto,
  RunOperationalCheckDto,
} from './automation.schemas.js';
import {
  EVENT_TO_WEBHOOK_PATH,
  type AutomationDispatchResult,
  type AutomationEventType,
  type AutomationStatusDto,
  type AutomationWorkflowDescriptorDto,
  type DailyRestaurantSummaryDto,
  type DelayedOrderAlertCandidateDto,
  type DomainAutomationEventInput,
  type DueReservationReminderDto,
} from './automation.types.js';
import {
  buildSignedWebhookHeaders,
  sanitizeAutomationPayload,
} from './webhook-security.js';

export const AUTOMATION_WORKFLOWS_CATALOG: readonly AutomationWorkflowDescriptorDto[] =
  [
    {
      id: 'wf-01-low-stock',
      nameAr: 'تنبيه انخفاض ونفاد المخزون',
      fileName: '01-low-stock-alert.json',
      triggerType: 'webhook',
      webhookPath: 'smart-restaurant/low-stock',
      events: ['inventory.low_stock', 'inventory.out_of_stock'],
      descriptionAr:
        'يستقبل أحداث انخفاض أو نفاد المخزون الموقّعة بـ HMAC، يتحقق من صحتها، ويرسل إشعاراً فورياً لمسؤول المخزون والمدير مع منع التكرار.',
    },
    {
      id: 'wf-02-reservation-reminder',
      nameAr: 'التذكير التلقائي بالحجوزات القادمة',
      fileName: '02-reservation-reminder.json',
      triggerType: 'schedule',
      webhookPath: null,
      events: ['reservation.upcoming'],
      descriptionAr:
        'يجلب الحجوزات المستحقة للتذكير عبر Backend API، يتحقق من الأهلية، يسجل التذكير، ويمنع التكرار.',
    },
    {
      id: 'wf-03-delayed-order',
      nameAr: 'تنبيه الطلبات المتأخرة عن SLA',
      fileName: '03-delayed-order-alert.json',
      triggerType: 'schedule',
      webhookPath: 'smart-restaurant/delayed-order',
      events: ['order.delayed'],
      descriptionAr:
        'يرصد الطلبات المتجاوزة لزمن التحضير المعياري (SLA) ويشعر المطبخ والمدير مع نافذة تهدئة تمنع الإزعاج المتكرر.',
    },
    {
      id: 'wf-04-daily-summary',
      nameAr: 'التقرير اليومي التلقائي للمطعم',
      fileName: '04-daily-restaurant-summary.json',
      triggerType: 'schedule',
      webhookPath: null,
      events: ['order.completed', 'invoice.paid'],
      descriptionAr:
        'يحسب ملخص نهاية اليوم الحقيقي (المبيعات، الطلبات، الحجوزات، الأكثر مبيعاً، تنبيهات المخزون) ويرسل إشعاراً للمدير والمالك.',
    },
    {
      id: 'wf-05-payment-notification',
      nameAr: 'إشعار تسجيل المدفوعات والفواتير',
      fileName: '05-payment-notification.json',
      triggerType: 'webhook',
      webhookPath: 'smart-restaurant/payment-notification',
      events: ['invoice.created', 'payment.recorded', 'invoice.paid'],
      descriptionAr:
        'يستقبل أحداث الفوترة والدفع الموقّعة بـ HMAC، يتحقق من مرجع الفاتورة، وينشئ إشعاراً للمستخدم المخوّل.',
    },
    {
      id: 'wf-06-waitlist-notification',
      nameAr: 'إشعار ترقية وتوفر طاولة لقائمة الانتظار',
      fileName: '06-waitlist-notification.json',
      triggerType: 'webhook',
      webhookPath: 'smart-restaurant/waitlist-notification',
      events: ['waitlist.promoted'],
      descriptionAr:
        'يحدد الزبون المؤهل التالي في قائمة الانتظار عند توافر طاولة مناسبة ويرسل إشعار الاستدعاء ويسجل النتيجة.',
    },
  ];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);

  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly repo: AutomationRepository,
    private readonly notifications: NotificationsService,
    private readonly realtime: OperationsRealtimePublisher,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private getAutomationConfig() {
    return {
      enabled: this.config.get('automation.enabled', { infer: true }),
      retryLimit: this.config.get('automation.retryLimit', { infer: true }),
      retryDelayMs: this.config.get('automation.retryDelayMs', { infer: true }),
      n8nBaseUrl: this.config.get('n8n.baseUrl', { infer: true }),
      webhookBaseUrl: this.config.get('n8n.webhookBaseUrl', { infer: true }),
      webhookSecret: this.config.get('n8n.webhookSecret', { infer: true }),
      webhookTimeoutMs: this.config.get('n8n.webhookTimeoutMs', {
        infer: true,
      }),
      timeZone: this.config.get('restaurant.timezone', { infer: true }),
      currencyCode: this.config.get('billing.currencyCode', { infer: true }),
      kdsCriticalDelayMinutes: this.config.get(
        'orders.kdsCriticalDelayMinutes',
        { infer: true },
      ),
    };
  }

  private async checkN8nHealth(
    baseUrl: string,
  ): Promise<'up' | 'down' | 'not_configured'> {
    if (!baseUrl) return 'not_configured';
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/healthz`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.ok ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }

  async getStatus(): Promise<AutomationStatusDto> {
    const cfg = this.getAutomationConfig();
    const [n8nStatus, stats] = await Promise.all([
      this.checkN8nHealth(cfg.n8nBaseUrl),
      this.repo.getExecutionStats(),
    ]);

    return {
      enabled: cfg.enabled,
      n8nBaseUrl: cfg.n8nBaseUrl,
      webhookBaseUrl: cfg.webhookBaseUrl,
      webhookSecretConfigured: Boolean(cfg.webhookSecret),
      n8nStatus,
      retryLimit: cfg.retryLimit,
      retryDelayMs: cfg.retryDelayMs,
      webhookTimeoutMs: cfg.webhookTimeoutMs,
      stats,
      workflows: [...AUTOMATION_WORKFLOWS_CATALOG],
    };
  }

  async listLogs(query: ListAutomationLogsQueryDto) {
    return this.repo.listLogs(query);
  }

  /**
   * إرسال حدث نطاق موثوق إلى n8n عبر Webhook موقّع بـ HMAC-SHA256 مع:
   * - Idempotency لمنع تكرار الحدث.
   * - Timeout وإعادة محاولة بتأخير تصاعدي (Exponential Backoff).
   * - تنقية الحمولة من الأسرار والبيانات الشخصية غير اللازمة.
   * - عزل كامل للفشل بحيث لا يتعطل الطلب أو المخزون أو الحجز أو الدفع أبداً.
   */
  async emitDomainEvent(
    input: DomainAutomationEventInput,
  ): Promise<AutomationDispatchResult> {
    const startedAt = Date.now();
    const eventId = randomUUID();
    const cfg = this.getAutomationConfig();
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `${input.eventType}:${input.entityId}:${eventId}`;
    const sanitizedPayload = sanitizeAutomationPayload(input.payload);
    const webhookPath = EVENT_TO_WEBHOOK_PATH[input.eventType];

    try {
      if (input.idempotencyKey) {
        const existing = await this.repo.findExecutionByIdempotencyKey(
          'n8n_outbound_event',
          idempotencyKey,
        );
        if (existing) {
          return {
            eventId:
              typeof existing.inputSummary.eventId === 'string'
                ? existing.inputSummary.eventId
                : eventId,
            eventType: input.eventType,
            status: 'duplicate_ignored',
            attempts: 0,
            httpStatus: null,
            latencyMs: Date.now() - startedAt,
            errorMessage: null,
            logId: existing.id,
          };
        }
      }

      if (!cfg.enabled) {
        const log = await this.repo.logExecution({
          workflowName: `domain_event:${input.eventType}`,
          featureKey: 'n8n_outbound_event',
          inputSummary: {
            eventId,
            eventType: input.eventType,
            entityType: input.entityType,
            entityId: input.entityId,
            idempotencyKey,
            webhookPath,
            payload: sanitizedPayload,
          },
          outputPayload: { status: 'skipped_disabled' },
          latencyMs: Date.now() - startedAt,
          succeeded: true,
          triggeredBy: input.triggeredBy ?? null,
        });
        return {
          eventId,
          eventType: input.eventType,
          status: 'skipped_disabled',
          attempts: 0,
          httpStatus: null,
          latencyMs: Date.now() - startedAt,
          errorMessage: null,
          logId: log.id,
        };
      }

      if (!cfg.webhookSecret || !cfg.webhookBaseUrl) {
        const log = await this.repo.logExecution({
          workflowName: `domain_event:${input.eventType}`,
          featureKey: 'n8n_outbound_event',
          inputSummary: {
            eventId,
            eventType: input.eventType,
            entityType: input.entityType,
            entityId: input.entityId,
            idempotencyKey,
            webhookPath,
            payload: sanitizedPayload,
          },
          outputPayload: {
            status: 'skipped_unconfigured',
            reason: 'N8N_WEBHOOK_SECRET_OR_URL_MISSING',
          },
          latencyMs: Date.now() - startedAt,
          succeeded: false,
          errorMessage:
            'لم يُضبط N8N_WEBHOOK_SECRET أو N8N_WEBHOOK_BASE_URL؛ تم حفظ الحدث دون إرسال خارجي',
          triggeredBy: input.triggeredBy ?? null,
        });
        return {
          eventId,
          eventType: input.eventType,
          status: 'skipped_unconfigured',
          attempts: 0,
          httpStatus: null,
          latencyMs: Date.now() - startedAt,
          errorMessage: log.errorMessage,
          logId: log.id,
        };
      }

      const envelope = {
        eventId,
        eventType: input.eventType,
        idempotencyKey,
        entityType: input.entityType,
        entityId: input.entityId,
        timestamp: new Date().toISOString(),
        data: sanitizedPayload,
      };
      const rawBody = JSON.stringify(envelope);
      const targetUrl = `${cfg.webhookBaseUrl.replace(/\/$/, '')}/${webhookPath}`;

      const maxAttempts = Math.max(1, cfg.retryLimit + 1);
      let attempts = 0;
      let lastHttpStatus: number | null = null;
      let lastError: string | null = null;
      let delivered = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        attempts = attempt;
        const headers = buildSignedWebhookHeaders({
          secret: cfg.webhookSecret,
          rawBody,
          eventId,
        });

        try {
          const response = await fetch(targetUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...headers,
            },
            body: rawBody,
            signal: AbortSignal.timeout(cfg.webhookTimeoutMs),
          });
          lastHttpStatus = response.status;
          if (response.ok) {
            delivered = true;
            lastError = null;
            break;
          }
          lastError = `n8n webhook responded with HTTP ${response.status}`;
        } catch (err) {
          lastError = (err as Error).message || 'Webhook network/timeout error';
        }

        if (attempt < maxAttempts) {
          const backoffMs = Math.min(
            cfg.retryDelayMs * 2 ** (attempt - 1),
            15_000,
          );
          await sleep(backoffMs);
        }
      }

      const latencyMs = Date.now() - startedAt;
      const log = await this.repo.logExecution({
        workflowName: `domain_event:${input.eventType}`,
        featureKey: 'n8n_outbound_event',
        inputSummary: {
          eventId,
          eventType: input.eventType,
          entityType: input.entityType,
          entityId: input.entityId,
          idempotencyKey,
          webhookPath,
          payload: sanitizedPayload,
        },
        outputPayload: {
          status: delivered ? 'delivered' : 'failed',
          attempts,
          httpStatus: lastHttpStatus,
          targetUrl,
        },
        latencyMs,
        succeeded: delivered,
        errorMessage: delivered ? null : lastError,
        triggeredBy: input.triggeredBy ?? null,
      });

      await this.realtime
        .publish({
          domain: 'automation',
          eventType: 'automation_executed',
          entityId: log.id,
          referenceCode: input.eventType,
          status: delivered ? 'delivered' : 'failed',
        })
        .catch(() => undefined);

      return {
        eventId,
        eventType: input.eventType,
        status: delivered ? 'delivered' : 'failed',
        attempts,
        httpStatus: lastHttpStatus,
        latencyMs,
        errorMessage: delivered ? null : lastError,
        logId: log.id,
      };
    } catch (err) {
      const msg = (err as Error).message;
      this.logger.warn(
        `Isolated automation failure for ${input.eventType}: ${msg}`,
      );
      return {
        eventId,
        eventType: input.eventType,
        status: 'failed',
        attempts: 0,
        httpStatus: null,
        latencyMs: Date.now() - startedAt,
        errorMessage: msg,
        logId: null,
      };
    }
  }

  /**
   * تغليف غير متزامن وآمن لإرسال الأحداث من وحدات النطاق دون إبطاء أو تعطيل الاستجابة.
   */
  emitDomainEventSafely(input: DomainAutomationEventInput): void {
    void this.emitDomainEvent(input).catch((err) => {
      this.logger.warn(
        `Async automation dispatch isolated error: ${(err as Error).message}`,
      );
    });
  }

  async retryFailedOutboundEvent(
    actor: AuthenticatedUser,
    logId: string,
  ): Promise<AutomationDispatchResult> {
    const existing = await this.repo.findLogById(logId);
    if (!existing || existing.featureKey !== 'n8n_outbound_event') {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'AUTOMATION_LOG_NOT_FOUND',
        message: 'سجل حدث الأتمتة المطلوب غير موجود',
      });
    }

    const eventType = existing.inputSummary.eventType as
      | AutomationEventType
      | undefined;
    const entityType = existing.inputSummary.entityType as string | undefined;
    const entityId = existing.inputSummary.entityId as string | undefined;
    const payload =
      (existing.inputSummary.payload as Record<string, unknown> | undefined) ??
      {};

    if (!eventType || !entityType || !entityId) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'AUTOMATION_LOG_INCOMPLETE',
        message: 'سجل الحدث لا يحتوي على بيانات كافية لإعادة الإرسال',
      });
    }

    return this.emitDomainEvent({
      eventType,
      entityType,
      entityId,
      idempotencyKey: `retry:${logId}:${Date.now()}`,
      triggeredBy: actor.id,
      payload,
    });
  }

  // ==================== نقاط التكامل الداخلية الآمنة لـ n8n ====================

  async handleInboundNotifyAction(dto: N8nNotifyActionDto) {
    const startedAt = Date.now();
    const existing = await this.repo.findExecutionByIdempotencyKey(
      'n8n_inbound_action',
      dto.idempotencyKey,
    );
    if (existing) {
      return {
        idempotentReplay: true,
        logId: existing.id,
        result: existing.outputPayload,
      };
    }

    let result;
    if (dto.recipientUserIds && dto.recipientUserIds.length > 0) {
      result = await this.notifications.dispatchToUsers(dto.recipientUserIds, {
        type: dto.type,
        titleAr: dto.titleAr,
        messageAr: dto.messageAr,
        priority: dto.priority ?? 'normal',
        actionUrl: dto.actionUrl || null,
        relatedEntityType: dto.relatedEntityType || 'automation',
        relatedEntityId: dto.relatedEntityId || null,
        domainEvent: `n8n.${dto.workflowName}`,
        dedupKey: dto.dedupKey || dto.idempotencyKey,
        dedupWindowMinutes: dto.dedupWindowMinutes ?? 30,
        metadata: { source: 'n8n', workflowName: dto.workflowName },
      });
    } else {
      result = await this.notifications.dispatchToRoles({
        roles: dto.roles ?? ['manager', 'owner'],
        type: dto.type,
        titleAr: dto.titleAr,
        messageAr: dto.messageAr,
        priority: dto.priority ?? 'normal',
        actionUrl: dto.actionUrl || null,
        relatedEntityType: dto.relatedEntityType || 'automation',
        relatedEntityId: dto.relatedEntityId || null,
        domainEvent: `n8n.${dto.workflowName}`,
        dedupKey: dto.dedupKey || dto.idempotencyKey,
        dedupWindowMinutes: dto.dedupWindowMinutes ?? 30,
        metadata: { source: 'n8n', workflowName: dto.workflowName },
      });
    }

    const log = await this.repo.logExecution({
      workflowName: dto.workflowName,
      n8nExecutionId: dto.n8nExecutionId ?? null,
      featureKey: 'n8n_inbound_action',
      inputSummary: {
        idempotencyKey: dto.idempotencyKey,
        action: 'notify',
        type: dto.type,
        roles: dto.roles ?? [],
        recipientCount: dto.recipientUserIds?.length ?? 0,
      },
      outputPayload: { ...result },
      latencyMs: Date.now() - startedAt,
      succeeded: true,
    });

    return {
      idempotentReplay: false,
      logId: log.id,
      result,
    };
  }

  async getDueReservationReminders(
    windowMinutes = 60,
  ): Promise<DueReservationReminderDto[]> {
    return this.repo.findDueReservationReminders(
      Math.min(Math.max(windowMinutes, 10), 1440),
    );
  }

  async markReservationReminded(dto: MarkReservationRemindedDto) {
    const startedAt = Date.now();
    const existing = await this.repo.findExecutionByIdempotencyKey(
      'n8n_inbound_action',
      dto.idempotencyKey,
    );
    if (existing) {
      return {
        idempotentReplay: true,
        logId: existing.id,
        result: existing.outputPayload,
      };
    }

    const updateRes = await this.repo.markReservationRemindedAtomic(
      dto.reservationId,
    );
    if (!updateRes.reservation) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'RESERVATION_NOT_FOUND',
        message: 'الحجز المطلوب تذكيره غير موجود',
      });
    }

    let notificationCreated = false;
    if (updateRes.updated && dto.notifyInApp !== false) {
      const notif = await this.notifications.createNotification({
        userId: updateRes.reservation.customerId,
        type: 'reservation_reminder',
        titleAr: `تذكير بموعد الحجز ${updateRes.reservation.confirmationCode}`,
        messageAr: `نذكرك بموعد حجزك القادم في المطعم (${updateRes.reservation.confirmationCode}). نتشرف بحضورك في الوقت المحدد.`,
        priority: 'normal',
        actionUrl: `/reservations/${updateRes.reservation.id}`,
        relatedEntityType: 'reservation',
        relatedEntityId: updateRes.reservation.id,
        domainEvent: 'reservation.upcoming',
        dedupKey: `reservation-reminder:${updateRes.reservation.id}`,
        dedupWindowMinutes: 1440,
      });
      notificationCreated = notif.created;
    }

    const outputPayload = {
      updated: updateRes.updated,
      alreadyReminded: updateRes.reservation.alreadyReminded,
      status: updateRes.reservation.status,
      notificationCreated,
    };

    const log = await this.repo.logExecution({
      workflowName: dto.workflowName ?? 'reservation_reminder_workflow',
      n8nExecutionId: dto.n8nExecutionId ?? null,
      featureKey: 'n8n_inbound_action',
      inputSummary: {
        idempotencyKey: dto.idempotencyKey,
        action: 'mark_reservation_reminded',
        reservationId: dto.reservationId,
      },
      outputPayload,
      latencyMs: Date.now() - startedAt,
      succeeded: true,
    });

    return {
      idempotentReplay: false,
      logId: log.id,
      result: outputPayload,
    };
  }

  async getDelayedOrders(): Promise<DelayedOrderAlertCandidateDto[]> {
    const cfg = this.getAutomationConfig();
    return this.repo.findDelayedOrders(cfg.kdsCriticalDelayMinutes);
  }

  async getDailySummary(dateStr?: string): Promise<DailyRestaurantSummaryDto> {
    const cfg = this.getAutomationConfig();
    return this.repo.getDailySummary({
      dateStr,
      timeZone: cfg.timeZone,
      currencyCode: cfg.currencyCode,
    });
  }

  async getNextWaitlistCandidate(params: {
    tableCapacity: number;
    preferredZone?: 'indoor' | 'outdoor';
  }) {
    return this.repo.findNextWaitlistCandidate(params);
  }

  async recordInboundExecutionReport(dto: ReportN8nExecutionDto) {
    const existing = await this.repo.findExecutionByIdempotencyKey(
      'n8n_execution_report',
      dto.idempotencyKey,
    );
    if (existing) {
      return { idempotentReplay: true, log: existing };
    }

    const log = await this.repo.logExecution({
      workflowName: dto.workflowName,
      n8nExecutionId: dto.n8nExecutionId ?? null,
      featureKey: 'n8n_execution_report',
      inputSummary: { idempotencyKey: dto.idempotencyKey },
      outputPayload: sanitizeAutomationPayload(dto.summary ?? {}),
      latencyMs: dto.latencyMs ?? null,
      succeeded: dto.succeeded,
      errorMessage: dto.errorMessage ?? null,
    });

    return { idempotentReplay: false, log };
  }

  /**
   * فحص وتشغيل فوري من لوحة الإدارة للأتمتة التشغيلية (مع إنشاء إشعارات وإرسال أحداث n8n عند الضرورة).
   */
  async runOperationalCheck(
    actor: AuthenticatedUser,
    dto: RunOperationalCheckDto,
  ) {
    if (dto.checkType === 'low_stock') {
      const items = await this.repo.findLowAndOutOfStockItems();
      let notified = 0;
      for (const item of items) {
        const isOut = item.stockStatus === 'out_of_stock';
        const batch = await this.notifications.dispatchToRoles({
          roles: ['inventory_officer', 'manager', 'owner'],
          type: isOut ? 'stockout_alert' : 'low_stock_alert',
          titleAr: isOut
            ? `نفاد مكون من المخزون: ${item.nameAr}`
            : `انخفاض مخزون مكون: ${item.nameAr}`,
          messageAr: `الكمية المتاحة حالياً (${item.availableQty} ${item.unit}) أقل من الحد الأدنى (${item.minThreshold} ${item.unit}).`,
          priority: isOut ? 'urgent' : 'high',
          actionUrl: `/inventory/stock/${item.ingredientId}`,
          relatedEntityType: 'ingredient',
          relatedEntityId: item.ingredientId,
          domainEvent: isOut
            ? 'inventory.out_of_stock'
            : 'inventory.low_stock',
          dedupKey: `check-low-stock:${item.ingredientId}:${item.stockStatus}`,
          dedupWindowMinutes: 60,
        });
        notified += batch.createdCount;
        this.emitDomainEventSafely({
          eventType: isOut ? 'inventory.out_of_stock' : 'inventory.low_stock',
          entityType: 'ingredient',
          entityId: item.ingredientId,
          triggeredBy: actor.id,
          payload: {
            ingredientNameAr: item.nameAr,
            availableQty: item.availableQty,
            minThreshold: item.minThreshold,
            unit: item.unit,
            stockStatus: item.stockStatus,
          },
        });
      }
      return {
        checkType: dto.checkType,
        matchedCount: items.length,
        notificationsCreated: notified,
        items,
      };
    }

    if (dto.checkType === 'delayed_orders') {
      const delayed = await this.getDelayedOrders();
      let notified = 0;
      for (const order of delayed) {
        const batch = await this.notifications.dispatchToRoles({
          roles: ['receptionist', 'kitchen_staff', 'manager', 'owner'],
          type: 'order_delay_sla',
          titleAr: `تأخير طلب عن SLA: ${order.orderNumber}`,
          messageAr: `تجاوز الطلب ${order.orderNumber} زمن التحضير المقدر (${order.estimatedPrepMinutes} دقيقة) بتأخير ${order.delayMinutes} دقيقة. يرجى المتابعة الفورية مع المطبخ والزبون.`,
          priority: 'urgent',
          actionUrl: `/orders/${order.orderId}`,
          relatedEntityType: 'order',
          relatedEntityId: order.orderId,
          domainEvent: 'order.delayed',
          dedupKey: `order-delayed:${order.orderId}`,
          dedupWindowMinutes: 15,
        });
        notified += batch.createdCount;

        if (order.customerId) {
          const custNotif = await this.notifications.createNotification({
            userId: order.customerId,
            type: 'order_delay_sla',
            titleAr: `اعتذار عن تأخر تجهيز الطلب ${order.orderNumber}`,
            messageAr: `نعتذر عن التأخير (${order.delayMinutes} دقيقة فوق الوقت المقدر بسبب ضغط المطبخ). فريق الخدمة يتابع طلبك حالياً.`,
            priority: 'high',
            actionUrl: `/orders/${order.orderId}`,
            relatedEntityType: 'order',
            relatedEntityId: order.orderId,
            domainEvent: 'order.delayed',
            dedupKey: `order-delayed-customer:${order.orderId}`,
            dedupWindowMinutes: 60,
          });
          if (custNotif.created) notified += 1;
        }

        this.emitDomainEventSafely({
          eventType: 'order.delayed',
          entityType: 'order',
          entityId: order.orderId,
          triggeredBy: actor.id,
          payload: {
            orderNumber: order.orderNumber,
            delayMinutes: order.delayMinutes,
            elapsedMinutes: order.elapsedMinutes,
          },
        });
      }
      return {
        checkType: dto.checkType,
        matchedCount: delayed.length,
        notificationsCreated: notified,
        items: delayed,
      };
    }

    if (dto.checkType === 'reservation_no_shows') {
      return this.processOverdueNoShows(actor.id);
    }

    if (dto.checkType === 'waitlist_expiries') {
      return this.processExpiredWaitlistHolds(actor.id);
    }

    if (dto.checkType === 'unread_notifications') {
      const res = await this.notifications.processUnreadReminders(
        dto.windowMinutes ?? 60,
      );
      return {
        checkType: dto.checkType,
        ...res,
      };
    }

    if (dto.checkType === 'failed_notifications') {
      const res = await this.notifications.retryFailedNotifications();
      return {
        checkType: dto.checkType,
        ...res,
      };
    }

    if (dto.checkType === 'upcoming_reservations') {
      const due = await this.getDueReservationReminders(
        dto.windowMinutes ?? 60,
      );
      let reminded = 0;
      for (const item of due) {
        const res = await this.markReservationReminded({
          idempotencyKey: `manual-reminder:${item.reservationId}`,
          reservationId: item.reservationId,
          workflowName: 'manual_reservation_reminder_check',
          notifyInApp: item.eligibleForInAppReminder,
        });
        if ((res.result as { updated?: boolean }).updated) {
          reminded += 1;
        }
      }
      return {
        checkType: dto.checkType,
        matchedCount: due.length,
        remindedCount: reminded,
        items: due,
      };
    }

    const summary = await this.getDailySummary(dto.date);
    const batch = await this.notifications.dispatchToRoles({
      roles: ['manager', 'owner'],
      type: 'system_alert',
      titleAr: `ملخص يوم العمل (${summary.date})`,
      messageAr: `الطلبات: ${summary.orders.totalCount} | المبيعات الإجمالية: ${summary.orders.grossOrderSales} ${summary.currencyCode} | صافي المقبوضات: ${summary.billing.netCollectedCashflow} ${summary.currencyCode} | الحجوزات: ${summary.reservations.totalCount} | تنبيهات المخزون: ${summary.inventoryAlerts.lowStockCount + summary.inventoryAlerts.criticalCount + summary.inventoryAlerts.outOfStockCount}.`,
      priority: 'normal',
      actionUrl: '/analytics',
      relatedEntityType: 'daily_summary',
      domainEvent: 'daily.summary',
      dedupKey: `daily-summary:${summary.date}`,
      dedupWindowMinutes: 120,
    });

    return {
      checkType: dto.checkType,
      notificationsCreated: batch.createdCount,
      summary,
    };
  }

  async processOverdueNoShows(triggeredBy?: string | null) {
    if (!this.repo.processOverdueNoShowsAndPromoteWaitlistAtomic) {
      return {
        checkType: 'reservation_no_shows' as const,
        processedCount: 0,
        promotedWaitlistCount: 0,
        items: [],
      };
    }

    const items = await this.repo.processOverdueNoShowsAndPromoteWaitlistAtomic(15);
    let promotedCount = 0;

    for (const item of items) {
      await this.notifications.notifySafely(() =>
        this.notifications.createNotification({
          userId: item.customerId,
          type: 'reservation_reminder',
          titleAr: `إلغاء الحجز تلقائياً لعدم الحضور (${item.confirmationCode})`,
          messageAr: `انقضت فترة السماح المحددة للحجز ${item.confirmationCode} وتم تحرير الطاولة تلقائياً.`,
          priority: 'normal',
          actionUrl: `/reservations/${item.reservationId}`,
          relatedEntityType: 'reservation',
          relatedEntityId: item.reservationId,
          domainEvent: 'reservation.no_show',
          dedupKey: `auto-noshow-cust:${item.reservationId}`,
        }),
      );

      await this.notifications.notifySafely(() =>
        this.notifications.dispatchToRoles({
          roles: ['receptionist', 'manager'],
          type: 'reservation_confirmation',
          titleAr: `تحرير طاولة تلقائي (No-Show): ${item.confirmationCode}`,
          messageAr: item.promotedWaitlistEntryId
            ? `تم تسجيل عدم الحضور للحجز ${item.confirmationCode}، تحرير الطاولة ${item.releasedTableLabel ?? ''}، وترقية ضيف من قائمة الانتظار تلقائياً.`
            : `تم تسجيل عدم الحضور للحجز ${item.confirmationCode} وإعادة الطاولة ${item.releasedTableLabel ?? ''} للقائمة المتاحة.`,
          priority: 'normal',
          actionUrl: `/reservations/${item.reservationId}`,
          relatedEntityType: 'reservation',
          relatedEntityId: item.reservationId,
          domainEvent: 'reservation.no_show',
          dedupKey: `auto-noshow-staff:${item.reservationId}`,
        }),
      );

      if (item.promotedWaitlistEntryId && item.promotedCustomerId) {
        promotedCount += 1;
        await this.notifications.notifySafely(() =>
          this.notifications.createNotification({
            userId: item.promotedCustomerId!,
            type: 'waitlist_alert',
            titleAr: 'توفرت طاولة لك من قائمة الانتظار!',
            messageAr: `أصبحت الطاولة ${item.releasedTableLabel ?? ''} متاحة ومخصصة لك لمدة 15 دقيقة. يرجى التوجه للاستقبال لتأكيد الجلوس.`,
            priority: 'urgent',
            actionUrl: '/waitlist',
            relatedEntityType: 'waitlist_entry',
            relatedEntityId: item.promotedWaitlistEntryId,
            domainEvent: 'waitlist.promoted',
            dedupKey: `waitlist-promoted:${item.promotedWaitlistEntryId}`,
          }),
        );
        this.emitDomainEventSafely({
          eventType: 'waitlist.promoted',
          entityType: 'waitlist_entry',
          entityId: item.promotedWaitlistEntryId,
          triggeredBy: triggeredBy ?? null,
          payload: {
            tableLabel: item.releasedTableLabel,
            source: 'auto_no_show_promotion',
          },
        });
      }
    }

    return {
      checkType: 'reservation_no_shows' as const,
      processedCount: items.length,
      promotedWaitlistCount: promotedCount,
      items,
    };
  }

  async processExpiredWaitlistHolds(triggeredBy?: string | null) {
    if (!this.repo.processExpiredWaitlistHoldsAtomic) {
      return {
        checkType: 'waitlist_expiries' as const,
        expiredCount: 0,
        promotedWaitlistCount: 0,
        items: [],
      };
    }

    const items = await this.repo.processExpiredWaitlistHoldsAtomic(15);
    let promotedCount = 0;

    for (const item of items) {
      await this.notifications.notifySafely(() =>
        this.notifications.createNotification({
          userId: item.expiredCustomerId,
          type: 'waitlist_alert',
          titleAr: 'انتهت مهلة حجز طاولة قائمة الانتظار',
          messageAr:
            'انقضت مهلة تأكيد الحضور للطاولة المخصصة لك من قائمة الانتظار وتم تحريرها للضيف التالي.',
          priority: 'normal',
          actionUrl: '/waitlist',
          relatedEntityType: 'waitlist_entry',
          relatedEntityId: item.expiredEntryId,
          dedupKey: `waitlist-expired:${item.expiredEntryId}`,
        }),
      );

      if (item.promotedWaitlistEntryId && item.promotedCustomerId) {
        promotedCount += 1;
        await this.notifications.notifySafely(() =>
          this.notifications.createNotification({
            userId: item.promotedCustomerId!,
            type: 'waitlist_alert',
            titleAr: 'طاولتك أصبحت جاهزة من قائمة الانتظار!',
            messageAr: `تم تخصيص الطاولة ${item.releasedTableLabel ?? ''} لك لمدة 15 دقيقة. يرجى مراجعة الاستقبال.`,
            priority: 'urgent',
            actionUrl: '/waitlist',
            relatedEntityType: 'waitlist_entry',
            relatedEntityId: item.promotedWaitlistEntryId,
            domainEvent: 'waitlist.promoted',
            dedupKey: `waitlist-promoted:${item.promotedWaitlistEntryId}`,
          }),
        );
        this.emitDomainEventSafely({
          eventType: 'waitlist.promoted',
          entityType: 'waitlist_entry',
          entityId: item.promotedWaitlistEntryId,
          triggeredBy: triggeredBy ?? null,
          payload: {
            tableLabel: item.releasedTableLabel,
            source: 'auto_waitlist_expiry_promotion',
          },
        });
      }
    }

    return {
      checkType: 'waitlist_expiries' as const,
      expiredCount: items.length,
      promotedWaitlistCount: promotedCount,
      items,
    };
  }
}
