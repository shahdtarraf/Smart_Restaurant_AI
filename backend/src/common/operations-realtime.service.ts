import { randomUUID } from 'node:crypto';
import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.module.js';

export type OperationsRealtimeDomain =
  | 'tables'
  | 'reservations'
  | 'waitlist'
  | 'billing'
  | 'notifications'
  | 'staff'
  | 'automation';

export type OperationsRealtimeEventType =
  | 'table_created'
  | 'table_updated'
  | 'table_status_changed'
  | 'table_layout_updated'
  | 'reservation_created'
  | 'reservation_confirmed'
  | 'reservation_updated'
  | 'reservation_cancelled'
  | 'reservation_seated'
  | 'reservation_completed'
  | 'reservation_no_show'
  | 'waitlist_created'
  | 'waitlist_updated'
  | 'waitlist_position_changed'
  | 'waitlist_notified'
  | 'waitlist_seated'
  | 'waitlist_cancelled'
  | 'waitlist_no_show'
  | 'invoice_created'
  | 'payment_recorded'
  | 'payment_failed'
  | 'invoice_paid'
  | 'payment_refunded'
  | 'invoice_voided'
  | 'notification_created'
  | 'notification_read'
  | 'notifications_all_read'
  | 'notification_retry_delivered'
  | 'shift_created'
  | 'shift_updated'
  | 'shift_cancelled'
  | 'schedule_published'
  | 'shift_swap_requested'
  | 'shift_swap_updated'
  | 'automation_executed';

/**
 * حمولة البث اللحظي الخالية من البيانات الحساسة (لا أرقام هواتف أو بريد أو مبالغ شخصية حساسة):
 * تُستخدم لإشعار الواجهات المخولة بإعادة جلب الحالة المرجعية من الخادم (Backend Source of Truth).
 */
export interface OperationsRealtimePayload {
  eventId: string;
  domain: OperationsRealtimeDomain;
  eventType: OperationsRealtimeEventType;
  entityId: string;
  referenceCode?: string | null;
  status?: string | null;
  timestamp: string;
}

export const TABLES_REALTIME_CHANNEL = 'frontdesk-tables-feed';
export const RESERVATIONS_REALTIME_CHANNEL = 'frontdesk-reservations-feed';
export const WAITLIST_REALTIME_CHANNEL = 'frontdesk-waitlist-feed';
export const BILLING_REALTIME_CHANNEL = 'frontdesk-billing-feed';
export const STAFF_REALTIME_CHANNEL = 'operations-staff-feed';
export const AUTOMATION_REALTIME_CHANNEL = 'management-automation-feed';

export function getCustomerDomainChannel(
  domain: 'reservations' | 'waitlist' | 'billing',
  customerId: string,
): string {
  return `customer-${domain}:${customerId}`;
}

export function getUserNotificationsChannel(userId: string): string {
  return `user-notifications:${userId}`;
}

@Injectable()
export class OperationsRealtimePublisher {
  private readonly logger = new Logger(OperationsRealtimePublisher.name);

  constructor(private readonly database: DatabaseService) {}

  async publish(params: {
    domain: OperationsRealtimeDomain;
    eventType: OperationsRealtimeEventType;
    entityId: string;
    referenceCode?: string | null;
    status?: string | null;
    customerId?: string | null;
    extraChannels?: string[];
  }): Promise<void> {
    const supabase = this.database.supabase;
    if (!supabase) return;

    const payload: OperationsRealtimePayload = {
      eventId: randomUUID(),
      domain: params.domain,
      eventType: params.eventType,
      entityId: params.entityId,
      referenceCode: params.referenceCode ?? null,
      status: params.status ?? null,
      timestamp: new Date().toISOString(),
    };

    const channels = new Set<string>();
    if (params.domain === 'tables') channels.add(TABLES_REALTIME_CHANNEL);
    if (params.domain === 'reservations') {
      channels.add(RESERVATIONS_REALTIME_CHANNEL);
      if (params.customerId) {
        channels.add(getCustomerDomainChannel('reservations', params.customerId));
      }
    }
    if (params.domain === 'waitlist') {
      channels.add(WAITLIST_REALTIME_CHANNEL);
      if (params.customerId) {
        channels.add(getCustomerDomainChannel('waitlist', params.customerId));
      }
    }
    if (params.domain === 'billing') {
      channels.add(BILLING_REALTIME_CHANNEL);
      if (params.customerId) {
        channels.add(getCustomerDomainChannel('billing', params.customerId));
      }
    }
    if (params.domain === 'notifications' && params.customerId) {
      channels.add(getUserNotificationsChannel(params.customerId));
    }
    if (params.domain === 'staff') {
      channels.add(STAFF_REALTIME_CHANNEL);
      if (params.customerId) {
        channels.add(getUserNotificationsChannel(params.customerId));
      }
    }
    if (params.domain === 'automation') {
      channels.add(AUTOMATION_REALTIME_CHANNEL);
    }
    for (const extra of params.extraChannels ?? []) {
      channels.add(extra);
    }

    await Promise.allSettled(
      [...channels].map((ch) => this.sendOnChannel(ch, payload)),
    );
  }

  private async sendOnChannel(
    channelName: string,
    payload: OperationsRealtimePayload,
  ): Promise<void> {
    const supabase = this.database.supabase;
    if (!supabase) return;

    try {
      const channel = supabase.channel(channelName);
      await Promise.race([
        channel.send({
          type: 'broadcast',
          event: 'domain_changed',
          payload,
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]);
      await supabase.removeChannel(channel).catch(() => undefined);
    } catch (err) {
      this.logger.warn(
        `Operations realtime broadcast warning on ${channelName}: ${(err as Error).message}`,
      );
    }
  }
}

@Global()
@Module({
  providers: [OperationsRealtimePublisher],
  exports: [OperationsRealtimePublisher],
})
export class OperationsRealtimeModule {}
