import type { UserRole } from '../auth/auth.types.js';

export const NOTIFICATION_CATEGORIES = [
  'order_update',
  'order_delay_sla',
  'kitchen_alert',
  'low_stock_alert',
  'stockout_alert',
  'reservation_confirmation',
  'reservation_reminder',
  'waitlist_alert',
  'payment_receipt',
  'negative_review_alert',
  'shift_published',
  'shift_swap_update',
  'system_alert',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_STATUSES = [
  'queued',
  'sent',
  'failed',
  'suppressed',
] as const;
export type NotificationDeliveryStatus =
  (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export const NOTIFICATION_PRIORITIES = [
  'low',
  'normal',
  'high',
  'urgent',
] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const PRIORITY_WEIGHT: Record<NotificationPriority, number> = {
  low: 1,
  normal: 2,
  high: 3,
  urgent: 4,
};

export const NOTIFICATION_CATEGORY_LABELS_AR: Record<
  NotificationCategory,
  string
> = {
  order_update: 'تحديث طلب',
  order_delay_sla: 'تأخير طلب (SLA)',
  kitchen_alert: 'تنبيه المطبخ',
  low_stock_alert: 'انخفاض المخزون',
  stockout_alert: 'نفاد المخزون',
  reservation_confirmation: 'تأكيد / تحديث حجز',
  reservation_reminder: 'تذكير بموعد حجز',
  waitlist_alert: 'تنبيه قائمة الانتظار',
  payment_receipt: 'إشعار فواتير ومدفوعات',
  negative_review_alert: 'تنبيه تقييم سلبي',
  shift_published: 'جدول الورديات',
  shift_swap_update: 'طلبات تبديل الورديات',
  system_alert: 'تنبيه إداري / نظام',
};

export const NOTIFICATION_PRIORITY_LABELS_AR: Record<
  NotificationPriority,
  string
> = {
  low: 'منخفضة',
  normal: 'عادية',
  high: 'مرتفعة',
  urgent: 'عاجلة',
};

export const NOTIFICATION_DELIVERY_LABELS_AR: Record<
  NotificationDeliveryStatus,
  string
> = {
  queued: 'قيد الانتظار',
  sent: 'مُرسل',
  failed: 'فشل الإرسال',
  suppressed: 'موقوف حسب التفضيلات',
};

export interface NotificationItemDto {
  id: string;
  userId: string;
  type: NotificationCategory;
  typeLabelAr: string;
  channel: NotificationChannel;
  titleAr: string;
  messageAr: string;
  actionUrl: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  priority: NotificationPriority;
  priorityLabelAr: string;
  domainEvent: string | null;
  deliveryStatus: NotificationDeliveryStatus;
  deliveryStatusLabelAr: string;
  isRead: boolean;
  readAt: string | null;
  expiresAt: string | null;
  sentAt: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface PaginatedNotificationsDto {
  items: NotificationItemDto[];
  total: number;
  unreadCount: number;
  urgentUnreadCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface UnreadCountDto {
  unreadCount: number;
  urgentUnreadCount: number;
}

export interface NotificationChannelStatusDto {
  channel: 'in_app' | 'email' | 'sms' | 'telegram';
  labelAr: string;
  status: 'active' | 'not_configured';
  descriptionAr: string;
}

export interface NotificationPreferencesDto {
  userId: string;
  notificationsEnabled: boolean;
  inAppEnabled: boolean;
  mutedTypes: NotificationCategory[];
  minPriority: NotificationPriority;
  externalConsentGranted: boolean;
  channels: NotificationChannelStatusDto[];
  updatedAt: string | null;
}

export interface CreatePersistentNotificationInput {
  userId: string;
  type: NotificationCategory;
  titleAr: string;
  messageAr: string;
  priority?: NotificationPriority;
  actionUrl?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  domainEvent?: string | null;
  dedupKey?: string | null;
  dedupWindowMinutes?: number;
  expiresAt?: string | null;
  metadata?: Record<string, unknown>;
  bypassPreferences?: boolean;
}

export interface CreateNotificationResult {
  created: boolean;
  deduplicated: boolean;
  suppressed: boolean;
  notification: NotificationItemDto | null;
}

export interface DispatchNotificationToRolesInput {
  roles: UserRole[];
  excludeUserIds?: string[];
  type: NotificationCategory;
  titleAr: string;
  messageAr: string;
  priority?: NotificationPriority;
  actionUrl?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  domainEvent?: string | null;
  dedupKey?: string | null;
  dedupWindowMinutes?: number;
  expiresAt?: string | null;
  metadata?: Record<string, unknown>;
}

export interface DispatchNotificationBatchResult {
  targetedUsersCount: number;
  createdCount: number;
  deduplicatedCount: number;
  suppressedCount: number;
  notificationIds: string[];
}
