import Joi from 'joi';
import { TABLE_ZONES, type TableZone } from '../tables/tables.types.js';
import {
  WAITLIST_EFFECTIVE_STATUSES,
  type WaitlistEffectiveStatus,
} from './waitlist.types.js';

export interface CreateWaitlistEntryDto {
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  partySize: number;
  preferredZone?: TableZone;
  preferredArea?: string | null;
  requestedFor?: string;
  notes?: string | null;
  idempotencyKey?: string;
}

export interface UpdateWaitlistEntryDto {
  customerName?: string | null;
  customerPhone?: string | null;
  partySize?: number;
  preferredZone?: TableZone;
  preferredArea?: string | null;
  notes?: string | null;
  priorityLevel?: 0 | 1;
  priorityReason?: string | null;
}

export interface NotifyWaitlistDto {
  tableId?: string | null;
  expiryMinutes?: number;
  message?: string | null;
}

export interface AssignWaitlistTableDto {
  tableId: string;
  expiryMinutes?: number;
}

export interface SeatWaitlistDto {
  tableId?: string | null;
}

export interface CancelWaitlistDto {
  reason: string;
}

export interface NoShowWaitlistDto {
  reason?: string | null;
}

export interface ListWaitlistQueryDto {
  status?: WaitlistEffectiveStatus;
  preferredZone?: TableZone;
  activeOnly?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}

const phoneSchema = Joi.string()
  .trim()
  .pattern(/^\+?[0-9\s\-()]{7,24}$/)
  .messages({
    'string.pattern.base': 'صيغة رقم الهاتف غير صالحة',
  });

const idempotencyKeySchema = Joi.string()
  .trim()
  .pattern(/^[A-Za-z0-9_:-]{8,128}$/);

export const createWaitlistEntrySchema = Joi.object<CreateWaitlistEntryDto>({
  customerId: Joi.string().uuid().allow(null).optional(),
  customerName: Joi.string().trim().min(2).max(120).allow(null, '').optional(),
  customerPhone: phoneSchema.allow(null, '').optional(),
  partySize: Joi.number().integer().min(1).max(30).required(),
  preferredZone: Joi.string()
    .valid(...TABLE_ZONES)
    .default('indoor'),
  preferredArea: Joi.string().trim().max(80).allow(null, '').optional(),
  requestedFor: Joi.string().isoDate().optional(),
  notes: Joi.string().trim().max(400).allow(null, '').optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const updateWaitlistEntrySchema = Joi.object<UpdateWaitlistEntryDto>({
  customerName: Joi.string().trim().min(2).max(120).allow(null, '').optional(),
  customerPhone: phoneSchema.allow(null, '').optional(),
  partySize: Joi.number().integer().min(1).max(30).optional(),
  preferredZone: Joi.string()
    .valid(...TABLE_ZONES)
    .optional(),
  preferredArea: Joi.string().trim().max(80).allow(null, '').optional(),
  notes: Joi.string().trim().max(400).allow(null, '').optional(),
  priorityLevel: Joi.number().integer().valid(0, 1).optional(),
  priorityReason: Joi.string().trim().min(3).max(300).allow(null, '').optional(),
}).min(1);

export const notifyWaitlistSchema = Joi.object<NotifyWaitlistDto>({
  tableId: Joi.string().uuid().allow(null).optional(),
  expiryMinutes: Joi.number().integer().min(5).max(60).optional(),
  message: Joi.string().trim().max(300).allow(null, '').optional(),
});

export const assignWaitlistTableSchema = Joi.object<AssignWaitlistTableDto>({
  tableId: Joi.string().uuid().required(),
  expiryMinutes: Joi.number().integer().min(5).max(60).optional(),
});

export const seatWaitlistSchema = Joi.object<SeatWaitlistDto>({
  tableId: Joi.string().uuid().allow(null).optional(),
});

export const cancelWaitlistSchema = Joi.object<CancelWaitlistDto>({
  reason: Joi.string().trim().min(3).max(300).required(),
});

export const noShowWaitlistSchema = Joi.object<NoShowWaitlistDto>({
  reason: Joi.string().trim().max(300).allow(null, '').optional(),
});

export const listWaitlistQuerySchema = Joi.object<ListWaitlistQueryDto>({
  status: Joi.string()
    .valid(...WAITLIST_EFFECTIVE_STATUSES)
    .optional(),
  preferredZone: Joi.string()
    .valid(...TABLE_ZONES)
    .optional(),
  activeOnly: Joi.boolean().optional(),
  search: Joi.string().trim().max(120).allow('').optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});
