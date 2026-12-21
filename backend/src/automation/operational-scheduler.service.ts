import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AutomationService } from './automation.service.js';

/**
 * مجدول العمليات الدورية الداخلي (يعمل تلقائياً في بيئة التشغيل الحية ويتوقف تلقائياً في اختبارات Vitest):
 * - تذكير الحجوزات قبل ساعة (UC-08 / AD-4)
 * - معالجة No-Show بعد انقضاء فترة السماح وتحرير الطاولة وترقية قائمة الانتظار
 * - معالجة انتهاء مهلة استدعاء قائمة الانتظار
 * - تذكير الإشعارات غير المقروءة بعد ساعة وإعادة محاولة الإشعارات الفاشلة (UC-13 / AD-6)
 */
@Injectable()
export class OperationalSchedulerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(OperationalSchedulerService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTickRunning = false;

  constructor(
    private readonly automation: AutomationService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    const isTestEnv =
      process.env.NODE_ENV === 'test' ||
      Boolean(process.env.VITEST) ||
      process.env.OPERATIONAL_SCHEDULER_ENABLED === 'false';

    if (isTestEnv) {
      return;
    }

    // دورة خفيفة كل 5 دقائق (مع unref حتى لا تمنع إغلاق العملية)
    this.timer = setInterval(() => {
      void this.runScheduledSweep();
    }, 5 * 60_000);
    this.timer.unref();
    this.logger.log(
      'OperationalSchedulerService active (5m sweep: reminders, no-shows, waitlist expiry, unread alerts).',
    );
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runScheduledSweep(): Promise<void> {
    if (this.isTickRunning) return;
    this.isTickRunning = true;
    try {
      const dueReminders = await this.automation.getDueReservationReminders(60);
      for (const item of dueReminders) {
        await this.automation.markReservationReminded({
          idempotencyKey: `auto-sched-reminder:${item.reservationId}`,
          reservationId: item.reservationId,
          workflowName: 'internal_reservation_reminder_sweep',
          notifyInApp: item.eligibleForInAppReminder,
        });
      }

      await this.automation.processOverdueNoShows(null);
      await this.automation.processExpiredWaitlistHolds(null);
      await this.notifications.processUnreadReminders(60);
      await this.notifications.retryFailedNotifications();
    } catch (err) {
      this.logger.warn(
        `Scheduled operational sweep warning (non-fatal): ${(err as Error).message}`,
      );
    } finally {
      this.isTickRunning = false;
    }
  }
}
