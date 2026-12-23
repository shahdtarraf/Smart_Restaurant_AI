import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  KITCHEN_STATIONS,
  type KitchenStation,
  ORDER_STATUS_LABELS_AR,
  type OrderItemStatus,
  type OrderLifecycleStatus,
  type OrderType,
  type SlaStatus,
} from './orders.types.js';

export const ALLOWED_ORDER_TRANSITIONS: Record<
  OrderLifecycleStatus,
  readonly OrderLifecycleStatus[]
> = {
  pending: ['confirmed', 'preparing', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready'],
  ready: ['served', 'completed'],
  served: ['completed'],
  completed: [],
  cancelled: [],
};

const CATEGORY_SLUG_TO_STATION: Record<string, KitchenStation> = {
  grills: 'grill',
  grill: 'grill',
  appetizers: 'cold_kitchen',
  salads: 'cold_kitchen',
  cold: 'cold_kitchen',
  bakery: 'bakery',
  oven: 'bakery',
  beverages: 'drinks',
  drinks: 'drinks',
  desserts: 'desserts',
  sweets: 'desserts',
  mains: 'hot_kitchen',
  hot: 'hot_kitchen',
};

/**
 * يتحقق من صحة الانتقال في دورة حياة الطلب وفق طبيعة الطلب (صالة / سفري):
 * - يُمنع الانتقال من الحالات النهائية (completed / cancelled).
 * - لا يُسمح لطلبات الصالة (dine_in) بالانتقال مباشرة من ready إلى completed دون المرور بحالة التسليم (served).
 * - لا يُسمح بالإلغاء بعد بدء التحضير واستهلاك المخزون (preparing+).
 */
export function assertValidOrderTransition(
  fromStatus: OrderLifecycleStatus,
  toStatus: OrderLifecycleStatus,
  orderType: OrderType,
): void {
  if (fromStatus === toStatus) {
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'ORDER_ALREADY_IN_TARGET_STATUS',
      currentStatus: fromStatus,
      targetStatus: toStatus,
      message: `الطلب بالفعل في حالة (${ORDER_STATUS_LABELS_AR[fromStatus]})`,
    });
  }

  const allowed = ALLOWED_ORDER_TRANSITIONS[fromStatus] ?? [];
  if (!allowed.includes(toStatus)) {
    if (
      toStatus === 'cancelled' &&
      ['preparing', 'ready', 'served', 'completed'].includes(fromStatus)
    ) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'CANNOT_CANCEL_AFTER_PREPARATION_STARTED',
        currentStatus: fromStatus,
        message:
          'لا يمكن إلغاء الطلب تلقائياً بعد بدء التحضير أو استهلاك مكونات المخزون؛ يجب معالجة أي فاقد عبر شاشة الهدر والتسويات المخزنية.',
      });
    }

    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'INVALID_ORDER_STATE_TRANSITION',
      currentStatus: fromStatus,
      targetStatus: toStatus,
      message: `انتقال غير مسموح في حالة الطلب من (${ORDER_STATUS_LABELS_AR[fromStatus]}) إلى (${ORDER_STATUS_LABELS_AR[toStatus]})`,
    });
  }

  if (
    orderType === 'dine_in' &&
    fromStatus === 'ready' &&
    toStatus === 'completed'
  ) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'DINE_IN_REQUIRES_SERVED_BEFORE_COMPLETION',
      message:
        'طلبات الصالة (Dine-in) يجب أن تمر بحالة "تم التقديم" (served) قبل إغلاقها كمكتملة (completed).',
    });
  }
}

export function assertValidOrderItemTransition(
  fromStatus: OrderItemStatus,
  toStatus: 'preparing' | 'ready' | 'served',
  parentOrderStatus: OrderLifecycleStatus,
): void {
  if (parentOrderStatus === 'cancelled' || parentOrderStatus === 'completed') {
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'ORDER_IS_TERMINAL',
      message: 'لا يمكن تعديل حالة عناصر طلب مكتمل أو ملغي',
    });
  }

  if (toStatus === 'preparing') {
    if (parentOrderStatus !== 'preparing') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'ORDER_NOT_IN_PREPARATION',
        message:
          'يجب بدء تحضير الطلب (لتفعيل خصم المخزون الذري) قبل تعليم أصنافه كقيد التحضير.',
      });
    }
    if (fromStatus === 'preparing') {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'ORDER_ITEM_ALREADY_PREPARING',
        message: 'هذا الصنف قيد التحضير بالفعل',
      });
    }
    if (fromStatus === 'ready' || fromStatus === 'served') {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'ORDER_ITEM_ALREADY_READY',
        message: 'لا يمكن إعادة صنف جاهز أو مُسلَّم إلى حالة التحضير',
      });
    }
    if (fromStatus === 'cancelled') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'ORDER_ITEM_CANCELLED',
        message: 'لا يمكن تحضير صنف ملغي',
      });
    }
    return;
  }

  if (toStatus === 'ready') {
    if (parentOrderStatus !== 'preparing') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'ORDER_NOT_IN_PREPARATION',
        message:
          'يجب بدء تحضير الطلب (لتفعيل خصم المخزون الذري) قبل تعليم أصنافه كجاهزة.',
      });
    }
    if (fromStatus === 'ready' || fromStatus === 'served') {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'ORDER_ITEM_ALREADY_READY',
        message: 'هذا الصنف مُعلَّم بالفعل كجاهز للتقديم',
      });
    }
    if (fromStatus === 'cancelled') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'ORDER_ITEM_CANCELLED',
        message: 'لا يمكن تجهيز صنف ملغي',
      });
    }
    return;
  }

  if (toStatus === 'served') {
    if (fromStatus !== 'ready') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'ORDER_ITEM_NOT_READY',
        message: 'لا يمكن تسليم صنف قبل تعليمه كجاهز من المطبخ',
      });
    }
  }
}

