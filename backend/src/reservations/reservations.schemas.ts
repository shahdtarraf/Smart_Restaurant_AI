import Joi from 'joi';
import { TABLE_ZONES, type TableZone } from '../tables/tables.types.js';
import {
  RESERVATION_STATUSES,
  type ReservationStatus,
} from './reservations.types.js';

export interface CreateReservationDto {
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  partySize: number;
  preferredZone?: TableZone;
  tableId?: string | null;
  autoAssignTable?: boolean;
  reservedFrom?: string;
  reservedUntil?: string;
  reservationDate?: string;
  startTime?: string;
  durationMinutes?: number;
  gracePeriodMinutes?: number;
  specialRequests?: string | null;
  reservationNotes?: string | null;
  initialStatus?: 'pending' | 'confirmed';
  idempotencyKey?: string;
}

export interface UpdateReservationDto {
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  partySize?: number;
  preferredZone?: TableZone;
  tableId?: string | null;
  reservedFrom?: string;
  reservedUntil?: string;
  reservationDate?: string;
  startTime?: string;
  durationMinutes?: number;
  gracePeriodMinutes?: number;
  specialRequests?: string | null;
  reservationNotes?: string | null;
}

export interface AssignReservationTableDto {
  tableId: string;
}

export interface SeatReservationDto {
  tableId?: string | null;
}

export interface CancelReservationDto {
  reason: string;
}

export interface NoShowReservationDto {
  reason?: string | null;
}

