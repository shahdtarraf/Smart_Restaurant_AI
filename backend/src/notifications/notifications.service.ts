import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import {
  NOTIFICATIONS_REPOSITORY,
  type NotificationsRepository,
} from './notifications.repository.js';
import type {
  DispatchNotificationDto,
  ListNotificationsQueryDto,
  MarkAllReadDto,
  UpdateNotificationPreferencesDto,
} from './notifications.schemas.js';
import type {
  CreateNotificationResult,
  CreatePersistentNotificationInput,
  DispatchNotificationBatchResult,
  DispatchNotificationToRolesInput,
  NotificationItemDto,
  NotificationPreferencesDto,
  PaginatedNotificationsDto,
  UnreadCountDto,
} from './notifications.types.js';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(NOTIFICATIONS_REPOSITORY)
    private readonly repo: NotificationsRepository,
    private readonly realtime: OperationsRealtimePublisher,
  ) {}

  async listMyNotifications(
    actor: AuthenticatedUser,
    query: ListNotificationsQueryDto,
  ): Promise<PaginatedNotificationsDto> {
    return this.repo.listForUser(actor.id, query);
  }

  async getMyUnreadCount(actor: AuthenticatedUser): Promise<UnreadCountDto> {
    return this.repo.getUnreadCount(actor.id);
  }

  async getMyNotificationDetail(
    actor: AuthenticatedUser,
    notificationId: string,
  ): Promise<NotificationItemDto> {
    const item = await this.repo.findByIdForUser(actor.id, notificationId);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'NOTIFICATION_NOT_FOUND',
        message: 'الإشعار المطلوب غير موجود أو لا يخص حسابك',
      });
    }
    return item;
  }

  async markAsRead(
    actor: AuthenticatedUser,
    notificationId: string,
  ): Promise<NotificationItemDto> {
    const updated = await this.repo.markAsRead(actor.id, notificationId);
    if (!updated) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'NOTIFICATION_NOT_FOUND',
        message: 'الإشعار المطلوب غير موجود أو لا يخص حسابك',
      });
    }
    await this.realtime
      .publish({
        domain: 'notifications',
        eventType: 'notification_read',
        entityId: updated.id,
        status: 'read',
        customerId: actor.id,
      })
      .catch(() => undefined);
    return updated;
  }

  async markAllAsRead(
    actor: AuthenticatedUser,
    dto: MarkAllReadDto,
  ): Promise<{ updatedCount: number }> {
    const result = await this.repo.markAllAsRead(actor.id, dto.type);
    if (result.updatedCount > 0) {
      await this.realtime
        .publish({
          domain: 'notifications',
          eventType: 'notifications_all_read',
          entityId: actor.id,
          status: 'read',
          customerId: actor.id,
        })
        .catch(() => undefined);
    }
    return result;
  }

  async getMyPreferences(
    actor: AuthenticatedUser,
  ): Promise<NotificationPreferencesDto> {
    return this.repo.getPreferences(actor.id);
  }

  async updateMyPreferences(
    actor: AuthenticatedUser,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesDto> {
    return this.repo.updatePreferences(actor.id, dto);
  }

  async createNotification(
    input: CreatePersistentNotificationInput,
  ): Promise<CreateNotificationResult> {
    const result = await this.repo.createPersistentNotification(input);
    if (result.created && result.notification) {
      await this.realtime
        .publish({
          domain: 'notifications',
          eventType: 'notification_created',
          entityId: result.notification.id,
          referenceCode: result.notification.type,
          status: result.notification.priority,
          customerId: input.userId,
        })
        .catch(() => undefined);
    }
    return result;
  }

  async dispatchToUsers(
    userIds: string[],
    payload: Omit<CreatePersistentNotificationInput, 'userId'>,
  ): Promise<DispatchNotificationBatchResult> {
    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    let createdCount = 0;
    let deduplicatedCount = 0;
    let suppressedCount = 0;
    const notificationIds: string[] = [];

    for (const userId of uniqueIds) {
      const res = await this.createNotification({ ...payload, userId });
      if (res.deduplicated) {
        deduplicatedCount += 1;
      } else if (res.suppressed) {
        suppressedCount += 1;
      } else if (res.created && res.notification) {
        createdCount += 1;
        notificationIds.push(res.notification.id);
      }
    }

    return {
      targetedUsersCount: uniqueIds.length,
      createdCount,
      deduplicatedCount,
      suppressedCount,
      notificationIds,
    };
  }

  async dispatchToRoles(
    input: DispatchNotificationToRolesInput,
  ): Promise<DispatchNotificationBatchResult> {
    const recipientIds = await this.repo.findActiveUserIdsByRoles(
      input.roles,
      input.excludeUserIds,
    );
    return this.dispatchToUsers(recipientIds, {
      type: input.type,
      titleAr: input.titleAr,
      messageAr: input.messageAr,
      priority: input.priority,
      actionUrl: input.actionUrl,
      relatedEntityType: input.relatedEntityType,
      relatedEntityId: input.relatedEntityId,
      domainEvent: input.domainEvent,
      dedupKey: input.dedupKey,
      dedupWindowMinutes: input.dedupWindowMinutes,
      expiresAt: input.expiresAt,
      metadata: input.metadata,
    });
  }

  async dispatchManual(
    actor: AuthenticatedUser,
    dto: DispatchNotificationDto,
  ): Promise<DispatchNotificationBatchResult> {
    const userIds = new Set<string>(dto.recipientUserIds ?? []);
    if (dto.roles && dto.roles.length > 0) {
      const roleUsers = await this.repo.findActiveUserIdsByRoles(dto.roles);
      for (const uid of roleUsers) userIds.add(uid);
    }

    return this.dispatchToUsers([...userIds], {
      type: dto.type,
      titleAr: dto.titleAr,
      messageAr: dto.messageAr,
      priority: dto.priority ?? 'normal',
      actionUrl: dto.actionUrl || null,
      relatedEntityType: dto.relatedEntityType || 'manual_dispatch',
      relatedEntityId: dto.relatedEntityId || null,
      domainEvent: 'notification.manual_dispatch',
      dedupKey: dto.dedupKey || null,
      dedupWindowMinutes: dto.dedupWindowMinutes ?? 15,
      expiresAt: dto.expiresAt || null,
      metadata: { dispatchedByRole: actor.role },
    });
  }

  /**
   * يرسل تذكيراً تلقائياً للإشعارات غير المقروءة التي مضى عليها ساعة (وفق AD-6 ص 41 وUC-13 ص 32).
   */
  async processUnreadReminders(olderThanMinutes = 60): Promise<{
    dueCount: number;
    remindersCreated: number;
  }> {
    if (!this.repo.claimUnreadNotificationsForReminder) {
      return { dueCount: 0, remindersCreated: 0 };
    }
    const due =
      await this.repo.claimUnreadNotificationsForReminder(olderThanMinutes);
    let remindersCreated = 0;

    for (const orig of due) {
      const res = await this.createNotification({
        userId: orig.userId,
        type: orig.type,
        titleAr: `تذكير بإشعار غير مقروء: ${orig.titleAr}`,
        messageAr: `لم تتم قراءة هذا الإشعار بعد مضي ${olderThanMinutes} دقيقة: ${orig.messageAr}`,
        priority: 'high',
        actionUrl: orig.actionUrl,
        relatedEntityType: orig.relatedEntityType,
        relatedEntityId: orig.relatedEntityId,
        domainEvent: 'notification.unread_reminder',
        dedupKey: `unread-reminder:${orig.id}`,
        dedupWindowMinutes: 180,
        metadata: {
          isReminder: true,
          originalNotificationId: orig.id,
        },
      });
      if (res.created) {
        remindersCreated += 1;
      }
    }

    return {
      dueCount: due.length,
      remindersCreated,
    };
  }

  /**
   * يعيد محاولة تسليم الإشعارات الفاشلة ضمن الحد الأقصى للمحاولات (UC-13 ص 32).
   */
  async retryFailedNotifications(): Promise<{
    attemptedCount: number;
    recoveredCount: number;
    stillFailedCount: number;
  }> {
    if (
      !this.repo.listFailedRetryableNotifications ||
      !this.repo.recordDeliveryRetryOutcome
    ) {
      return { attemptedCount: 0, recoveredCount: 0, stillFailedCount: 0 };
    }

    const failedRows = await this.repo.listFailedRetryableNotifications(50);
    let recoveredCount = 0;
    let stillFailedCount = 0;

    for (const row of failedRows) {
      try {
        await this.realtime.publish({
          domain: 'notifications',
          eventType: 'notification_retry_delivered',
          entityId: row.id,
          status: 'sent',
          customerId: row.userId,
        });
        await this.repo.recordDeliveryRetryOutcome({
          notificationId: row.id,
          succeeded: true,
        });
        recoveredCount += 1;
      } catch (err) {
        await this.repo.recordDeliveryRetryOutcome({
          notificationId: row.id,
          succeeded: false,
          errorMessage: (err as Error).message,
        });
        stillFailedCount += 1;
      }
    }

    return {
      attemptedCount: failedRows.length,
      recoveredCount,
      stillFailedCount,
    };
  }

  /**
   * تغليف آمن غير مُعطِّل: يضمن عدم تأثر أي عملية تشغيلية أساسية (طلب، حجز، دفع، مخزون)
   * عند فشل إنشاء إشعار جانبي.
   */
  async notifySafely(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.logger.warn(
        `Non-fatal notification delivery warning: ${(err as Error).message}`,
      );
    }
  }
}
