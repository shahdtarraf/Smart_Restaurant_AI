import { Injectable } from '@nestjs/common';
import type pg from 'pg';
import type { UserRole } from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.module.js';
import type {
  ListNotificationsQueryDto,
  UpdateNotificationPreferencesDto,
} from './notifications.schemas.js';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS_AR,
  NOTIFICATION_DELIVERY_LABELS_AR,
  NOTIFICATION_PRIORITIES,
  NOTIFICATION_PRIORITY_LABELS_AR,
  PRIORITY_WEIGHT,
  type CreateNotificationResult,
  type CreatePersistentNotificationInput,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationDeliveryStatus,
  type NotificationItemDto,
  type NotificationPreferencesDto,
  type NotificationPriority,
  type PaginatedNotificationsDto,
  type UnreadCountDto,
} from './notifications.types.js';

export const NOTIFICATIONS_REPOSITORY = Symbol('NOTIFICATIONS_REPOSITORY');

export interface NotificationsRepository {
  listForUser(
    userId: string,
    query: ListNotificationsQueryDto,
  ): Promise<PaginatedNotificationsDto>;
  getUnreadCount(userId: string): Promise<UnreadCountDto>;
  findByIdForUser(
    userId: string,
    notificationId: string,
  ): Promise<NotificationItemDto | null>;
  markAsRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationItemDto | null>;
  markAllAsRead(
    userId: string,
    type?: NotificationCategory,
  ): Promise<{ updatedCount: number }>;
  getPreferences(userId: string): Promise<NotificationPreferencesDto>;
  updatePreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesDto>;
  createPersistentNotification(
    input: CreatePersistentNotificationInput,
  ): Promise<CreateNotificationResult>;
  findActiveUserIdsByRoles(
    roles: UserRole[],
    excludeUserIds?: string[],
  ): Promise<string[]>;
  claimUnreadNotificationsForReminder?(
    olderThanMinutes: number,
    limit?: number,
  ): Promise<
    {
      id: string;
      userId: string;
      type: NotificationCategory;
      titleAr: string;
      messageAr: string;
      actionUrl: string | null;
      relatedEntityType: string | null;
      relatedEntityId: string | null;
    }[]
  >;
  listFailedRetryableNotifications?(
    limit?: number,
  ): Promise<
    {
      id: string;
      userId: string;
      type: NotificationCategory;
      retryCount: number;
      maxRetries: number;
    }[]
  >;
  recordDeliveryRetryOutcome?(params: {
    notificationId: string;
    succeeded: boolean;
    errorMessage?: string | null;
  }): Promise<void>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface NotificationRow extends pg.QueryResultRow {
  id: string;
  user_id: string;
  type: NotificationCategory;
  channel: NotificationChannel;
  title_ar: string;
  message_ar: string;
  action_url: string | null;
  related_entity_type: string | null;
  related_entity_id: string | null;
  payload: Record<string, unknown> | null;
  delivery_status: NotificationDeliveryStatus;
  is_read: boolean;
  read_at: Date | string | null;
  sent_at: Date | string | null;
  created_at: Date | string;
}

/**
 * شرط الفصل الصارم بين إشعارات المستخدم المرئية وسجلات التدقيق/منع التكرار/التفضيلات الداخلية
 * (يحافظ على كامل سجلات المراحل 5–7 دون مساس أو تلويث لمركز الإشعارات).
 */
const VISIBLE_USER_NOTIFICATION_SQL = `
  n.delivery_status <> 'suppressed'
  AND COALESCE(n.related_entity_type, '') NOT IN ('notification_preferences', 'restaurant_table')
  AND (
    n.payload ->> 'notificationKind' = 'user_notification'
    OR (
      n.type IN (
        'low_stock_alert',
        'stockout_alert',
        'kitchen_alert',
        'order_delay_sla',
        'shift_published',
        'shift_swap_update',
        'reservation_reminder',
        'waitlist_alert'
      )
      AND NOT (n.payload ? 'invoiceSnapshot')
      AND COALESCE(n.payload ->> 'recordKind', '') <> 'audit_only'
      AND NOT (n.is_read = true AND n.payload ? 'acknowledgedByName')
    )
  )
  AND (
    n.payload ->> 'expiresAt' IS NULL
    OR (n.payload ->> 'expiresAt')::timestamptz > clock_timestamp()
  )
`;

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function normalizePriority(raw: unknown): NotificationPriority {
  if (
    typeof raw === 'string' &&
    (NOTIFICATION_PRIORITIES as readonly string[]).includes(raw)
  ) {
    return raw as NotificationPriority;
  }
  return 'normal';
}

function defaultPriorityForType(
  type: NotificationCategory,
): NotificationPriority {
  if (type === 'stockout_alert' || type === 'order_delay_sla') return 'urgent';
  if (
    type === 'low_stock_alert' ||
    type === 'kitchen_alert' ||
    type === 'negative_review_alert'
  ) {
    return 'high';
  }
  return 'normal';
}

function sanitizePublicMetadata(
  payload: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {};
  const meta =
    payload.metadata && typeof payload.metadata === 'object'
      ? (payload.metadata as Record<string, unknown>)
      : {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (
      /password|secret|token|key|email|phone|credit|card/i.test(k)
    ) {
      continue;
    }
    out[k] = v;
  }
  return out;
}

function mapNotificationRow(row: NotificationRow): NotificationItemDto {
  const payload = row.payload ?? {};
  const priority = payload.priority
    ? normalizePriority(payload.priority)
    : defaultPriorityForType(row.type);
  const expiresRaw =
    typeof payload.expiresAt === 'string' ? payload.expiresAt : null;
  const domainEvent =
    typeof payload.domainEvent === 'string'
      ? payload.domainEvent
      : typeof payload.eventType === 'string'
        ? payload.eventType
        : null;

  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    typeLabelAr: NOTIFICATION_CATEGORY_LABELS_AR[row.type] ?? row.type,
    channel: row.channel,
    titleAr: row.title_ar,
    messageAr: row.message_ar,
    actionUrl: row.action_url,
    relatedEntityType: row.related_entity_type,
    relatedEntityId: row.related_entity_id,
    priority,
    priorityLabelAr: NOTIFICATION_PRIORITY_LABELS_AR[priority],
    domainEvent,
    deliveryStatus: row.delivery_status,
    deliveryStatusLabelAr:
      NOTIFICATION_DELIVERY_LABELS_AR[row.delivery_status] ??
      row.delivery_status,
    isRead: Boolean(row.is_read),
    readAt: toIso(row.read_at),
    expiresAt: expiresRaw,
    sentAt: toIso(row.sent_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    metadata: sanitizePublicMetadata(payload),
  };
}

function buildChannelStatuses(): NotificationPreferencesDto['channels'] {
  return [
    {
      channel: 'in_app',
      labelAr: 'إشعارات داخل النظام (In-App + Realtime)',
      status: 'active',
      descriptionAr:
        'مفعّلة دائماً مع حفظ دائم في قاعدة البيانات وبث لحظي فوري.',
    },
    {
      channel: 'email',
      labelAr: 'البريد الإلكتروني (Email)',
      status: 'not_configured',
      descriptionAr:
        'غير مفعّل حالياً لعدم ربط مزوّد SMTP/Email واعتماد سياسة الموافقة.',
    },
    {
      channel: 'sms',
      labelAr: 'الرسائل النصية (SMS)',
      status: 'not_configured',
      descriptionAr:
        'غير مفعّل حالياً لعدم ربط بوابة SMS واعتماد موافقة المستلم.',
    },
    {
      channel: 'telegram',
      labelAr: 'تيليغرام (Telegram Bot)',
      status: 'not_configured',
      descriptionAr:
        'غير مفعّل حالياً؛ يتطلب ضبط رمز البوت وموافقة المستلم عبر n8n.',
    },
  ];
}

function parseMutedTypes(raw: unknown): NotificationCategory[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is NotificationCategory =>
      typeof item === 'string' &&
      (NOTIFICATION_CATEGORIES as readonly string[]).includes(item),
  );
}

