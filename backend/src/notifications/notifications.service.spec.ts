import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';
import type { NotificationItemDto } from './notifications.types.js';

function makeActor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    authUserId: '11111111-1111-4111-8111-111111111111',
    email: 'manager@smart-restaurant.test',
    fullName: 'مدير الاختبار',
    role: 'manager',
    accountStatus: 'active',
    ...overrides,
  };
}

function makeItem(overrides: Partial<NotificationItemDto> = {}): NotificationItemDto {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    userId: '11111111-1111-4111-8111-111111111111',
    type: 'low_stock_alert',
    typeLabelAr: 'انخفاض المخزون',
    channel: 'in_app',
    titleAr: 'انخفاض مخزون الطماطم',
    messageAr: 'الكمية المتاحة أقل من الحد الأدنى',
    actionUrl: '/inventory/alerts',
    relatedEntityType: 'ingredient',
    relatedEntityId: '33333333-3333-4333-8333-333333333333',
    priority: 'high',
    priorityLabelAr: 'مرتفعة',
    domainEvent: 'inventory.low_stock',
    deliveryStatus: 'sent',
    deliveryStatusLabelAr: 'مُرسل',
    isRead: false,
    readAt: null,
    expiresAt: null,
    sentAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    metadata: {},
    ...overrides,
  };
}

describe('NotificationsService', () => {
  it('يبث إشعاراً لحظياً عند إنشاء إشعار جديد ويتجنب البث عند التكرار أو الكتم', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const repo = {
      createPersistentNotification: vi
        .fn()
        .mockResolvedValueOnce({
          created: true,
          deduplicated: false,
          suppressed: false,
          notification: makeItem(),
        })
        .mockResolvedValueOnce({
          created: false,
          deduplicated: true,
          suppressed: false,
          notification: makeItem(),
        })
        .mockResolvedValueOnce({
          created: false,
          deduplicated: false,
          suppressed: true,
          notification: makeItem({ deliveryStatus: 'suppressed', isRead: true }),
        }),
    } as unknown as NotificationsRepository;

    const service = new NotificationsService(
      repo,
      { publish } as unknown as OperationsRealtimePublisher,
    );

    const r1 = await service.createNotification({
      userId: makeActor().id,
      type: 'low_stock_alert',
      titleAr: 'انخفاض مخزون الطماطم',
      messageAr: 'وصل الرصيد إلى 2 كغ',
      dedupKey: 'low-stock:ing-1',
    });
    expect(r1.created).toBe(true);
    expect(publish).toHaveBeenCalledTimes(1);

    const r2 = await service.createNotification({
      userId: makeActor().id,
      type: 'low_stock_alert',
      titleAr: 'انخفاض مخزون الطماطم',
      messageAr: 'وصل الرصيد إلى 2 كغ',
      dedupKey: 'low-stock:ing-1',
    });
    expect(r2.deduplicated).toBe(true);
    expect(publish).toHaveBeenCalledTimes(1);

    const r3 = await service.createNotification({
      userId: makeActor().id,
      type: 'low_stock_alert',
      titleAr: 'انخفاض مخزون الطماطم',
      messageAr: 'وصل الرصيد إلى 2 كغ',
    });
    expect(r3.suppressed).toBe(true);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('يرفض قراءة إشعار لا يخص المستخدم بـ 404 NOTIFICATION_NOT_FOUND', async () => {
    const repo = {
      findByIdForUser: vi.fn().mockResolvedValue(null),
      markAsRead: vi.fn().mockResolvedValue(null),
    } as unknown as NotificationsRepository;

    const service = new NotificationsService(
      repo,
      { publish: vi.fn() } as unknown as OperationsRealtimePublisher,
    );

    await expect(
      service.getMyNotificationDetail(
        makeActor(),
        '99999999-9999-4999-8999-999999999999',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.markAsRead(
        makeActor(),
        '99999999-9999-4999-8999-999999999999',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('يرسل الإشعارات حسب الأدوار ويحسب الإحصاءات بدقة دون إرسال مكرر لنفس المستخدم', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const repo = {
      findActiveUserIdsByRoles: vi
        .fn()
        .mockResolvedValue(['u1', 'u2', 'u1']),
      createPersistentNotification: vi
        .fn()
        .mockResolvedValueOnce({
          created: true,
          deduplicated: false,
          suppressed: false,
          notification: makeItem({ id: 'n1', userId: 'u1' }),
        })
        .mockResolvedValueOnce({
          created: false,
          deduplicated: true,
          suppressed: false,
          notification: makeItem({ id: 'n2', userId: 'u2' }),
        }),
    } as unknown as NotificationsRepository;

    const service = new NotificationsService(
      repo,
      { publish } as unknown as OperationsRealtimePublisher,
    );

    const res = await service.dispatchToRoles({
      roles: ['inventory_officer', 'manager'],
      type: 'low_stock_alert',
      titleAr: 'تنبيه مخزون',
      messageAr: 'الكمية منخفضة',
      dedupKey: 'low-stock:ing-1',
    });

    expect(res.targetedUsersCount).toBe(2);
    expect(res.createdCount).toBe(1);
    expect(res.deduplicatedCount).toBe(1);
    expect(res.notificationIds).toEqual(['n1']);
  });

  it('notifySafely يعزل الأخطاء ولا يعطّل العمليات الأساسية', async () => {
    const service = new NotificationsService(
      {} as NotificationsRepository,
      { publish: vi.fn() } as unknown as OperationsRealtimePublisher,
    );

    await expect(
      service.notifySafely(() => Promise.reject(new Error('DB transient error'))),
    ).resolves.toBeUndefined();
  });
});