export interface ListReservationsQueryDto {
  view?: 'all' | 'daily' | 'upcoming' | 'cancelled' | 'no_show' | 'history';
  date?: string;
  fromDate?: string;
  toDate?: string;
  status?: ReservationStatus;
  tableId?: string;
  partySize?: number;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface CalendarReservationsQueryDto {
  fromDate: string;
  toDate: string;
  zone?: TableZone;
  tableId?: string;
  status?: ReservationStatus;
}

const phoneSchema = Joi.string()
  .trim()
  .pattern(/^\+?[0-9\s\-()]{7,24}$/)
  .messages({
    'string.pattern.base':
      'صيغة رقم الهاتف غير صالحة (يجب أن يتكون من 7 إلى 20 رقماً مع إمكانية البدء بـ +)',
  });

const idempotencyKeySchema = Joi.string()
  .trim()
  .pattern(/^[A-Za-z0-9_:-]{8,128}$/);

const isoDateOnly = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const timeOnly = Joi.string().pattern(/^\d{2}:\d{2}(:\d{2})?$/);

export const createReservationSchema = Joi.object<CreateReservationDto>({
  customerId: Joi.string().uuid().allow(null).optional(),
  customerName: Joi.string().trim().min(2).max(120).allow(null, '').optional(),
  customerPhone: phoneSchema.allow(null, '').optional(),
  customerEmail: Joi.string().trim().email().max(255).allow(null, '').optional(),
  partySize: Joi.number().integer().min(1).max(30).required(),
  preferredZone: Joi.string()
    .valid(...TABLE_ZONES)
    .default('indoor'),
  tableId: Joi.string().uuid().allow(null).optional(),
  autoAssignTable: Joi.boolean().default(false),
  reservedFrom: Joi.string().isoDate().optional(),
  reservedUntil: Joi.string().isoDate().optional(),
  reservationDate: isoDateOnly.optional(),
  startTime: timeOnly.optional(),
  durationMinutes: Joi.number().integer().min(15).max(480).optional(),
  gracePeriodMinutes: Joi.number().integer().min(5).max(60).optional(),
  specialRequests: Joi.string().trim().max(500).allow(null, '').optional(),
  reservationNotes: Joi.string().trim().max(400).allow(null, '').optional(),
  initialStatus: Joi.string().valid('pending', 'confirmed').optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
}).custom((val: CreateReservationDto, helpers) => {
  if (!val.reservedFrom && !(val.reservationDate && val.startTime)) {
    return helpers.error('any.custom', {
      message:
        'يجب تحديد وقت الحجز عبر reservedFrom أو عبر (reservationDate + startTime)',
    });
  }
  return val;
});

export const updateReservationSchema = Joi.object<UpdateReservationDto>({
  customerName: Joi.string().trim().min(2).max(120).allow(null, '').optional(),
  customerPhone: phoneSchema.allow(null, '').optional(),
  customerEmail: Joi.string().trim().email().max(255).allow(null, '').optional(),
  partySize: Joi.number().integer().min(1).max(30).optional(),
  preferredZone: Joi.string()
    .valid(...TABLE_ZONES)
    .optional(),
  tableId: Joi.string().uuid().allow(null).optional(),
  reservedFrom: Joi.string().isoDate().optional(),
  reservedUntil: Joi.string().isoDate().optional(),
  reservationDate: isoDateOnly.optional(),
  startTime: timeOnly.optional(),
  durationMinutes: Joi.number().integer().min(15).max(480).optional(),
  gracePeriodMinutes: Joi.number().integer().min(5).max(60).optional(),
  specialRequests: Joi.string().trim().max(500).allow(null, '').optional(),
  reservationNotes: Joi.string().trim().max(400).allow(null, '').optional(),
}).min(1);

export const assignReservationTableSchema =
  Joi.object<AssignReservationTableDto>({
    tableId: Joi.string().uuid().required(),
  });

export const seatReservationSchema = Joi.object<SeatReservationDto>({
  tableId: Joi.string().uuid().allow(null).optional(),
});

export const cancelReservationSchema = Joi.object<CancelReservationDto>({
  reason: Joi.string().trim().min(3).max(400).required().messages({
    'string.min': 'يرجى ذكر سبب إلغاء الحجز (3 محارف على الأقل)',
    'any.required': 'سبب إلغاء الحجز مطلوب',
  }),
});

export const noShowReservationSchema = Joi.object<NoShowReservationDto>({
  reason: Joi.string().trim().max(400).allow(null, '').optional(),
});

export const listReservationsQuerySchema = Joi.object<ListReservationsQueryDto>({
  view: Joi.string()
    .valid('all', 'daily', 'upcoming', 'cancelled', 'no_show', 'history')
    .default('all'),
  date: isoDateOnly.optional(),
  fromDate: isoDateOnly.optional(),
  toDate: isoDateOnly.optional(),
  status: Joi.string()
    .valid(...RESERVATION_STATUSES)
    .optional(),
  tableId: Joi.string().uuid().optional(),
  partySize: Joi.number().integer().min(1).max(30).optional(),
  search: Joi.string().trim().max(120).allow('').optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});

export const calendarReservationsQuerySchema =
  Joi.object<CalendarReservationsQueryDto>({
    fromDate: isoDateOnly.required(),
    toDate: isoDateOnly.required(),
    zone: Joi.string()
      .valid(...TABLE_ZONES)
      .optional(),
    tableId: Joi.string().uuid().optional(),
    status: Joi.string()
      .valid(...RESERVATION_STATUSES)
      .optional(),
  }).custom((val: CalendarReservationsQueryDto, helpers) => {
    const startMs = Date.parse(`${val.fromDate}T00:00:00Z`);
    const endMs = Date.parse(`${val.toDate}T00:00:00Z`);
    if (endMs < startMs) {
      return helpers.error('any.custom', {
        message: 'تاريخ النهاية يجب أن يكون مساوياً لتاريخ البداية أو بعده',
      });
    }
    const spanDays = Math.round((endMs - startMs) / 86_400_000) + 1;
    if (spanDays > 62) {
      return helpers.error('any.custom', {
        message:
          'لا يمكن جلب أكثر من 62 يوماً في استعلام التقويم الواحد حفاظاً على الأداء',
      });
    }
    return val;
  });
