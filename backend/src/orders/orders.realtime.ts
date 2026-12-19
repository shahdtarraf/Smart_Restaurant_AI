import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.module.js';
import type { OrderLifecycleStatus } from './orders.types.js';

export interface OrderRealtimeBroadcastPayload {
  eventId: string;
  eventType:
    | 'order_created'
    | 'order_updated'
    | 'order_confirmed'
    | 'preparation_started'
    | 'order_item_updated'
    | 'order_ready'
    | 'order_served'
    | 'order_completed'
    | 'order_cancelled';
  orderId: string;
  orderNumber: string;
  orderStatus: OrderLifecycleStatus;
  timestamp: string;
}

export const KDS_REALTIME_CHANNEL = 'kds-orders-feed';

export function getOrderTrackingChannelName(orderId: string): string {
  return `order-tracking:${orderId}`;
}

/**
 * ناشر إشعارات البث اللحظي عبر Supabase Realtime Broadcast:
 * - يرسل حمولة تشغيلية مختصرة خالية من أي بيانات حساسة (PII / تكاليف).
 * - يعمل بأسلوب Fail-Safe: أي انقطاع في البث لا يُفشل المعاملة البنكية/المخزنية المحفوظة في PostgreSQL.
 */
@Injectable()
export class OrdersRealtimePublisher {
  private readonly logger = new Logger(OrdersRealtimePublisher.name);

  constructor(private readonly database: DatabaseService) {}

  async publishOrderEvent(payload: OrderRealtimeBroadcastPayload): Promise<void> {
    const supabase = this.database.supabase;
    if (!supabase) return;

    await Promise.allSettled([
      this.sendOnChannel(KDS_REALTIME_CHANNEL, payload),
      this.sendOnChannel(
        getOrderTrackingChannelName(payload.orderId),
        payload,
      ),
    ]);
  }

  private async sendOnChannel(
    channelName: string,
    payload: OrderRealtimeBroadcastPayload,
  ): Promise<void> {
    const supabase = this.database.supabase;
    if (!supabase) return;

    try {
      const channel = supabase.channel(channelName);
      await Promise.race([
        channel.send({
          type: 'broadcast',
          event: 'order_changed',
          payload,
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]);
      await supabase.removeChannel(channel).catch(() => undefined);
    } catch (err) {
      this.logger.warn(
        `Realtime broadcast warning on ${channelName}: ${(err as Error).message}`,
      );
    }
  }
}