@Injectable()
export class PgNotificationsRepository implements NotificationsRepository {
  constructor(private readonly database: DatabaseService) {}

  async getUnreadCount(userId: string): Promise<UnreadCountDto> {
    const res = await this.database.query<{
      unread_count: number;
      urgent_unread_count: number;
    }>(
      `
        SELECT
          COUNT(*)::int AS unread_count,
          COUNT(*) FILTER (
            WHERE COALESCE(n.payload ->> 'priority', CASE WHEN n.type IN ('stockout_alert', 'order_delay_sla') THEN 'urgent' ELSE 'normal' END) = 'urgent'
          )::int AS urgent_unread_count
        FROM public.notifications n
        WHERE n.user_id = $1
          AND n.is_read = false
          AND ${VISIBLE_USER_NOTIFICATION_SQL}
      `,
      [userId],
    );

    return {
      unreadCount: Number(res.rows[0]?.unread_count ?? 0),
      urgentUnreadCount: Number(res.rows[0]?.urgent_unread_count ?? 0),
    };
  }

  async listForUser(
    userId: string,
    query: ListNotificationsQueryDto,
  ): Promise<PaginatedNotificationsDto> {
    const conditions: string[] = [
      'n.user_id = $1',
      VISIBLE_USER_NOTIFICATION_SQL,
    ];
    const values: unknown[] = [userId];

    if (query.status === 'unread') {
      conditions.push('n.is_read = false');
    } else if (query.status === 'read') {
      conditions.push('n.is_read = true');
    }

    if (query.type) {
      values.push(query.type);
      conditions.push(`n.type = $${values.length}::public.notification_category`);
    }

    if (query.priority) {
      values.push(query.priority);
      conditions.push(
        `COALESCE(n.payload ->> 'priority', CASE
           WHEN n.type IN ('stockout_alert', 'order_delay_sla') THEN 'urgent'
           WHEN n.type IN ('low_stock_alert', 'kitchen_alert', 'negative_review_alert') THEN 'high'
           ELSE 'normal'
         END) = $${values.length}`,
      );
    }

    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(n.title_ar ILIKE $${values.length} OR n.message_ar ILIKE $${values.length})`,
      );
    }

    const whereSql = conditions.join(' AND ');
    const offset = (query.page - 1) * query.pageSize;

    const [countRes, unreadCounts, rowsRes] = await Promise.all([
      this.database.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM public.notifications n WHERE ${whereSql}`,
        values,
      ),
      this.getUnreadCount(userId),
      this.database.query<NotificationRow>(
        `
          SELECT
            n.id,
            n.user_id,
            n.type,
            n.channel,
            n.title_ar,
            n.message_ar,
            n.action_url,
            n.related_entity_type,
            n.related_entity_id,
            n.payload,
            n.delivery_status,
            n.is_read,
            n.read_at,
            n.sent_at,
            n.created_at
          FROM public.notifications n
          WHERE ${whereSql}
          ORDER BY n.is_read ASC, n.created_at DESC
          LIMIT $${values.length + 1}
          OFFSET $${values.length + 2}
        `,
        [...values, query.pageSize, offset],
      ),
    ]);

    const total = Number(countRes.rows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));

    return {
      items: rowsRes.rows.map(mapNotificationRow),
      total,
      unreadCount: unreadCounts.unreadCount,
      urgentUnreadCount: unreadCounts.urgentUnreadCount,
      page: query.page,
      pageSize: query.pageSize,
      totalPages,
    };
  }

  async findByIdForUser(
    userId: string,
    notificationId: string,
  ): Promise<NotificationItemDto | null> {
    const res = await this.database.query<NotificationRow>(
      `
        SELECT
          n.id,
          n.user_id,
          n.type,
          n.channel,
          n.title_ar,
          n.message_ar,
          n.action_url,
          n.related_entity_type,
          n.related_entity_id,
          n.payload,
          n.delivery_status,
          n.is_read,
          n.read_at,
          n.sent_at,
          n.created_at
        FROM public.notifications n
        WHERE n.id = $1
          AND n.user_id = $2
          AND ${VISIBLE_USER_NOTIFICATION_SQL}
        LIMIT 1
      `,
      [notificationId, userId],
    );

    return res.rows[0] ? mapNotificationRow(res.rows[0]) : null;
  }

  async markAsRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationItemDto | null> {
    const res = await this.database.query<NotificationRow>(
      `
        UPDATE public.notifications n
           SET is_read = true,
               read_at = COALESCE(read_at, clock_timestamp())
         WHERE n.id = $1
           AND n.user_id = $2
           AND ${VISIBLE_USER_NOTIFICATION_SQL}
        RETURNING
          n.id,
          n.user_id,
          n.type,
          n.channel,
          n.title_ar,
          n.message_ar,
          n.action_url,
          n.related_entity_type,
          n.related_entity_id,
          n.payload,
          n.delivery_status,
          n.is_read,
          n.read_at,
          n.sent_at,
          n.created_at
      `,
      [notificationId, userId],
    );

    return res.rows[0] ? mapNotificationRow(res.rows[0]) : null;
  }

  async markAllAsRead(
    userId: string,
    type?: NotificationCategory,
  ): Promise<{ updatedCount: number }> {
    const values: unknown[] = [userId];
    let typeCondition = '';
    if (type) {
      values.push(type);
      typeCondition = ` AND n.type = $${values.length}::public.notification_category`;
    }

    const res = await this.database.query<{ updated_count: number }>(
      `
        WITH updated AS (
          UPDATE public.notifications n
             SET is_read = true,
                 read_at = COALESCE(read_at, clock_timestamp())
           WHERE n.user_id = $1
             AND n.is_read = false
             AND ${VISIBLE_USER_NOTIFICATION_SQL}
             ${typeCondition}
          RETURNING n.id
        )
        SELECT COUNT(*)::int AS updated_count FROM updated
      `,
      values,
    );

    return { updatedCount: Number(res.rows[0]?.updated_count ?? 0) };
  }

  private async loadPreferencesWithClient(
    client: QueryableClient,
    userId: string,
  ): Promise<NotificationPreferencesDto> {
    const [userRes, prefRes] = await Promise.all([
      client.query<{ notifications_enabled: boolean; updated_at: Date | string }>(
        `SELECT notifications_enabled, updated_at FROM public.users WHERE id = $1 LIMIT 1`,
        [userId],
      ),
      client.query<{
        payload: Record<string, unknown> | null;
        updated_at: Date | string;
      }>(
        `
          SELECT payload, updated_at
            FROM public.notifications
           WHERE user_id = $1
             AND related_entity_type = 'notification_preferences'
             AND delivery_status = 'suppressed'
           ORDER BY updated_at DESC
           LIMIT 1
        `,
        [userId],
      ),
    ]);

    const notificationsEnabled = userRes.rows[0]
      ? Boolean(userRes.rows[0].notifications_enabled)
      : true;
    const prefPayload = prefRes.rows[0]?.payload ?? {};
    const inAppEnabled =
      typeof prefPayload.inAppEnabled === 'boolean'
        ? prefPayload.inAppEnabled
        : notificationsEnabled;
    const mutedTypes = parseMutedTypes(prefPayload.mutedTypes);
    const minPriority = normalizePriority(prefPayload.minPriority ?? 'low');

    return {
      userId,
      notificationsEnabled,
      inAppEnabled,
      mutedTypes,
      minPriority,
      externalConsentGranted: false,
      channels: buildChannelStatuses(),
      updatedAt:
        toIso(prefRes.rows[0]?.updated_at) ?? toIso(userRes.rows[0]?.updated_at),
    };
  }

  async getPreferences(userId: string): Promise<NotificationPreferencesDto> {
    return this.loadPreferencesWithClient(this.database, userId);
  }

  async updatePreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesDto> {
    return this.database.withTransaction(async (client) => {
      const current = await this.loadPreferencesWithClient(client, userId);

      const nextNotificationsEnabled =
        dto.notificationsEnabled ?? current.notificationsEnabled;
      const nextInAppEnabled = dto.inAppEnabled ?? current.inAppEnabled;
      const nextMutedTypes = dto.mutedTypes ?? current.mutedTypes;
      const nextMinPriority = dto.minPriority ?? current.minPriority;

      if (dto.notificationsEnabled !== undefined) {
        await client.query(
          `UPDATE public.users SET notifications_enabled = $2 WHERE id = $1`,
          [userId, nextNotificationsEnabled],
        );
      }

      const prefPayload = {
        recordKind: 'audit_only',
        preferencesVersion: 1,
        inAppEnabled: nextInAppEnabled,
        mutedTypes: nextMutedTypes,
        minPriority: nextMinPriority,
      };

      const existing = await client.query<{ id: string }>(
        `
          SELECT id
            FROM public.notifications
           WHERE user_id = $1
             AND related_entity_type = 'notification_preferences'
             AND delivery_status = 'suppressed'
           ORDER BY updated_at DESC
           LIMIT 1
           FOR UPDATE
        `,
        [userId],
      );

      if (existing.rows[0]) {
        await client.query(
          `
            UPDATE public.notifications
               SET payload = $2::jsonb,
                   updated_at = clock_timestamp()
             WHERE id = $1
          `,
          [existing.rows[0].id, JSON.stringify(prefPayload)],
        );
      } else {
        await client.query(
          `
            INSERT INTO public.notifications (
              user_id,
              type,
              channel,
              title_ar,
              message_ar,
              related_entity_type,
              payload,
              delivery_status,
              is_read,
              read_at,
              sent_at
            ) VALUES (
              $1,
              'system_alert',
              'in_app',
              'تفضيلات الإشعارات',
              'سجل إعدادات تفضيلات الإشعارات للمستخدم',
              'notification_preferences',
              $2::jsonb,
              'suppressed',
              true,
              clock_timestamp(),
              clock_timestamp()
            )
          `,
          [userId, JSON.stringify(prefPayload)],
        );
      }

      return this.loadPreferencesWithClient(client, userId);
    });
  }

  async createPersistentNotification(
    input: CreatePersistentNotificationInput,
  ): Promise<CreateNotificationResult> {
    const priority = input.priority ?? defaultPriorityForType(input.type);
    const dedupWindowMinutes = input.dedupWindowMinutes ?? 15;

    return this.database.withTransaction(async (client) => {
      if (input.dedupKey && input.dedupKey.trim() !== '') {
        const lockKey = `notif:${input.userId}:${input.dedupKey.trim()}`;
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          lockKey,
        ]);

        const dupRes = await client.query<NotificationRow>(
          `
            SELECT
              n.id,
              n.user_id,
              n.type,
              n.channel,
              n.title_ar,
              n.message_ar,
              n.action_url,
              n.related_entity_type,
              n.related_entity_id,
              n.payload,
              n.delivery_status,
              n.is_read,
              n.read_at,
              n.sent_at,
              n.created_at
            FROM public.notifications n
            WHERE n.user_id = $1
              AND n.payload ->> 'notificationKind' = 'user_notification'
              AND n.payload ->> 'dedupKey' = $2
              AND n.created_at >= clock_timestamp() - make_interval(mins => $3::int)
            ORDER BY n.created_at DESC
            LIMIT 1
          `,
          [input.userId, input.dedupKey.trim(), dedupWindowMinutes],
        );

        if (dupRes.rows[0]) {
          return {
            created: false,
            deduplicated: true,
            suppressed: dupRes.rows[0].delivery_status === 'suppressed',
            notification: mapNotificationRow(dupRes.rows[0]),
          };
        }
      }

      let suppressed = false;
      if (!input.bypassPreferences) {
        const prefs = await this.loadPreferencesWithClient(client, input.userId);
        const belowMinPriority =
          PRIORITY_WEIGHT[priority] < PRIORITY_WEIGHT[prefs.minPriority];
        const mutedCategory = prefs.mutedTypes.includes(input.type);
        if (
          !prefs.notificationsEnabled ||
          !prefs.inAppEnabled ||
          belowMinPriority ||
          mutedCategory
        ) {
          suppressed = true;
        }
      }

      const payload: Record<string, unknown> = {
        notificationKind: 'user_notification',
        priority,
        domainEvent: input.domainEvent ?? null,
        dedupKey: input.dedupKey?.trim() || null,
        expiresAt: input.expiresAt ?? null,
        metadata: sanitizePublicMetadata({ metadata: input.metadata ?? {} }),
      };

      const insertRes = await client.query<NotificationRow>(
        `
          INSERT INTO public.notifications (
            user_id,
            type,
            channel,
            title_ar,
            message_ar,
            action_url,
            related_entity_type,
            related_entity_id,
            payload,
            delivery_status,
            is_read,
            read_at,
            sent_at
          ) VALUES (
            $1,
            $2::public.notification_category,
            'in_app',
            $3,
            $4,
            $5,
            $6,
            $7,
            $8::jsonb,
            $9::public.notification_delivery_status,
            $10,
            $11,
            clock_timestamp()
          )
          RETURNING
            id,
            user_id,
            type,
            channel,
            title_ar,
            message_ar,
            action_url,
            related_entity_type,
            related_entity_id,
            payload,
            delivery_status,
            is_read,
            read_at,
            sent_at,
            created_at
        `,
        [
          input.userId,
          input.type,
          input.titleAr.trim(),
          input.messageAr.trim(),
          input.actionUrl ?? null,
          input.relatedEntityType ?? null,
          input.relatedEntityId ?? null,
          JSON.stringify(payload),
          suppressed ? 'suppressed' : 'sent',
          suppressed,
          suppressed ? new Date().toISOString() : null,
        ],
      );

      return {
        created: !suppressed,
        deduplicated: false,
        suppressed,
        notification: mapNotificationRow(insertRes.rows[0]),
      };
    });
  }

  async findActiveUserIdsByRoles(
    roles: UserRole[],
    excludeUserIds: string[] = [],
  ): Promise<string[]> {
    if (roles.length === 0) return [];
    const res = await this.database.query<{ id: string }>(
      `
        SELECT id
          FROM public.users
         WHERE role = ANY($1::public.user_role[])
           AND account_status = 'active'
           AND NOT (id = ANY($2::uuid[]))
         ORDER BY created_at ASC
         LIMIT 100
      `,
      [roles, excludeUserIds],
    );
    return res.rows.map((r) => r.id);
  }

  /**
   * يلتقط ذرياً الإشعارات غير المقروءة التي مضى عليها أكثر من المدة المحددة (افتراضياً 60 دقيقة وفق AD-6)
   * ويختم reminder_sent_at لمنع تكرار التذكير.
   */
  async claimUnreadNotificationsForReminder(
    olderThanMinutes: number,
    limit = 50,
  ): Promise<
    {
      id: string;
      userId: string;
      type: NotificationCategory;
      titleAr: string;
      messageAr: string;
      actionUrl: string | null;
      relatedEntityType: string | null;
      relatedEntityId: string | null;
    }[]
  > {
    return this.database.withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        user_id: string;
        type: NotificationCategory;
        title_ar: string;
        message_ar: string;
        action_url: string | null;
        related_entity_type: string | null;
        related_entity_id: string | null;
      }>(
        `
          WITH due AS (
            SELECT n.id
            FROM public.notifications n
            JOIN public.users u ON u.id = n.user_id
            WHERE n.is_read = false
              AND n.delivery_status = 'sent'
              AND n.reminder_sent_at IS NULL
              AND u.account_status = 'active'
              AND u.notifications_enabled = true
              AND COALESCE(n.related_entity_type, '') <> 'notification_preferences'
              AND COALESCE(n.payload ->> 'isReminder', 'false') <> 'true'
              AND COALESCE(n.payload ->> 'auditOnly', 'false') <> 'true'
              AND n.created_at <= clock_timestamp() - make_interval(mins => $1::int)
              AND n.created_at >= clock_timestamp() - interval '24 hours'
            ORDER BY n.created_at ASC
            LIMIT $2
            FOR UPDATE OF n SKIP LOCKED
          )
          UPDATE public.notifications target
             SET reminder_sent_at = clock_timestamp()
            FROM due
           WHERE target.id = due.id
          RETURNING
            target.id,
            target.user_id,
            target.type,
            target.title_ar,
            target.message_ar,
            target.action_url,
            target.related_entity_type,
            target.related_entity_id
        `,
        [Math.max(1, Math.floor(olderThanMinutes)), Math.max(1, limit)],
      );

      return res.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        type: r.type,
        titleAr: r.title_ar,
        messageAr: r.message_ar,
        actionUrl: r.action_url,
        relatedEntityType: r.related_entity_type,
        relatedEntityId: r.related_entity_id,
      }));
    });
  }

  async listFailedRetryableNotifications(limit = 50): Promise<
    {
      id: string;
      userId: string;
      type: NotificationCategory;
      retryCount: number;
      maxRetries: number;
    }[]
  > {
    const res = await this.database.query<{
      id: string;
      user_id: string;
      type: NotificationCategory;
      retry_count: number;
      max_retries: number;
    }>(
      `
        SELECT id, user_id, type, retry_count, max_retries
        FROM public.notifications
        WHERE delivery_status = 'failed'
          AND retry_count < max_retries
        ORDER BY created_at ASC
        LIMIT $1
      `,
      [Math.max(1, limit)],
    );

    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      type: r.type,
      retryCount: Number(r.retry_count),
      maxRetries: Number(r.max_retries),
    }));
  }

  async recordDeliveryRetryOutcome(params: {
    notificationId: string;
    succeeded: boolean;
    errorMessage?: string | null;
  }): Promise<void> {
    if (params.succeeded) {
      await this.database.query(
        `
          UPDATE public.notifications
             SET delivery_status = 'sent',
                 retry_count = LEAST(max_retries, retry_count + 1),
                 sent_at = COALESCE(sent_at, clock_timestamp()),
                 last_error = NULL
           WHERE id = $1
        `,
        [params.notificationId],
      );
    } else {
      await this.database.query(
        `
          UPDATE public.notifications
             SET delivery_status = 'failed',
                 retry_count = LEAST(max_retries, retry_count + 1),
                 last_error = $2
           WHERE id = $1
        `,
        [params.notificationId, params.errorMessage ?? 'Delivery failed'],
      );
    }
  }
}
