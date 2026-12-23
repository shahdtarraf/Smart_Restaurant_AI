import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertValidOrderItemTransition,
  assertValidOrderTransition,
  computeOrderSlaMetrics,
  resolveKitchenStation,
} from './orders-state-machine.js';

describe('Orders State Machine, Kitchen Station Routing & SLA Metrics', () => {
  it('يفرض الانتقالات المسموحة ويرفض القفز غير المصرح به وإلغاء الطلب بعد بدء التحضير', () => {
    // انتقالات صالحة لطلبات الصالة (dine_in)
    expect(() =>
      assertValidOrderTransition('pending', 'confirmed', 'dine_in'),
    ).not.toThrow();
    expect(() =>
      assertValidOrderTransition('confirmed', 'preparing', 'dine_in'),
    ).not.toThrow();
    expect(() =>
      assertValidOrderTransition('preparing', 'ready', 'dine_in'),
    ).not.toThrow();
    expect(() =>
      assertValidOrderTransition('ready', 'served', 'dine_in'),
    ).not.toThrow();
    expect(() =>
      assertValidOrderTransition('served', 'completed', 'dine_in'),
    ).not.toThrow();

    // طلبات الصالة لا يمكن إغلاقها مباشرة من ready -> completed دون served
    expect(() =>
      assertValidOrderTransition('ready', 'completed', 'dine_in'),
    ).toThrow(BadRequestException);

    // الطلبات السفرية (takeaway) يمكن إكمالها مباشرة عند تسليمها من ready -> completed
    expect(() =>
      assertValidOrderTransition('ready', 'completed', 'takeaway'),
    ).not.toThrow();

    // تكرار نفس الحالة يرفع 409 Conflict
    expect(() =>
      assertValidOrderTransition('confirmed', 'confirmed', 'dine_in'),
    ).toThrow(ConflictException);

    // منع بدء تحضير طلب ملغي أو تجاوز مراحل غير مسموحة
    expect(() =>
      assertValidOrderTransition('cancelled', 'preparing', 'takeaway'),
    ).toThrow(BadRequestException);
    expect(() =>
      assertValidOrderTransition('pending', 'ready', 'takeaway'),
    ).toThrow(BadRequestException);
    expect(() =>
      assertValidOrderTransition('confirmed', 'completed', 'takeaway'),
    ).toThrow(BadRequestException);

    // منع الإلغاء بعد بدء التحضير أو الإكمال (409 Conflict)
    for (const status of [
      'preparing',
      'ready',
      'served',
      'completed',
    ] as const) {
      expect(() =>
        assertValidOrderTransition(status, 'cancelled', 'dine_in'),
      ).toThrow(ConflictException);
    }
  });

  it('يتحقق من انتقالات حالة كل عنصر داخل الطلب (pending -> preparing -> ready -> served)', () => {
    expect(() =>
      assertValidOrderItemTransition('pending', 'preparing', 'preparing'),
    ).not.toThrow();
    expect(() =>
      assertValidOrderItemTransition('preparing', 'ready', 'preparing'),
    ).not.toThrow();
    expect(() =>
      assertValidOrderItemTransition('ready', 'served', 'ready'),
    ).not.toThrow();

    // لا يمكن تجهيز عنصر قبل بدء تحضير الطلب الأب
    expect(() =>
      assertValidOrderItemTransition('pending', 'ready', 'confirmed'),
    ).toThrow(BadRequestException);

    // لا يمكن تسليم عنصر غير جاهز
    expect(() =>
      assertValidOrderItemTransition('preparing', 'served', 'preparing'),
    ).toThrow(BadRequestException);

    // لا يمكن تعديل عناصر طلب منتهٍ أو ملغي
    expect(() =>
      assertValidOrderItemTransition('ready', 'served', 'completed'),
    ).toThrow(ConflictException);
    expect(() =>
      assertValidOrderItemTransition('pending', 'ready', 'cancelled'),
    ).toThrow(ConflictException);
  });

  it('يسند الأصناف إلى محطات المطبخ حتمياً عبر وسم station:<key> ثم slug الفئة ثم hot_kitchen', () => {
    // الوسم الصريح يتفوق دائماً على الفئة
    expect(resolveKitchenStation(['spicy', 'station:grill'], 'mains')).toBe(
      'grill',
    );
    expect(resolveKitchenStation(['station:desserts'], 'beverages')).toBe(
      'desserts',
    );

    // عند غياب وسم محطة صالح يعتمد على slug الفئة
    expect(resolveKitchenStation(['fresh'], 'beverages')).toBe('drinks');
    expect(resolveKitchenStation([], 'appetizers')).toBe('cold_kitchen');
    expect(resolveKitchenStation(null, 'bakery')).toBe('bakery');
    expect(resolveKitchenStation(['station:unknown_x'], 'grills')).toBe(
      'grill',
    );

    // القيمة الافتراضية الموثوقة
    expect(resolveKitchenStation(null, 'seasonal-specials')).toBe(
      'hot_kitchen',
    );
  });

  it('يحسب مؤشرات التأخير والـ SLA بدقة اعتماداً على الوقت المستهدف والحدود القابلة للتهيئة', () => {
    const baseMs = Date.parse('2026-12-19T12:00:00.000Z');

    // بعد 5 دقائق من هدف 20 دقيقة -> ضمن الوقت
    const onTime = computeOrderSlaMetrics({
      placedAt: '2026-12-19T12:00:00.000Z',
      prepStartedAt: '2026-12-19T12:00:00.000Z',
      readyAt: null,
      completedAt: null,
      cancelledAt: null,
      estimatedPrepMinutes: 20,
      orderStatus: 'preparing',
      warningThresholdPct: 80,
      criticalDelayMinutes: 5,
      nowMs: baseMs + 5 * 60_000,
    });
    expect(onTime.elapsedMinutes).toBe(5);
    expect(onTime.delayMinutes).toBe(0);
    expect(onTime.slaStatus).toBe('on_time');

    // بعد 17 دقيقة من هدف 20 دقيقة (>= 80% = 16 دقيقة) -> يقترب من التأخير
    const warning = computeOrderSlaMetrics({
      placedAt: '2026-12-19T12:00:00.000Z',
      prepStartedAt: '2026-12-19T12:00:00.000Z',
      readyAt: null,
      completedAt: null,
      cancelledAt: null,
      estimatedPrepMinutes: 20,
      orderStatus: 'preparing',
      warningThresholdPct: 80,
      criticalDelayMinutes: 5,
      nowMs: baseMs + 17 * 60_000,
    });
    expect(warning.slaStatus).toBe('warning');

    // بعد 24 دقيقة من هدف 20 دقيقة -> متأخر بـ 4 دقائق
    const delayed = computeOrderSlaMetrics({
      placedAt: '2026-12-19T12:00:00.000Z',
      prepStartedAt: '2026-12-19T12:00:00.000Z',
      readyAt: null,
      completedAt: null,
      cancelledAt: null,
      estimatedPrepMinutes: 20,
      orderStatus: 'preparing',
      warningThresholdPct: 80,
      criticalDelayMinutes: 5,
      nowMs: baseMs + 24 * 60_000,
    });
    expect(delayed.slaStatus).toBe('delayed');
    expect(delayed.delayMinutes).toBe(4);

    // الطلب المكتمل يجمّد التوقيت عند readyAt ولا يتصاعد مع مرور الوقت لاحقاً
    const completed = computeOrderSlaMetrics({
      placedAt: '2026-12-19T12:00:00.000Z',
      prepStartedAt: '2026-12-19T12:00:00.000Z',
      readyAt: '2026-12-19T12:12:00.000Z',
      completedAt: '2026-12-19T12:25:00.000Z',
      cancelledAt: null,
      estimatedPrepMinutes: 20,
      orderStatus: 'completed',
      warningThresholdPct: 80,
      criticalDelayMinutes: 5,
      nowMs: baseMs + 180 * 60_000,
    });
    expect(completed.elapsedMinutes).toBe(12);
    expect(completed.delayMinutes).toBe(0);
    expect(completed.slaStatus).toBe('on_time');
  });

  it('لا يُصفَّر زمن SLA عند الانتقال من مؤكد إلى قيد التحضير (ساعة أحادية الاتجاه)', () => {
    const baseMs = Date.parse('2026-12-19T12:00:00.000Z');
    const common = {
      placedAt: '2026-12-19T12:00:00.000Z',
      readyAt: null,
      completedAt: null,
      cancelledAt: null,
      estimatedPrepMinutes: 20,
      warningThresholdPct: 80,
      criticalDelayMinutes: 5,
      nowMs: baseMs + 25 * 60_000,
    };
    const confirmed = computeOrderSlaMetrics({
      ...common,
      prepStartedAt: null,
      orderStatus: 'confirmed',
    });
    const preparing = computeOrderSlaMetrics({
      ...common,
      prepStartedAt: '2026-12-19T12:24:00.000Z',
      orderStatus: 'preparing',
    });
    expect(confirmed.elapsedMinutes).toBe(25);
    expect(preparing.elapsedMinutes).toBe(25);
    expect(preparing.delayMinutes).toBe(5);
    expect(preparing.slaStatus).toBe('delayed');
  });
});
