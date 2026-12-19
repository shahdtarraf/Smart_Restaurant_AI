import Joi from 'joi';
import {
  TABLE_SHAPES,
  TABLE_STATUSES,
  TABLE_ZONES,
  type TableShape,
  type TableStatus,
  type TableZone,
} from './tables.types.js';

export interface CreateTableDto {
  tableNumber: number;
  label: string;
  capacity: number;
  zone: TableZone;
  section?: string | null;
  description?: string | null;
  floorX?: number;
  floorY?: number;
  shape?: TableShape;
}

export interface UpdateTableDto {
  tableNumber?: number;
  label?: string;
  capacity?: number;
  zone?: TableZone;
  isActive?: boolean;
  section?: string | null;
  description?: string | null;
  floorX?: number;
  floorY?: number;
  shape?: TableShape;
}

export interface UpdateTableStatusDto {
  status: TableStatus;
  reason?: string | null;
}

export interface FloorPlanItemDto {
  tableId: string;
  floorX: number;
  floorY: number;
  shape?: TableShape;
  section?: string | null;
}

export interface SaveFloorPlanDto {
  items: FloorPlanItemDto[];
}

export interface ListTablesQueryDto {
  zone?: TableZone;
  status?: TableStatus;
  isActive?: boolean;
  minCapacity?: number;
  search?: string;
}

export interface TableAvailabilityQueryDto {
  reservedFrom?: string;
  reservedUntil?: string;
  date?: string;
  startTime?: string;
  durationMinutes?: number;
  partySize: number;
  zone?: TableZone;
  excludeReservationId?: string;
}

export const createTableSchema = Joi.object<CreateTableDto>({
  tableNumber: Joi.number().integer().min(1).max(9999).required(),
  label: Joi.string().trim().min(2).max(80).required(),
  capacity: Joi.number().integer().min(1).max(30).required(),
  zone: Joi.string()
    .valid(...TABLE_ZONES)
    .default('indoor'),
  section: Joi.string().trim().max(60).allow(null, '').optional(),
  description: Joi.string().trim().max(400).allow(null, '').optional(),
  floorX: Joi.number().min(0).max(1200).optional(),
  floorY: Joi.number().min(0).max(800).optional(),
  shape: Joi.string()
    .valid(...TABLE_SHAPES)
    .default('rectangle'),
});

export const updateTableSchema = Joi.object<UpdateTableDto>({
  tableNumber: Joi.number().integer().min(1).max(9999).optional(),
  label: Joi.string().trim().min(2).max(80).optional(),
  capacity: Joi.number().integer().min(1).max(30).optional(),
  zone: Joi.string()
    .valid(...TABLE_ZONES)
    .optional(),
  isActive: Joi.boolean().optional(),
  section: Joi.string().trim().max(60).allow(null, '').optional(),
  description: Joi.string().trim().max(400).allow(null, '').optional(),
  floorX: Joi.number().min(0).max(1200).optional(),
  floorY: Joi.number().min(0).max(800).optional(),
  shape: Joi.string()
    .valid(...TABLE_SHAPES)
    .optional(),
}).min(1);

export const updateTableStatusSchema = Joi.object<UpdateTableStatusDto>({
  status: Joi.string()
    .valid(...TABLE_STATUSES)
    .required(),
  reason: Joi.string().trim().max(300).allow(null, '').optional(),
});

export const saveFloorPlanSchema = Joi.object<SaveFloorPlanDto>({
  items: Joi.array()
    .items(
      Joi.object<FloorPlanItemDto>({
        tableId: Joi.string().uuid().required(),
        floorX: Joi.number().min(0).max(1200).required(),
        floorY: Joi.number().min(0).max(800).required(),
        shape: Joi.string()
          .valid(...TABLE_SHAPES)
          .optional(),
        section: Joi.string().trim().max(60).allow(null, '').optional(),
      }),
    )
    .min(1)
    .max(100)
    .required(),
});

export const listTablesQuerySchema = Joi.object<ListTablesQueryDto>({
  zone: Joi.string()
    .valid(...TABLE_ZONES)
    .optional(),
  status: Joi.string()
    .valid(...TABLE_STATUSES)
    .optional(),
  isActive: Joi.boolean().optional(),
  minCapacity: Joi.number().integer().min(1).max(30).optional(),
  search: Joi.string().trim().max(100).allow('').optional(),
});

export const tableAvailabilityQuerySchema =
  Joi.object<TableAvailabilityQueryDto>({
    reservedFrom: Joi.string().isoDate().optional(),
    reservedUntil: Joi.string().isoDate().optional(),
    date: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    startTime: Joi.string()
      .pattern(/^\d{2}:\d{2}(:\d{2})?$/)
      .optional(),
    durationMinutes: Joi.number().integer().min(15).max(480).optional(),
    partySize: Joi.number().integer().min(1).max(30).required(),
    zone: Joi.string()
      .valid(...TABLE_ZONES)
      .optional(),
    excludeReservationId: Joi.string().uuid().optional(),
  }).custom((val: TableAvailabilityQueryDto, helpers) => {
    if (!val.reservedFrom && !(val.date && val.startTime)) {
      return helpers.error('any.custom', {
        message:
          'يجب تحديد وقت البداية (reservedFrom) أو التاريخ والوقت (date + startTime)',
      });
    }
    return val;
  });
