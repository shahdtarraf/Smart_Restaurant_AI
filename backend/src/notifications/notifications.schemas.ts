import Joi from 'joi';
import { USER_ROLES, type UserRole } from '../auth/auth.types.js';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_PRIORITIES,
  type NotificationCategory,
  type NotificationPriority,
} from './notifications.types.js';

export interface ListNotificationsQueryDto {
  status: 'all' | 'unread' | 'read';
  type?: NotificationCategory;
  priority?: NotificationPriority;
  search?: string;
  page: number;
  pageSize: number;
}

export const listNotificationsQuerySchema = Joi.object<ListNotificationsQueryDto>({
  status: Joi.string().valid('all', 'unread', 'read').default('all'),
  type: Joi.string()
    .valid(...NOTIFICATION_CATEGORIES)
    .optional()
    .empty(''),
  priority: Joi.string()
    .valid(...NOTIFICATION_PRIORITIES)
    .optional()
    .empty(''),
  search: Joi.string().trim().max(120).optional().allow(''),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(50).default(20),
});

export interface MarkAllReadDto {
  type?: NotificationCategory;
}

export const markAllReadSchema = Joi.object<MarkAllReadDto>({
  type: Joi.string()
    .valid(...NOTIFICATION_CATEGORIES)
    .optional()
    .empty(''),
});

export interface UpdateNotificationPreferencesDto {
  notificationsEnabled?: boolean;
  inAppEnabled?: boolean;
  mutedTypes?: NotificationCategory[];
  minPriority?: NotificationPriority;
}

export const updateNotificationPreferencesSchema =
  Joi.object<UpdateNotificationPreferencesDto>({
    notificationsEnabled: Joi.boolean().optional(),
    inAppEnabled: Joi.boolean().optional(),
    mutedTypes: Joi.array()
      .items(Joi.string().valid(...NOTIFICATION_CATEGORIES))
      .unique()
      .max(NOTIFICATION_CATEGORIES.length)
      .optional(),
    minPriority: Joi.string()
      .valid(...NOTIFICATION_PRIORITIES)
      .optional(),
  }).min(1);

export interface DispatchNotificationDto {
  recipientUserIds?: string[];
  roles?: UserRole[];
  type: NotificationCategory;
  titleAr: string;
  messageAr: string;
  priority?: NotificationPriority;
  actionUrl?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  dedupKey?: string | null;
  dedupWindowMinutes?: number;
  expiresAt?: string | null;
}

export const dispatchNotificationSchema = Joi.object<DispatchNotificationDto>({
  recipientUserIds: Joi.array()
    .items(Joi.string().uuid())
    .unique()
    .max(50)
    .optional(),
  roles: Joi.array()
    .items(Joi.string().valid(...USER_ROLES))
    .unique()
    .max(USER_ROLES.length)
    .optional(),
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
  dedupWindowMinutes: Joi.number().integer().min(1).max(1440).default(15),
  expiresAt: Joi.string().isoDate().optional().allow(null, ''),
}).or('recipientUserIds', 'roles');
