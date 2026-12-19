import { ConflictException } from '@nestjs/common';
import {
  RESERVATION_STATUS_LABELS_AR,
  type ReservationStatus,
} from './reservations.types.js';

const ALLOWED_RESERVATION_TRANSITIONS: Record<
  ReservationStatus,
  readonly ReservationStatus[]
> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['reminded', 'seated', 'cancelled', 'no_show'],
  reminded: ['seated', 'cancelled', 'no_show'],
  seated: ['completed'],
  completed: [],
  cancelled: [],
  no_show: [],
};

export function canTransitionReservationStatus(
  from: ReservationStatus,
  to: ReservationStatus,
): boolean {
  return ALLOWED_RESERVATION_TRANSITIONS[from].includes(to);
}

export function assertValidReservationTransition(
  from: ReservationStatus,
  to: ReservationStatus,
): void {
  if (!canTransitionReservationStatus(from, to)) {
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'INVALID_RESERVATION_TRANSITION',
      message: `لا يمكن نقل الحجز من حالة "${RESERVATION_STATUS_LABELS_AR[from]}" إلى "${RESERVATION_STATUS_LABELS_AR[to]}" وفق قواعد دورة الحياة`,
    });
  }
}

/**
 * يتحقق من انتهاء فترة السماح قبل السماح بتسجيل عدم الحضور (No-Show).
 */
export function assertGracePeriodElapsedForNoShow(params: {
  reservedFromIso: string;
  gracePeriodMinutes: number;
  serverNowMs: number;
}): void {
  const startMs = Date.parse(params.reservedFromIso);
  const graceDeadlineMs = startMs + params.gracePeriodMinutes * 60_000;
  if (params.serverNowMs < graceDeadlineMs) {
    const remainingMin = Math.ceil((graceDeadlineMs - params.serverNowMs) / 60_000);
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'NO_SHOW_GRACE_PERIOD_NOT_ELAPSED',
      message: `لا يمكن تسجيل عدم الحضور قبل انقضاء فترة السماح المحددة (${params.gracePeriodMinutes} دقيقة بعد موعد الحجز؛ المتبقي نحو ${remainingMin} دقيقة)`,
    });
  }
}

const GUEST_META_PREFIX = '[[GUEST_META:';
const GUEST_META_REGEX = /\n?\[\[GUEST_META:(\{.*?\})\]\]\s*$/;

export interface ReservationStoredMeta {
  isGuest: boolean;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}

export interface ParsedReservationSpecialRequests {
  specialRequests: string | null;
  meta: ReservationStoredMeta;
}

export function parseReservationSpecialRequests(
  raw: string | null | undefined,
): ParsedReservationSpecialRequests {
  if (!raw || raw.trim() === '') {
    return { specialRequests: null, meta: { isGuest: false } };
  }
  const match = GUEST_META_REGEX.exec(raw);
  if (!match) {
    return { specialRequests: raw.trim(), meta: { isGuest: false } };
  }
  const cleanSpecial = raw.slice(0, match.index).trim();
  try {
    const parsed = JSON.parse(match[1]) as Partial<ReservationStoredMeta>;
    return {
      specialRequests: cleanSpecial !== '' ? cleanSpecial : null,
      meta: {
        isGuest: Boolean(parsed.isGuest),
        name:
          typeof parsed.name === 'string' && parsed.name.trim() !== ''
            ? parsed.name.trim()
            : null,
        phone:
          typeof parsed.phone === 'string' && parsed.phone.trim() !== ''
            ? parsed.phone.trim()
            : null,
        email:
          typeof parsed.email === 'string' && parsed.email.trim() !== ''
            ? parsed.email.trim()
            : null,
        notes:
          typeof parsed.notes === 'string' && parsed.notes.trim() !== ''
            ? parsed.notes.trim()
            : null,
      },
    };
  } catch {
    return {
      specialRequests: cleanSpecial !== '' ? cleanSpecial : null,
      meta: { isGuest: false },
    };
  }
}

export function serializeReservationSpecialRequests(params: {
  specialRequests?: string | null;
  meta: ReservationStoredMeta;
}): string | null {
  const cleanSpecial =
    params.specialRequests && params.specialRequests.trim() !== ''
      ? params.specialRequests.trim()
      : '';
  const hasMeta =
    params.meta.isGuest ||
    Boolean(params.meta.notes) ||
    Boolean(params.meta.phone) ||
    Boolean(params.meta.email) ||
    Boolean(params.meta.name);

  if (!hasMeta) {
    return cleanSpecial !== '' ? cleanSpecial : null;
  }

  const compact: Record<string, unknown> = { isGuest: params.meta.isGuest };
  if (params.meta.name) compact.name = params.meta.name.trim();
  if (params.meta.phone) compact.phone = params.meta.phone.trim();
  if (params.meta.email) compact.email = params.meta.email.trim().toLowerCase();
  if (params.meta.notes) compact.notes = params.meta.notes.trim();

  const tag = `${GUEST_META_PREFIX}${JSON.stringify(compact)}]]`;
  return cleanSpecial ? `${cleanSpecial}\n${tag}` : tag;
}
