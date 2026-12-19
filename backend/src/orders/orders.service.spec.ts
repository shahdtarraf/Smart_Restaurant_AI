import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { OrdersRealtimePublisher } from './orders.realtime.js';
import type { OrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';
import type { OrderDetailDto } from './orders.types.js';

function makeActor(role: AuthenticatedUser['role']): AuthenticatedUser {
  return {
    id: `uid-${role}`,
    authUserId: `auth-${role}`,
    email: `${role}@restaurant.test`,
    fullName: `مختبر ${role}`,
    role,
    accountStatus: 'active',
    accessToken: 'tok',
  };
}

function sampleOrder(overrides: Partial<OrderDetailDto> = {}): OrderDetailDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orderNumber: 'ORD-20261219-ABC123',
    orderType: 'dine_in',
    orderTypeLabelAr: 'داخل الصالة (Dine-in)',
    orderStatus: 'pending',
    orderStatusLabelAr: 'قيد الانتظار',
    paymentStatus: 'unpaid',
    paymentStatusLabelAr: 'غير مدفوع',
    inventoryState: 'reserved',
    inventoryStateLabelAr: 'تم حجز المكونات',
    customerId: '22222222-2222-4222-8222-222222222222',
    customerName: 'عميل سري',
    tableId: '33333333-3333-4333-8333-333333333333',
    tableNumber: 4,
    tableLabel: 'طاولة 4',
    priorityScore: 60,
    subtotal: 120,
    discountAmount: 0,
    taxAmount: 0,
    totalAmount: 120,
    estimatedPrepMinutes: 15,
    actualPrepMinutes: null,
    elapsedMinutes: 2,
    delayMinutes: 0,
    slaStatus: 'on_time',
    itemsCount: 1,
    totalUnitsCount: 2,
    customerNotes: 'بدون بصل',
    cancellationReason: null,
    placedAt: '2026-12-19T12:00:00.000Z',
    confirmedAt: null,
    prepStartedAt: null,
    readyAt: null,
    servedAt: null,
    completedAt: null,
    cancelledAt: null,
    slaBreachedAt: null,
    items: [],
    recipeWarnings: [],
    inventoryMovements: [],
    auditEvents: [],
    ...overrides,
  };
}

describe('OrdersService Orchestration, Redaction & Realtime Publishing', () => {
  it('يحجب بيانات هوية الزبون عن طاقم المطبخ مع إبقائها للاستقبال والمدير والمالك', async () => {
    const order = sampleOrder();
    const repoMock = {
      getOrderDetail: vi.fn().mockResolvedValue(order),
      listOrders: vi.fn().mockResolvedValue({
        items: [order],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      }),
      getOrderAudit: vi.fn().mockResolvedValue(null),
    } as unknown as OrdersRepository;

    const realtimeMock = {
      publishOrderEvent: vi.fn().mockResolvedValue(undefined),
    } as unknown as OrdersRealtimePublisher;

    const service = new OrdersService(repoMock, realtimeMock);

    const kitchenDetail = await service.getOrderDetail(
      makeActor('kitchen_staff'),
      order.id,
    );
    expect(kitchenDetail.customerId).toBeNull();
    expect(kitchenDetail.customerName).toBeNull();

    const kitchenList = await service.listOrders(makeActor('kitchen_staff'), {});
    expect(kitchenList.items[0].customerId).toBeNull();
    expect(kitchenList.items[0].customerName).toBeNull();

    const managerDetail = await service.getOrderDetail(
      makeActor('manager'),
      order.id,
    );
    expect(managerDetail.customerName).toBe('عميل سري');

    await expect(
      service.getOrderAudit(makeActor('manager'), order.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('ينشر أحداث البث اللحظي (Realtime) عند إنشاء وتأكيد وبدء تحضير وإلغاء الطلب دون كشف بيانات حساسة', async () => {
    const created = sampleOrder({ orderStatus: 'pending' });
    const confirmed = sampleOrder({ orderStatus: 'confirmed' });
    const preparing = sampleOrder({
      orderStatus: 'preparing',
      inventoryState: 'consumed',
    });
    const cancelled = sampleOrder({
      orderStatus: 'cancelled',
      inventoryState: 'released',
    });

    const repoMock = {
      createOrderAtomic: vi.fn().mockResolvedValue(created),
      confirmOrder: vi.fn().mockResolvedValue(confirmed),
      startPreparationAtomic: vi.fn().mockResolvedValue(preparing),
      cancelOrderAtomic: vi.fn().mockResolvedValue(cancelled),
    } as unknown as OrdersRepository;

    const publishSpy = vi.fn().mockResolvedValue(undefined);
    const realtimeMock = {
      publishOrderEvent: publishSpy,
    } as unknown as OrdersRealtimePublisher;

    const service = new OrdersService(repoMock, realtimeMock);

    await service.createOrder(makeActor('customer'), {
      orderType: 'takeaway',
      items: [
        {
          menuItemId: '44444444-4444-4444-8444-444444444444',
          quantity: 1,
        },
      ],
    });
    expect(publishSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        eventType: 'order_created',
        orderId: created.id,
        orderStatus: 'pending',
      }),
    );

    await service.confirmOrder(makeActor('receptionist'), created.id);
    expect(publishSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        eventType: 'order_confirmed',
        orderStatus: 'confirmed',
      }),
    );

    await service.startPreparation(makeActor('kitchen_staff'), created.id);
    expect(publishSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        eventType: 'preparation_started',
        orderStatus: 'preparing',
      }),
    );

    await service.cancelOrder(makeActor('manager'), created.id, {
      reason: 'طلب إلغاء قبل التحضير',
    });
    expect(publishSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        eventType: 'order_cancelled',
        orderStatus: 'cancelled',
      }),
    );
  });
});
