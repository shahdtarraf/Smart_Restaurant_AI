import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AutomationService } from '../automation/automation.service.js';
import type { AppConfig } from '../config/configuration.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  OrdersRealtimePublisher,
  type OrderRealtimeBroadcastPayload,
} from './orders.realtime.js';
import {
  ORDERS_REPOSITORY,
  type OrdersRepository,
  type OrdersSlaConfig,
} from './orders.repository.js';
import type {
  CancelOrderDto,
  CreateOrderDto,
  KdsQueueQueryDto,
  ListOrdersQueryDto,
  TransitionOrderDto,
  UpdateOrderDto,
  UpdateOrderItemStatusDto,
  ValidateCartDto,
} from './orders.schemas.js';
import type {
  CartValidationResponseDto,
  DiningTableDto,
  KdsQueueResponseDto,
  OrderAuditEventDto,
  OrderDetailDto,
  OrderInventoryMovementDto,
  OrderSummaryDto,
  PaginatedResult,
} from './orders.types.js';

@Injectable()
export class OrdersService {
  constructor(
    @Inject(ORDERS_REPOSITORY)
    private readonly ordersRepo: OrdersRepository,
    private readonly realtimePublisher: OrdersRealtimePublisher,
    @Optional()
    private readonly configService?: ConfigService<AppConfig, true>,
    @Optional()
    private readonly notifications?: NotificationsService,
    @Optional()
    private readonly automation?: AutomationService,
  ) {}

  private getTaxRatePct(): number {
    return this.configService?.get('orders.defaultTaxRatePct', { infer: true }) ?? 0;
  }

  private getSlaConfig(): OrdersSlaConfig {
    return {
      warningThresholdPct:
        this.configService?.get('orders.kdsWarningThresholdPct', {
          infer: true,
        }) ?? 80,
      criticalDelayMinutes:
        this.configService?.get('orders.kdsCriticalDelayMinutes', {
          infer: true,
        }) ?? 5,
    };
  }

  private redactDetailForActor(
    actor: AuthenticatedUser,
    detail: OrderDetailDto,
  ): OrderDetailDto {
    if (actor.role === 'kitchen_staff') {
      return {
        ...detail,
        customerId: null,
        customerName: null,
      };
    }
    return detail;
  }

  private redactSummaryForActor(
    actor: AuthenticatedUser,
    summary: OrderSummaryDto,
  ): OrderSummaryDto {
    if (actor.role === 'kitchen_staff') {
      return {
        ...summary,
        customerId: null,
        customerName: null,
      };
    }
    return summary;
  }

  private async emitRealtimeEvent(
    eventType: OrderRealtimeBroadcastPayload['eventType'],
    order: Pick<OrderDetailDto, 'id' | 'orderNumber' | 'orderStatus'>,
  ): Promise<void> {
    await this.realtimePublisher.publishOrderEvent({
      eventId: randomUUID(),
      eventType,
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.orderStatus,
      timestamp: new Date().toISOString(),
    });
  }

  async listAvailableTables(): Promise<DiningTableDto[]> {
    return this.ordersRepo.listAvailableTables();
  }

  async validateCartPreview(
    dto: ValidateCartDto,
  ): Promise<CartValidationResponseDto> {
    return this.ordersRepo.validateCartPreview(dto, this.getTaxRatePct());
  }

