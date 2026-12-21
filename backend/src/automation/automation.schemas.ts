import Joi from 'joi';
import { USER_ROLES, type UserRole } from '../auth/auth.types.js';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_PRIORITIES,
  type NotificationCategory,
  type NotificationPriority,
} from '../notifications/notifications.types.js';

export interface ListAutomationLogsQueryDto {
  featureKey?: string;
  succeeded?: boolean;
  page: number;
  pageSize: number;
}

export const listAutomationLogsQuerySchema =
  Joi.object<ListAutomationLogsQueryDto>({
    featureKey: Joi.string()
      .valid('n8n_outbound_event', 'n8n_inbound_action', 'n8n_execution_report')
      .optional()
      .empty(''),
    succeeded: Joi.boolean().optional(),
    page: Joi.number().integer().min(1).default(1),
    pageSize: Joi.number().integer().min(1).max(50).default(20),
  });

export interface N8nNotifyActionDto {
  idempotencyKey: string;
  workflowName: string;
  n8nExecutionId?: string | null;
  roles?: UserRole[];
  recipientUserIds?: string[];
  type: NotificationCategory;
  titleAr: string;
  messageAr: string;
  priority?: NotificationPriority;
  actionUrl?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  dedupKey?: string | null;
  dedupWindowMinutes?: number;
}

export const n8nNotifyActionSchema = Joi.object<N8nNotifyActionDto>({
  idempotencyKey: Joi.string().trim().min(4).max(160).required(),
  workflowName: Joi.string().trim().min(2).max(120).required(),
  n8nExecutionId: Joi.string().trim().max(128).optional().allow(null, ''),
  roles: Joi.array()
    .items(Joi.string().valid(...USER_ROLES))
    .unique()
    .optional(),
  recipientUserIds: Joi.array().items(Joi.string().uuid()).unique().optional(),
  type: Joi.string()
    .valid(...NOTIFICATION_CATEGORIES)
    .required(),
  titleAr: Joi.string().trim().min(3).max(160).required(),
  messageAr: Joi.string().trim().min(5).max(1000).required(),
  priority: Joi.string()
    .valid(...NOTIFICATION_PRIORITIES)
    .default('normal'),
  actionUrl: Joi.string()
    .trim()
    .max(200)
    .pattern(/^\/[A-Za-z0-9/_-]*$/)
    .optional()
    .allow(null, ''),
  relatedEntityType: Joi.string().trim().max(48).optional().allow(null, ''),
  relatedEntityId: Joi.string().uuid().optional().allow(null, ''),
  dedupKey: Joi.string().trim().max(120).optional().allow(null, ''),
  dedupWindowMinutes: Joi.number().integer().min(1).max(1440).default(30),
}).or('roles', 'recipientUserIds');

export interface MarkReservationRemindedDto {
  idempotencyKey: string;
  reservationId: string;
  workflowName?: string;
  n8nExecutionId?: string | null;
  notifyInApp?: boolean;
}

export const markReservationRemindedSchema =
  Joi.object<MarkReservationRemindedDto>({
    idempotencyKey: Joi.string().trim().min(4).max(160).required(),
    reservationId: Joi.string().uuid().required(),
    workflowName: Joi.string()
      .trim()
      .max(120)
      .default('reservation_reminder_workflow'),
    n8nExecutionId: Joi.string().trim().max(128).optional().allow(null, ''),
    notifyInApp: Joi.boolean().default(true),
  });

export interface ReportN8nExecutionDto {
  idempotencyKey: string;
  workflowName: string;
  n8nExecutionId?: string | null;
  succeeded: boolean;
  latencyMs?: number | null;
  errorMessage?: string | null;
  summary?: Record<string, unknown>;
}

export const reportN8nExecutionSchema = Joi.object<ReportN8nExecutionDto>({
  idempotencyKey: Joi.string().trim().min(4).max(160).required(),
  workflowName: Joi.string().trim().min(2).max(120).required(),
  n8nExecutionId: Joi.string().trim().max(128).optional().allow(null, ''),
  succeeded: Joi.boolean().required(),
  latencyMs: Joi.number().integer().min(0).max(600000).optional().allow(null),
  errorMessage: Joi.string().trim().max(500).optional().allow(null, ''),
  summary: Joi.object().unknown(true).default({}),
});

export interface RunOperationalCheckDto {
  checkType:
    | 'low_stock'
    | 'delayed_orders'
    | 'upcoming_reservations'
    | 'reservation_no_shows'
    | 'waitlist_expiries'
    | 'unread_notifications'
    | 'failed_notifications'
    | 'daily_summary';
  windowMinutes?: number;
  date?: string;
}

export const runOperationalCheckSchema = Joi.object<RunOperationalCheckDto>({
  checkType: Joi.string()
    .valid(
      'low_stock',
      'delayed_orders',
      'upcoming_reservations',
      'reservation_no_shows',
      'waitlist_expiries',
      'unread_notifications',
      'failed_notifications',
      'daily_summary',
    )
    .required(),
  windowMinutes: Joi.number().integer().min(1).max(1440).default(60),
  date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
});