/**
 * توزيع حتمي لعناصر الطلب على محطات المطبخ بالاعتماد على إعدادات الصنف وفئته:
 * 1. وسم صريح داخل menu_items.tags بصيغة station:<station_key>
 * 2. خريطة فئة القائمة (menu_categories.slug -> KitchenStation)
 * 3. المحطة الافتراضية hot_kitchen
 */
export function resolveKitchenStation(
  tags: readonly string[] | null | undefined,
  categorySlug: string | null | undefined,
): KitchenStation {
  if (Array.isArray(tags)) {
    for (const rawTag of tags) {
      const normalized = rawTag.trim().toLowerCase();
      if (normalized.startsWith('station:')) {
        const candidate = normalized.slice('station:'.length).trim();
        if ((KITCHEN_STATIONS as readonly string[]).includes(candidate)) {
          return candidate as KitchenStation;
        }
      }
    }
  }

  const cleanSlug = (categorySlug ?? '').trim().toLowerCase();
  if (cleanSlug && CATEGORY_SLUG_TO_STATION[cleanSlug]) {
    return CATEGORY_SLUG_TO_STATION[cleanSlug];
  }

  return 'hot_kitchen';
}

export function computeOrderSlaMetrics(params: {
  placedAt: string;
  prepStartedAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  estimatedPrepMinutes: number;
  orderStatus: OrderLifecycleStatus;
  warningThresholdPct: number;
  criticalDelayMinutes: number;
  nowMs?: number;
}): {
  elapsedMinutes: number;
  delayMinutes: number;
  slaStatus: SlaStatus;
} {
  // الساعة أحادية الاتجاه: تبدأ دائماً من وقت إنشاء الطلب ولا تُصفَّر عند بدء التحضير.
  const startIso = params.placedAt;
  const startMs = Date.parse(startIso);
  const nowMs = params.nowMs ?? Date.now();

  let endMs = nowMs;
  if (
    params.orderStatus === 'ready' ||
    params.orderStatus === 'served' ||
    params.orderStatus === 'completed'
  ) {
    const readyMs = params.readyAt ? Date.parse(params.readyAt) : NaN;
    const compMs = params.completedAt ? Date.parse(params.completedAt) : NaN;
    if (Number.isFinite(readyMs)) endMs = readyMs;
    else if (Number.isFinite(compMs)) endMs = compMs;
  } else if (params.orderStatus === 'cancelled' && params.cancelledAt) {
    const cancelMs = Date.parse(params.cancelledAt);
    if (Number.isFinite(cancelMs)) endMs = cancelMs;
  }

  if (!Number.isFinite(startMs)) {
    return { elapsedMinutes: 0, delayMinutes: 0, slaStatus: 'on_time' };
  }

  const elapsedMinutes = Math.max(
    0,
    Math.round(((endMs - startMs) / 60_000) * 10) / 10,
  );
  const target = Math.max(1, params.estimatedPrepMinutes);
  const delayMinutes = Math.max(
    0,
    Math.round((elapsedMinutes - target) * 10) / 10,
  );

  if (
    params.orderStatus === 'completed' ||
    params.orderStatus === 'cancelled' ||
    params.orderStatus === 'served'
  ) {
    return {
      elapsedMinutes,
      delayMinutes,
      slaStatus: delayMinutes > 0 ? 'delayed' : 'on_time',
    };
  }

  const warningFloor = (target * params.warningThresholdPct) / 100;
  let slaStatus: SlaStatus = 'on_time';
  if (elapsedMinutes > target) {
    slaStatus = 'delayed';
  } else if (
    elapsedMinutes >= warningFloor ||
    target - elapsedMinutes <= Math.min(2, params.criticalDelayMinutes)
  ) {
    slaStatus = 'warning';
  }

  return { elapsedMinutes, delayMinutes, slaStatus };
}