  private notifyOrderDrivenLowStock(
    actor: AuthenticatedUser,
    orderId: string,
  ): void {
    if (!this.ordersRepo.findLowStockIngredientsForOrder) return;
    void this.ordersRepo
      .findLowStockIngredientsForOrder(orderId)
      .then((lowItems) => {
        for (const item of lowItems) {
          const isOut = item.stockStatus === 'out_of_stock';
          const eventType = isOut
            ? 'inventory.out_of_stock'
            : 'inventory.low_stock';
          if (this.notifications) {
            const notifSvc = this.notifications;
            void notifSvc.notifySafely(() =>
              notifSvc.dispatchToRoles({
                roles: ['inventory_officer', 'manager', 'owner'],
                type: isOut ? 'stockout_alert' : 'low_stock_alert',
                titleAr: isOut
                  ? `نفاد مكون بسبب الطلبات: ${item.nameAr}`
                  : `انخفاض مكون بسبب الطلبات: ${item.nameAr}`,
                messageAr: `الكمية المتاحة من "${item.nameAr}" أصبحت (${item.availableQty} ${item.unit}) مقابل الحد الأدنى (${item.minThreshold} ${item.unit}).`,
                priority: isOut ? 'urgent' : 'high',
                actionUrl: `/inventory/stock/${item.ingredientId}`,
                relatedEntityType: 'ingredient',
                relatedEntityId: item.ingredientId,
                domainEvent: eventType,
                dedupKey: `low-stock:${item.ingredientId}:${item.stockStatus}`,
                dedupWindowMinutes: 30,
              }),
            );
          }
          this.automation?.emitDomainEventSafely({
            eventType,
            entityType: 'ingredient',
            entityId: item.ingredientId,
            triggeredBy: actor.id,
            payload: {
              ingredientNameAr: item.nameAr,
              availableQty: item.availableQty,
              minThreshold: item.minThreshold,
              unit: item.unit,
              stockStatus: item.stockStatus,
              orderId,
            },
          });
        }
      })
      .catch(() => undefined);
  }

  async createOrder(
    actor: AuthenticatedUser,
    dto: CreateOrderDto,
  ): Promise<OrderDetailDto> {
    const created = await this.ordersRepo.createOrderAtomic({
      actor,
      dto,
      taxRatePct: this.getTaxRatePct(),
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_created', created);
    this.notifyOrderDrivenLowStock(actor, created.id);
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['kitchen_staff', 'manager'],
          type: 'order_update',
          titleAr: `طلب جديد: ${created.orderNumber}`,
          messageAr: `تم إنشاء طلب جديد (${created.orderType === 'dine_in' ? 'صالة' : 'سفري'}) يحتوي على ${created.items.length} أصناف.`,
          priority: 'normal',
          actionUrl: `/orders/${created.id}`,
          relatedEntityType: 'order',
          relatedEntityId: created.id,
          domainEvent: 'order.created',
          dedupKey: `order-created:${created.id}`,
        }),
      );
    }
    this.automation?.emitDomainEventSafely({
      eventType: 'order.created',
      entityType: 'order',
      entityId: created.id,
      idempotencyKey: `order.created:${created.id}`,
      triggeredBy: actor.id,
      payload: {
        orderNumber: created.orderNumber,
        orderType: created.orderType,
        totalAmount: created.totalAmount,
      },
    });
    return this.redactDetailForActor(actor, created);
  }

  async updatePendingOrder(
    actor: AuthenticatedUser,
    orderId: string,
    dto: UpdateOrderDto,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.updatePendingOrder({
      actor,
      orderId,
      dto,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_updated', updated);
    return this.redactDetailForActor(actor, updated);
  }

  async confirmOrder(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.confirmOrder({
      actor,
      orderId,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_confirmed', updated);
    return this.redactDetailForActor(actor, updated);
  }

  async startPreparation(
    actor: AuthenticatedUser,
    orderId: string,
    dto?: TransitionOrderDto,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.startPreparationAtomic({
      actor,
      orderId,
      assignedChefId: dto?.assignedChefId ?? null,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('preparation_started', updated);
    this.notifyOrderDrivenLowStock(actor, updated.id);
    if (this.notifications && updated.customerId) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.createNotification({
          userId: updated.customerId!,
          type: 'order_update',
          titleAr: `بدأ تحضير طلبك: ${updated.orderNumber}`,
          messageAr: `فريق المطبخ بدأ بتحضير طلبك ${updated.orderNumber} (الوقت التقديري ${updated.estimatedPrepMinutes} دقيقة).`,
          priority: 'normal',
          actionUrl: `/orders/${updated.id}`,
          relatedEntityType: 'order',
          relatedEntityId: updated.id,
          domainEvent: 'order.preparing',
          dedupKey: `order-preparing:${updated.id}`,
        }),
      );
    }
    return this.redactDetailForActor(actor, updated);
  }

  async updateOrderItemStatus(
    actor: AuthenticatedUser,
    orderId: string,
    itemId: string,
    dto: UpdateOrderItemStatusDto,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.updateOrderItemStatus({
      actor,
      orderId,
      itemId,
      status: dto.status,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_item_updated', updated);
    return this.redactDetailForActor(actor, updated);
  }

  async markOrderReady(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.markOrderReady({
      actor,
      orderId,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_ready', updated);
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(async () => {
        if (updated.customerId) {
          await notifSvc.createNotification({
            userId: updated.customerId,
            type: 'order_update',
            titleAr: `طلبك جاهز: ${updated.orderNumber}`,
            messageAr: `الطلب ${updated.orderNumber} أصبح جاهزاً للتقديم أو الاستلام.`,
            priority: 'high',
            actionUrl: `/orders/${updated.id}`,
            relatedEntityType: 'order',
            relatedEntityId: updated.id,
            domainEvent: 'order.ready',
            dedupKey: `order-ready:${updated.id}`,
          });
        }
        await notifSvc.dispatchToRoles({
          roles: ['receptionist', 'manager'],
          type: 'order_update',
          titleAr: `طلب جاهز للتقديم: ${updated.orderNumber}`,
          messageAr: `أصبح الطلب ${updated.orderNumber} جاهزاً من المطبخ.`,
          priority: 'high',
          actionUrl: `/orders/${updated.id}`,
          relatedEntityType: 'order',
          relatedEntityId: updated.id,
          domainEvent: 'order.ready',
          dedupKey: `order-ready:${updated.id}`,
        });
      });
    }
    this.automation?.emitDomainEventSafely({
      eventType: 'order.ready',
      entityType: 'order',
      entityId: updated.id,
      idempotencyKey: `order.ready:${updated.id}`,
      triggeredBy: actor.id,
      payload: { orderNumber: updated.orderNumber, orderStatus: updated.orderStatus },
    });
    return this.redactDetailForActor(actor, updated);
  }

  async serveOrder(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.serveOrder({
      actor,
      orderId,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_served', updated);
    if (this.notifications && updated.customerId) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.createNotification({
          userId: updated.customerId!,
          type: 'order_update',
          titleAr: `تم تسليم طلبك ${updated.orderNumber}`,
          messageAr: `نتمنى لك وجبة شهية! يمكنك الآن تقييم الأصناف والخدمة من صفحة الطلب.`,
          priority: 'normal',
          actionUrl: `/orders/${updated.id}`,
          relatedEntityType: 'order',
          relatedEntityId: updated.id,
          domainEvent: 'order.served',
          dedupKey: `order-served:${updated.id}`,
        }),
      );
    }
    return this.redactDetailForActor(actor, updated);
  }

  async completeOrder(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.completeOrder({
      actor,
      orderId,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_completed', updated);
    this.automation?.emitDomainEventSafely({
      eventType: 'order.completed',
      entityType: 'order',
      entityId: updated.id,
      idempotencyKey: `order.completed:${updated.id}`,
      triggeredBy: actor.id,
      payload: {
        orderNumber: updated.orderNumber,
        totalAmount: updated.totalAmount,
      },
    });
    return this.redactDetailForActor(actor, updated);
  }

  async cancelOrder(
    actor: AuthenticatedUser,
    orderId: string,
    dto: CancelOrderDto,
  ): Promise<OrderDetailDto> {
    const updated = await this.ordersRepo.cancelOrderAtomic({
      actor,
      orderId,
      reason: dto.reason,
      slaConfig: this.getSlaConfig(),
    });
    await this.emitRealtimeEvent('order_cancelled', updated);
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['kitchen_staff', 'manager'],
          type: 'order_update',
          titleAr: `إلغاء الطلب ${updated.orderNumber}`,
          messageAr: `تم إلغاء الطلب ${updated.orderNumber}. السبب: ${dto.reason}`,
          priority: 'high',
          actionUrl: `/orders/${updated.id}`,
          relatedEntityType: 'order',
          relatedEntityId: updated.id,
          domainEvent: 'order.cancelled',
          dedupKey: `order-cancelled:${updated.id}`,
        }),
      );
    }
    return this.redactDetailForActor(actor, updated);
  }

  async listOrders(
    actor: AuthenticatedUser,
    query: ListOrdersQueryDto,
  ): Promise<PaginatedResult<OrderSummaryDto>> {
    const page = await this.ordersRepo.listOrders({
      actor,
      query,
      slaConfig: this.getSlaConfig(),
    });
    return {
      ...page,
      items: page.items.map((item) => this.redactSummaryForActor(actor, item)),
    };
  }

  async getOrderDetail(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderDetailDto> {
    const detail = await this.ordersRepo.getOrderDetail({
      actor,
      orderId,
      slaConfig: this.getSlaConfig(),
    });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب غير موجود',
      });
    }
    return this.redactDetailForActor(actor, detail);
  }

  async getOrderAudit(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<{
    orderId: string;
    orderNumber: string;
    auditEvents: OrderAuditEventDto[];
    inventoryMovements: OrderInventoryMovementDto[];
  }> {
    const audit = await this.ordersRepo.getOrderAudit({ actor, orderId });
    if (!audit) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب غير موجود',
      });
    }
    return audit;
  }

  async listKdsQueue(query: KdsQueueQueryDto): Promise<KdsQueueResponseDto> {
    const queue = await this.ordersRepo.listKdsQueue({
      query,
      slaConfig: this.getSlaConfig(),
    });

    const delayedActiveIds = queue.orders
      .filter(
        (o) =>
          o.slaStatus === 'delayed' &&
          ['pending', 'confirmed', 'preparing'].includes(o.orderStatus),
      )
      .map((o) => o.id);

    if (
      delayedActiveIds.length > 0 &&
      this.notifications &&
      this.ordersRepo.findOrderCustomersByIds
    ) {
      const notifSvc = this.notifications;
      void this.ordersRepo
        .findOrderCustomersByIds(delayedActiveIds)
        .then(async (delayedRows) => {
          for (const d of delayedRows) {
            if (d.customerId) {
              await notifSvc.notifySafely(() =>
                notifSvc.createNotification({
                  userId: d.customerId!,
                  type: 'order_delay_sla',
                  titleAr: `اعتذار عن تأخر تحضير الطلب ${d.orderNumber}`,
                  messageAr: `نعتذر عن التأخير الطفيف في تجهيز طلبك (${d.delayMinutes} دقيقة فوق الوقت المقدر بسبب ضغط المطبخ). فريق الخدمة يتابع طلبك أولاً بأول.`,
                  priority: 'high',
                  actionUrl: `/orders/${d.orderId}`,
                  relatedEntityType: 'order',
                  relatedEntityId: d.orderId,
                  domainEvent: 'order.delayed',
                  dedupKey: `order-delayed-customer:${d.orderId}`,
                  dedupWindowMinutes: 60,
                }),
              );
            }
            await notifSvc.notifySafely(() =>
              notifSvc.dispatchToRoles({
                roles: ['receptionist', 'manager'],
                type: 'order_delay_sla',
                titleAr: `تنبيه تأخر طلب عن SLA: ${d.orderNumber}`,
                messageAr: `تجاوز الطلب ${d.orderNumber} وقت التحضير المقدر بـ ${d.delayMinutes} دقيقة؛ يرجى المتابعة الفورية مع المطبخ والزبون.`,
                priority: 'urgent',
                actionUrl: `/orders/${d.orderId}`,
                relatedEntityType: 'order',
                relatedEntityId: d.orderId,
                domainEvent: 'order.delayed',
                dedupKey: `order-delayed-staff:${d.orderId}`,
                dedupWindowMinutes: 30,
              }),
            );
          }
        })
        .catch(() => undefined);
    }

    return queue;
  }
}
