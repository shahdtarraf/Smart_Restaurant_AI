import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  getRestaurantDateString,
  getRestaurantDayBoundsUtc,
  getRestaurantTimeString,
} from '../common/timezone.helper.js';
import { DatabaseService } from '../database/database.module.js';
import { computeTableFitScore } from '../tables/tables.metadata.js';
import {
  TABLE_ZONE_LABELS_AR,
  type TableStatus,
  type TableZone,
} from '../tables/tables.types.js';
import {
  assertGracePeriodElapsedForNoShow,
  assertValidReservationTransition,
  parseReservationSpecialRequests,
  serializeReservationSpecialRequests,
} from './reservations-state-machine.js';
import type {
  CalendarReservationsQueryDto,
  CreateReservationDto,
  ListReservationsQueryDto,
  UpdateReservationDto,
} from './reservations.schemas.js';
import {
  RESERVATION_STATUS_LABELS_AR,
  type PaginatedResult,
  type ReservationAuditEventDto,
  type ReservationCalendarResponseDto,
  type ReservationDetailDto,
  type ReservationLinkedOrderDto,
  type ReservationStatus,
  type ReservationSummaryDto,
  type ReservationSummaryKpisDto,
} from './reservations.types.js';

export const RESERVATIONS_REPOSITORY = Symbol('RESERVATIONS_REPOSITORY');

export interface ReservationTimeConfig {
  timeZone: string;
  defaultDurationMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  defaultGraceMinutes: number;
}

export interface ReservationsRepository {
  createReservationAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateReservationDto;
    reservedFromIso: string;
    reservedUntilIso: string;
    timeZone: string;
    defaultGraceMinutes: number;
  }): Promise<ReservationDetailDto>;
  listReservations(params: {
    actor: AuthenticatedUser;
    query: ListReservationsQueryDto;
    timeZone: string;
  }): Promise<PaginatedResult<ReservationSummaryDto>>;
  getReservationCalendar(params: {
    actor: AuthenticatedUser;
    query: CalendarReservationsQueryDto;
    timeZone: string;
  }): Promise<ReservationCalendarResponseDto>;
  getReservationSummaryKpis(params: {
    timeZone: string;
  }): Promise<ReservationSummaryKpisDto>;
  getReservationDetail(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto | null>;
  updateReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    dto: UpdateReservationDto;
    resolvedWindow: { reservedFromIso: string; reservedUntilIso: string } | null;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
  confirmReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
  assignTableAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    tableId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
  seatReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    tableId?: string | null;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
  completeReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
  cancelReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    reason: string;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
  markNoShowAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    reason?: string | null;
    timeZone: string;
  }): Promise<ReservationDetailDto>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface ReservationJoinRow extends pg.QueryResultRow {
  id: string;
  confirmation_code: string;
  customer_id: string;
  customer_user_role: string;
  customer_user_name: string;
  customer_user_phone: string | null;
  customer_user_email: string;
  table_id: string | null;
  table_number: number | null;
  table_label: string | null;
  table_capacity: number | null;
  table_zone: TableZone | null;
  party_size: number;
  preferred_zone: TableZone;
  reserved_from: Date | string;
  reserved_until: Date | string;
  grace_period_minutes: number;
  status: ReservationStatus;
  reminder_sent_at: Date | string | null;
  seated_at: Date | string | null;
  cancelled_at: Date | string | null;
  cancellation_reason: string | null;
  special_requests: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function generateConfirmationCode(localDate: string): string {
  const yymmdd = localDate.replace(/-/g, '').slice(2);
  const rand = randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
  return `RES-${yymmdd}-${rand}`;
}

function mapReservationSummary(
  row: ReservationJoinRow,
  timeZone: string,
): ReservationSummaryDto {
  const parsed = parseReservationSpecialRequests(row.special_requests);
  const isGuest = parsed.meta.isGuest;
  const fromDate = new Date(row.reserved_from);
  const untilDate = new Date(row.reserved_until);
  const durationMinutes = Math.max(
    1,
    Math.round((untilDate.getTime() - fromDate.getTime()) / 60_000),
  );
  const localDate = getRestaurantDateString(fromDate, timeZone);
  const localEndDate = getRestaurantDateString(untilDate, timeZone);

  return {
    id: row.id,
    confirmationCode: row.confirmation_code,
    customerId: isGuest ? null : row.customer_id,
    isGuestReservation: isGuest,
    customerName: isGuest
      ? (parsed.meta.name ?? 'ضيف حضوري / هاتفي')
      : row.customer_user_name,
    customerPhone: isGuest
      ? (parsed.meta.phone ?? null)
      : (parsed.meta.phone ?? row.customer_user_phone),
    customerEmail: isGuest
      ? (parsed.meta.email ?? null)
      : (parsed.meta.email ?? row.customer_user_email),
    tableId: row.table_id,
    tableNumber: row.table_number !== null ? Number(row.table_number) : null,
    tableLabel: row.table_label,
    tableCapacity:
      row.table_capacity !== null ? Number(row.table_capacity) : null,
    tableZone: row.table_zone,
    partySize: Number(row.party_size),
    preferredZone: row.preferred_zone,
    preferredZoneLabelAr: TABLE_ZONE_LABELS_AR[row.preferred_zone],
    reservedFrom: fromDate.toISOString(),
    reservedUntil: untilDate.toISOString(),
    durationMinutes,
    localDate,
    localStartTime: getRestaurantTimeString(fromDate, timeZone),
    localEndTime: getRestaurantTimeString(untilDate, timeZone),
    crossesMidnight: localEndDate !== localDate,
    gracePeriodMinutes: Number(row.grace_period_minutes ?? 15),
    status: row.status,
    statusLabelAr: RESERVATION_STATUS_LABELS_AR[row.status],
    specialRequests: parsed.specialRequests,
    reservationNotes: parsed.meta.notes ?? null,
    cancellationReason: row.cancellation_reason,
    reminderSentAt: toIso(row.reminder_sent_at),
    seatedAt: toIso(row.seated_at),
    cancelledAt: toIso(row.cancelled_at),
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

const RESERVATION_SELECT_SQL = `
  SELECT
    r.id,
    r.confirmation_code,
    r.customer_id,
    cu.role::text AS customer_user_role,
    cu.full_name AS customer_user_name,
    cu.phone AS customer_user_phone,
    cu.email AS customer_user_email,
    r.table_id,
    rt.table_number,
    rt.label AS table_label,
    rt.capacity AS table_capacity,
    rt.zone AS table_zone,
    r.party_size,
    r.preferred_zone,
    r.reserved_from,
    r.reserved_until,
    r.grace_period_minutes,
    r.status,
    r.reminder_sent_at,
    r.seated_at,
    r.cancelled_at,
    r.cancellation_reason,
    r.special_requests,
    r.created_by,
    cb.full_name AS created_by_name,
    r.created_at,
    r.updated_at
  FROM public.reservations r
  JOIN public.users cu ON cu.id = r.customer_id
  LEFT JOIN public.restaurant_tables rt ON rt.id = r.table_id
  LEFT JOIN public.users cb ON cb.id = r.created_by
`;

@Injectable()
export class PgReservationsRepository implements ReservationsRepository {
  constructor(private readonly database: DatabaseService) {}

  private mapPgError(error: unknown): never {
    const pgErr = error as {
      code?: string;
      constraint?: string;
      message?: string;
    };
    const msg = pgErr?.message ?? '';

    if (
      pgErr?.code === '23P01' ||
      pgErr?.constraint === 'excl_reservations_no_table_overlap'
    ) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'RESERVATION_TIME_CONFLICT',
        message:
          'الطاولة المحددة محجوزة بالفعل في فترة زمنية متداخلة؛ يرجى اختيار وقت آخر أو طاولة بديلة',
      });
    }
    if (pgErr?.code === '23514' && msg.includes('exceeds table capacity')) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_CAPACITY_EXCEEDED',
        message: 'عدد الضيوف يتجاوز السعة القصوى للطاولة المحددة',
      });
    }
    if (pgErr?.code === '23514' && msg.includes('currently inactive')) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_INACTIVE',
        message: 'الطاولة المحددة غير نشطة حالياً ولا يمكن الحجز عليها',
      });
    }
    throw error;
  }

  private async findIdempotentReservationId(
    client: QueryableClient,
    actorId: string,
    idempotencyKey: string,
  ): Promise<string | null> {
    const res = await client.query<{ reservation_id: string }>(
      `
        SELECT r.id AS reservation_id
        FROM public.notifications n
        JOIN public.reservations r ON r.id = n.related_entity_id
        WHERE n.related_entity_type = 'reservation'
          AND n.payload ->> 'eventType' = 'reservation_created'
          AND n.payload ->> 'actorId' = $1
          AND n.payload ->> 'idempotencyKey' = $2
        ORDER BY n.created_at DESC
        LIMIT 1
      `,
      [actorId, idempotencyKey],
    );
    return res.rows[0]?.reservation_id ?? null;
  }

  private async recordAuditNotification(
    client: QueryableClient,
    params: {
      recipientUserId: string;
      type: 'reservation_confirmation' | 'reservation_reminder';
      reservationId: string;
      confirmationCode: string;
      titleAr: string;
      messageAr: string;
      actor: AuthenticatedUser;
      eventType: string;
      extraPayload?: Record<string, unknown>;
    },
  ): Promise<void> {
    await client.query(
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
          sent_at
        ) VALUES (
          $1,
          $2::public.notification_category,
          'in_app',
          $3,
          $4,
          $5,
          'reservation',
          $6,
          $7::jsonb,
          'sent',
          false,
          clock_timestamp()
        )
      `,
      [
        params.recipientUserId,
        params.type,
        params.titleAr,
        params.messageAr,
        `/reservations/${params.reservationId}`,
        params.reservationId,
        JSON.stringify({
          eventType: params.eventType,
          confirmationCode: params.confirmationCode,
          actorId: params.actor.id,
          actorName: params.actor.fullName,
          ...params.extraPayload,
        }),
      ],
    );
  }

  /**
   * يقفل الطاولة المستهدفة بترتيب حتمي ويتحقق من السعة والحالة وعدم وجود أي تداخل زمني
   * قبل إدراج أو تعديل الحجز (إضافةً إلى قيد GiST في PostgreSQL كطبقة حماية ثانية لا تُخترق).
   */
  private async lockAndValidateTableForWindow(
    client: QueryableClient,
    params: {
      tableId: string;
      partySize: number;
      reservedFromIso: string;
      reservedUntilIso: string;
      excludeReservationId?: string | null;
      lockExtraTableId?: string | null;
    },
  ): Promise<{
    id: string;
    tableNumber: number;
    label: string;
    capacity: number;
    status: TableStatus;
  }> {
    const idsToLock = [params.tableId];
    if (params.lockExtraTableId && params.lockExtraTableId !== params.tableId) {
      idsToLock.push(params.lockExtraTableId);
    }
    idsToLock.sort();

    const tablesRes = await client.query<{
      id: string;
      table_number: number;
      label: string;
      capacity: number;
      status: TableStatus;
      is_active: boolean;
    }>(
      `
        SELECT id, table_number, label, capacity, status, is_active
        FROM public.restaurant_tables
        WHERE id = ANY($1::uuid[])
        ORDER BY id ASC
        FOR UPDATE
      `,
      [idsToLock],
    );

    const target = tablesRes.rows.find((r) => r.id === params.tableId);
    if (!target) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_NOT_FOUND',
        message: 'الطاولة المحددة غير موجودة',
      });
    }
    if (!target.is_active || target.status === 'out_of_service') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_UNAVAILABLE',
        message: `الطاولة "${target.label}" غير نشطة أو خارج الخدمة حالياً`,
      });
    }
    if (Number(target.capacity) < params.partySize) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_CAPACITY_EXCEEDED',
        message: `سعة الطاولة "${target.label}" (${target.capacity} مقاعد) لا تستوعب ${params.partySize} ضيوف`,
      });
    }

    const overlapRes = await client.query<{
      id: string;
      confirmation_code: string;
    }>(
      `
        SELECT id, confirmation_code
        FROM public.reservations
        WHERE table_id = $1
          AND status IN ('pending', 'confirmed', 'reminded', 'seated')
          AND ($4::uuid IS NULL OR id <> $4::uuid)
          AND tstzrange(reserved_from, reserved_until, '[)')
              && tstzrange($2::timestamptz, $3::timestamptz, '[)')
        LIMIT 1
      `,
      [
        params.tableId,
        params.reservedFromIso,
        params.reservedUntilIso,
        params.excludeReservationId ?? null,
      ],
    );

    if (overlapRes.rows[0]) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'RESERVATION_TIME_CONFLICT',
        message: `تتعارض الفترة المطلوبة مع حجز قائم (${overlapRes.rows[0].confirmation_code}) على الطاولة "${target.label}"`,
      });
    }

    // منع تخصيص طاولة محجوزة حالياً لضيف في قائمة الانتظار خلال نافذة فورية (ساعة قادمة)
    const waitlistHoldRes = await client.query<{ id: string }>(
      `
        SELECT id
        FROM public.waitlist_entries
        WHERE assigned_table_id = $1
          AND status = 'notified'
          AND (expires_at IS NULL OR expires_at > clock_timestamp())
          AND $2::timestamptz <= clock_timestamp() + interval '60 minutes'
          AND $3::timestamptz >= clock_timestamp()
        LIMIT 1
      `,
      [params.tableId, params.reservedFromIso, params.reservedUntilIso],
    );

    if (waitlistHoldRes.rows[0]) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'TABLE_HELD_BY_WAITLIST',
        message: `الطاولة "${target.label}" مخصصة حالياً لضيف تم استدعاؤه من قائمة الانتظار`,
      });
    }

    return {
      id: target.id,
      tableNumber: Number(target.table_number),
      label: target.label,
      capacity: Number(target.capacity),
      status: target.status,
    };
  }

  private async pickBestAvailableTableLocked(
    client: QueryableClient,
    params: {
      partySize: number;
      preferredZone: TableZone;
      reservedFromIso: string;
      reservedUntilIso: string;
    },
  ): Promise<string | null> {
    const candidatesRes = await client.query<{
      id: string;
      table_number: number;
      capacity: number;
      zone: TableZone;
      status: TableStatus;
    }>(
      `
        SELECT t.id, t.table_number, t.capacity, t.zone, t.status
        FROM public.restaurant_tables t
        WHERE t.is_active = true
          AND t.status <> 'out_of_service'
          AND t.capacity >= $1
          AND NOT EXISTS (
            SELECT 1
            FROM public.reservations r
            WHERE r.table_id = t.id
              AND r.status IN ('pending', 'confirmed', 'reminded', 'seated')
              AND tstzrange(r.reserved_from, r.reserved_until, '[)')
                  && tstzrange($2::timestamptz, $3::timestamptz, '[)')
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.waitlist_entries w
            WHERE w.assigned_table_id = t.id
              AND w.status = 'notified'
              AND (w.expires_at IS NULL OR w.expires_at > clock_timestamp())
              AND $2::timestamptz <= clock_timestamp() + interval '60 minutes'
              AND $3::timestamptz >= clock_timestamp()
          )
        ORDER BY t.id ASC
        FOR UPDATE OF t
      `,
      [params.partySize, params.reservedFromIso, params.reservedUntilIso],
    );

    if (candidatesRes.rows.length === 0) return null;

    const scored = candidatesRes.rows
      .map((t) => ({
        id: t.id,
        capacity: Number(t.capacity),
        tableNumber: Number(t.table_number),
        score: computeTableFitScore({
          capacity: Number(t.capacity),
          partySize: params.partySize,
          zone: t.zone,
          preferredZone: params.preferredZone,
          status: t.status,
        }),
      }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.capacity - b.capacity ||
          a.tableNumber - b.tableNumber,
      );

    return scored[0]?.id ?? null;
  }

  private async syncTableReservedStatusIfImminent(
    client: QueryableClient,
    tableId: string | null,
    reservedFromIso: string,
  ): Promise<void> {
    if (!tableId) return;
    await client.query(
      `
        UPDATE public.restaurant_tables
           SET status = 'reserved'::public.restaurant_table_status
         WHERE id = $1
           AND is_active = true
           AND status = 'available'
           AND $2::timestamptz <= clock_timestamp() + interval '2 hours'
           AND $2::timestamptz >= clock_timestamp() - interval '1 hour'
      `,
      [tableId, reservedFromIso],
    );
  }

  private async releaseTableIfNoOtherImminentBooking(
    client: QueryableClient,
    tableId: string | null,
    excludeReservationId: string,
  ): Promise<void> {
    if (!tableId) return;
    const otherRes = await client.query<{ cnt: number }>(
      `
        SELECT COUNT(*)::int AS cnt
        FROM public.reservations
        WHERE table_id = $1
          AND id <> $2
          AND status IN ('confirmed', 'reminded', 'seated')
          AND reserved_from <= clock_timestamp() + interval '2 hours'
          AND reserved_until > clock_timestamp()
      `,
      [tableId, excludeReservationId],
    );
    const otherWaitlistRes = await client.query<{ cnt: number }>(
      `
        SELECT COUNT(*)::int AS cnt
        FROM public.waitlist_entries
        WHERE assigned_table_id = $1
          AND status = 'notified'
          AND (expires_at IS NULL OR expires_at > clock_timestamp())
      `,
      [tableId],
    );

    if (
      (otherRes.rows[0]?.cnt ?? 0) === 0 &&
      (otherWaitlistRes.rows[0]?.cnt ?? 0) === 0
    ) {
      await client.query(
        `
          UPDATE public.restaurant_tables
             SET status = 'available'::public.restaurant_table_status
           WHERE id = $1
             AND status = 'reserved'
        `,
        [tableId],
      );
    }
  }

  private async fetchDetailWithClient(
    client: QueryableClient,
    reservationId: string,
    timeZone: string,
  ): Promise<ReservationDetailDto | null> {
    const headerRes = await client.query<ReservationJoinRow>(
      `${RESERVATION_SELECT_SQL} WHERE r.id = $1 LIMIT 1`,
      [reservationId],
    );
    const row = headerRes.rows[0];
    if (!row) return null;

    const auditRes = await client.query<{
      id: string;
      type: string;
      title_ar: string;
      message_ar: string;
      payload: { eventType?: string; actorName?: string } | null;
      created_at: Date | string;
    }>(
      `
        SELECT id, type, title_ar, message_ar, payload, created_at
        FROM public.notifications
        WHERE related_entity_type = 'reservation'
          AND related_entity_id = $1
        ORDER BY created_at ASC
      `,
      [reservationId],
    );
    const ordersRes = await client.query<{
      id: string;
      order_number: string;
      order_status: string;
      payment_status: string;
      total_amount: string | number;
      placed_at: Date | string;
    }>(
      `
        SELECT id, order_number, order_status, payment_status, total_amount, placed_at
        FROM public.orders
        WHERE reservation_id = $1
        ORDER BY placed_at DESC
      `,
      [reservationId],
    );

    const summary = mapReservationSummary(row, timeZone);
    const auditEvents: ReservationAuditEventDto[] = auditRes.rows.map((a) => ({
      id: a.id,
      eventType: a.payload?.eventType ?? a.type,
      titleAr: a.title_ar,
      messageAr: a.message_ar,
      actorName: a.payload?.actorName ?? null,
      createdAt: toIso(a.created_at) ?? new Date().toISOString(),
    }));
    const linkedOrders: ReservationLinkedOrderDto[] = ordersRes.rows.map(
      (o) => ({
        id: o.id,
        orderNumber: o.order_number,
        orderStatus: o.order_status,
        paymentStatus: o.payment_status,
        totalAmount: Number(o.total_amount),
        placedAt: toIso(o.placed_at) ?? new Date().toISOString(),
      }),
    );

    return {
      ...summary,
      auditEvents,
      linkedOrders,
    };
  }

  private assertCustomerOwnership(
    actor: AuthenticatedUser,
    row: { customer_id: string; special_requests: string | null },
  ): void {
    if (actor.role !== 'customer') return;
    const parsed = parseReservationSpecialRequests(row.special_requests);
    if (parsed.meta.isGuest || row.customer_id !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'RESERVATION_ACCESS_DENIED',
        message: 'لا تملك صلاحية الوصول إلى حجز لا يخص حسابك',
      });
    }
  }

  async createReservationAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateReservationDto;
    reservedFromIso: string;
    reservedUntilIso: string;
    timeZone: string;
    defaultGraceMinutes: number;
  }): Promise<ReservationDetailDto> {
    const {
      actor,
      dto,
      reservedFromIso,
      reservedUntilIso,
      timeZone,
      defaultGraceMinutes,
    } = params;

    const isCustomerActor = actor.role === 'customer';
    const isGuestBooking = !isCustomerActor && !dto.customerId;

    if (isGuestBooking) {
      if (!dto.customerName || dto.customerName.trim().length < 2) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'GUEST_NAME_REQUIRED',
          message:
            'يجب إدخال اسم الضيف عند إنشاء حجز هاتفي أو حضوري دون حساب مسجل',
        });
      }
      if (!dto.customerPhone || dto.customerPhone.trim().length < 7) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'GUEST_PHONE_REQUIRED',
          message:
            'يجب إدخال رقم هاتف صالح للضيف عند إنشاء حجز دون حساب مسجل',
        });
      }
    }

    const dbCustomerId = isCustomerActor
      ? actor.id
      : (dto.customerId ?? actor.id);

    const initialStatus: ReservationStatus = isCustomerActor
      ? 'pending'
      : (dto.initialStatus ?? 'confirmed');

    const preferredZone: TableZone = dto.preferredZone ?? 'indoor';
    const gracePeriodMinutes = dto.gracePeriodMinutes ?? defaultGraceMinutes;
    const localDate = getRestaurantDateString(new Date(reservedFromIso), timeZone);

    let createdId = '';
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        createdId = await this.database.withTransaction(async (client) => {
          if (dto.idempotencyKey) {
            await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
              `res_create:${actor.id}:${dto.idempotencyKey}`,
            ]);
            const existingId = await this.findIdempotentReservationId(
              client,
              actor.id,
              dto.idempotencyKey,
            );
            if (existingId) {
              return existingId;
            }
          }

          if (!isGuestBooking && !isCustomerActor) {
            const custCheck = await client.query<{ id: string }>(
              `SELECT id FROM public.users WHERE id = $1 LIMIT 1`,
              [dbCustomerId],
            );
            if (custCheck.rowCount === 0) {
              throw new BadRequestException({
                statusCode: 400,
                errorCode: 'INVALID_CUSTOMER_ID',
                message: 'الزبون المحدد غير موجود في النظام',
              });
            }
          }

          let assignedTableId: string | null = dto.tableId ?? null;
          if (assignedTableId) {
            await this.lockAndValidateTableForWindow(client, {
              tableId: assignedTableId,
              partySize: dto.partySize,
              reservedFromIso,
              reservedUntilIso,
            });
          } else if (dto.autoAssignTable) {
            assignedTableId = await this.pickBestAvailableTableLocked(client, {
              partySize: dto.partySize,
              preferredZone,
              reservedFromIso,
              reservedUntilIso,
            });
          }

          const encodedSpecialRequests = serializeReservationSpecialRequests({
            specialRequests: dto.specialRequests ?? null,
            meta: {
              isGuest: isGuestBooking,
              name: isGuestBooking ? dto.customerName?.trim() : null,
              phone: dto.customerPhone?.trim() || null,
              email: dto.customerEmail?.trim() || null,
              notes: dto.reservationNotes?.trim() || null,
            },
          });

          const confirmationCode = generateConfirmationCode(localDate);
          const insertRes = await client.query<{ id: string }>(
            `
              INSERT INTO public.reservations (
                confirmation_code,
                customer_id,
                table_id,
                party_size,
                preferred_zone,
                reserved_from,
                reserved_until,
                grace_period_minutes,
                status,
                special_requests,
                created_by
              ) VALUES (
                $1,
                $2,
                $3,
                $4,
                $5::public.table_zone,
                $6::timestamptz,
                $7::timestamptz,
                $8,
                $9::public.reservation_status,
                $10,
                $11
              )
              RETURNING id
            `,
            [
              confirmationCode,
              dbCustomerId,
              assignedTableId,
              dto.partySize,
              preferredZone,
              reservedFromIso,
              reservedUntilIso,
              gracePeriodMinutes,
              initialStatus,
              encodedSpecialRequests,
              actor.id,
            ],
          );

          const newId = insertRes.rows[0].id;
          if (initialStatus === 'confirmed') {
            await this.syncTableReservedStatusIfImminent(
              client,
              assignedTableId,
              reservedFromIso,
            );
          }

          await this.recordAuditNotification(client, {
            recipientUserId: dbCustomerId,
            type: 'reservation_confirmation',
            reservationId: newId,
            confirmationCode,
            titleAr: `إنشاء حجز جديد ${confirmationCode}`,
            messageAr: `تم تسجيل الحجز لعدد ${dto.partySize} ضيوف بتاريخ ${localDate} (${RESERVATION_STATUS_LABELS_AR[initialStatus]}).`,
            actor,
            eventType: 'reservation_created',
            extraPayload: {
              idempotencyKey: dto.idempotencyKey ?? null,
              tableId: assignedTableId,
              partySize: dto.partySize,
              status: initialStatus,
            },
          });

          return newId;
        });
        break;
      } catch (err) {
        const pgErr = err as { code?: string; constraint?: string };
        if (
          pgErr?.code === '23505' &&
          (pgErr.constraint === 'reservations_confirmation_code_key' ||
            String((err as Error).message).includes('confirmation_code')) &&
          attempt < maxAttempts
        ) {
          continue;
        }
        this.mapPgError(err);
      }
    }

    const detail = await this.fetchDetailWithClient(
      this.database,
      createdId,
      timeZone,
    );
    if (!detail) {
      throw new Error('Created reservation disappeared after commit');
    }
    return detail;
  }

  async listReservations(params: {
    actor: AuthenticatedUser;
    query: ListReservationsQueryDto;
    timeZone: string;
  }): Promise<PaginatedResult<ReservationSummaryDto>> {
    const { actor, query, timeZone } = params;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (actor.role === 'customer') {
      values.push(actor.id);
      conditions.push(
        `r.customer_id = $${values.length} AND COALESCE(r.special_requests, '') NOT LIKE '%"isGuest":true%'`,
      );
    }

    const view = query.view ?? 'all';
    const todayStr = getRestaurantDateString(new Date(), timeZone);
    if (view === 'daily') {
      const targetDate = query.date ?? todayStr;
      const bounds = getRestaurantDayBoundsUtc(targetDate, timeZone);
      values.push(bounds.startIso, bounds.endExclusiveIso);
      conditions.push(
        `r.reserved_from < $${values.length}::timestamptz AND r.reserved_until > $${values.length - 1}::timestamptz`,
      );
    } else if (view === 'upcoming') {
      conditions.push(
        `r.status IN ('pending', 'confirmed', 'reminded') AND r.reserved_until > clock_timestamp()`,
      );
    } else if (view === 'cancelled') {
      conditions.push(`r.status = 'cancelled'`);
    } else if (view === 'no_show') {
      conditions.push(`r.status = 'no_show'`);
    } else if (view === 'history') {
      conditions.push(
        `(r.status IN ('completed', 'cancelled', 'no_show') OR r.reserved_until <= clock_timestamp())`,
      );
    }

    if (query.date && view !== 'daily') {
      const bounds = getRestaurantDayBoundsUtc(query.date, timeZone);
      values.push(bounds.startIso, bounds.endExclusiveIso);
      conditions.push(
        `r.reserved_from < $${values.length}::timestamptz AND r.reserved_until > $${values.length - 1}::timestamptz`,
      );
    }
    if (query.fromDate) {
      const bounds = getRestaurantDayBoundsUtc(query.fromDate, timeZone);
      values.push(bounds.startIso);
      conditions.push(`r.reserved_until > $${values.length}::timestamptz`);
    }
    if (query.toDate) {
      const bounds = getRestaurantDayBoundsUtc(query.toDate, timeZone);
      values.push(bounds.endExclusiveIso);
      conditions.push(`r.reserved_from < $${values.length}::timestamptz`);
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(`r.status = $${values.length}::public.reservation_status`);
    }
    if (query.tableId) {
      values.push(query.tableId);
      conditions.push(`r.table_id = $${values.length}::uuid`);
    }
    if (query.partySize !== undefined) {
      values.push(query.partySize);
      conditions.push(`r.party_size = $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      const p = `$${values.length}`;
      conditions.push(
        `(r.confirmation_code ILIKE ${p} OR cu.full_name ILIKE ${p} OR COALESCE(cu.phone, '') ILIKE ${p} OR COALESCE(r.special_requests, '') ILIKE ${p})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy =
      view === 'upcoming' || view === 'daily'
        ? `ORDER BY r.reserved_from ASC`
        : `ORDER BY r.reserved_from DESC`;

    const countValues = [...values];
    values.push(pageSize, offset);

    const [countRes, listRes] = await Promise.all([
      this.database.query<{ total: number }>(
        `
          SELECT COUNT(*)::int AS total
          FROM public.reservations r
          JOIN public.users cu ON cu.id = r.customer_id
          ${whereClause}
        `,
        countValues,
      ),
      this.database.query<ReservationJoinRow>(
        `
          ${RESERVATION_SELECT_SQL}
          ${whereClause}
          ${orderBy}
          LIMIT $${values.length - 1} OFFSET $${values.length}
        `,
        values,
      ),
    ]);

    const total = Number(countRes.rows[0]?.total ?? 0);
    return {
      items: listRes.rows.map((r) => mapReservationSummary(r, timeZone)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getReservationCalendar(params: {
    actor: AuthenticatedUser;
    query: CalendarReservationsQueryDto;
    timeZone: string;
  }): Promise<ReservationCalendarResponseDto> {
    const { actor, query, timeZone } = params;
    const fromBounds = getRestaurantDayBoundsUtc(query.fromDate, timeZone);
    const toBounds = getRestaurantDayBoundsUtc(query.toDate, timeZone);

    const conditions: string[] = [
      `r.reserved_from < $2::timestamptz AND r.reserved_until > $1::timestamptz`,
    ];
    const values: unknown[] = [fromBounds.startIso, toBounds.endExclusiveIso];

    if (actor.role === 'customer') {
      values.push(actor.id);
      conditions.push(
        `r.customer_id = $${values.length} AND COALESCE(r.special_requests, '') NOT LIKE '%"isGuest":true%'`,
      );
    }
    if (query.zone) {
      values.push(query.zone);
      conditions.push(`r.preferred_zone = $${values.length}::public.table_zone`);
    }
    if (query.tableId) {
      values.push(query.tableId);
      conditions.push(`r.table_id = $${values.length}::uuid`);
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(`r.status = $${values.length}::public.reservation_status`);
    }

    const res = await this.database.query<ReservationJoinRow>(
      `
        ${RESERVATION_SELECT_SQL}
        WHERE ${conditions.join(' AND ')}
        ORDER BY r.reserved_from ASC
        LIMIT 500
      `,
      values,
    );

    return {
      fromDate: query.fromDate,
      toDate: query.toDate,
      restaurantTimezone: timeZone,
      items: res.rows.map((r) => mapReservationSummary(r, timeZone)),
    };
  }

  async getReservationSummaryKpis(params: {
    timeZone: string;
  }): Promise<ReservationSummaryKpisDto> {
    const todayStr = getRestaurantDateString(new Date(), params.timeZone);
    const { startIso, endExclusiveIso } = getRestaurantDayBoundsUtc(
      todayStr,
      params.timeZone,
    );

    const res = await this.database.query<{
      today_total: number;
      upcoming_count: number;
      pending_count: number;
      confirmed_count: number;
      seated_count: number;
      completed_today_count: number;
      cancelled_count: number;
      no_show_count: number;
      resolved_count: number;
      total_guests_today: number;
    }>(
      `
        SELECT
          COUNT(*) FILTER (
            WHERE reserved_from < $2::timestamptz AND reserved_until > $1::timestamptz
          )::int AS today_total,
          COUNT(*) FILTER (
            WHERE status IN ('pending', 'confirmed', 'reminded') AND reserved_until > clock_timestamp()
          )::int AS upcoming_count,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
          COUNT(*) FILTER (WHERE status IN ('confirmed', 'reminded'))::int AS confirmed_count,
          COUNT(*) FILTER (WHERE status = 'seated')::int AS seated_count,
          COUNT(*) FILTER (
            WHERE status = 'completed'
              AND reserved_from < $2::timestamptz AND reserved_until > $1::timestamptz
          )::int AS completed_today_count,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
          COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show_count,
          COUNT(*) FILTER (WHERE status IN ('seated', 'completed', 'no_show'))::int AS resolved_count,
          COALESCE(SUM(party_size) FILTER (
            WHERE reserved_from < $2::timestamptz
              AND reserved_until > $1::timestamptz
              AND status NOT IN ('cancelled', 'no_show')
          ), 0)::int AS total_guests_today
        FROM public.reservations
      `,
      [startIso, endExclusiveIso],
    );

    const row = res.rows[0];
    const resolved = Number(row?.resolved_count ?? 0);
    const noShow = Number(row?.no_show_count ?? 0);
    const noShowRatePct =
      resolved > 0 ? Math.round((noShow / resolved) * 10_000) / 100 : 0;

    return {
      restaurantDate: todayStr,
      restaurantTimezone: params.timeZone,
      todayTotal: Number(row?.today_total ?? 0),
      upcomingCount: Number(row?.upcoming_count ?? 0),
      pendingCount: Number(row?.pending_count ?? 0),
      confirmedCount: Number(row?.confirmed_count ?? 0),
      seatedCount: Number(row?.seated_count ?? 0),
      completedTodayCount: Number(row?.completed_today_count ?? 0),
      cancelledCount: Number(row?.cancelled_count ?? 0),
      noShowCount: noShow,
      noShowRatePct,
      totalGuestsToday: Number(row?.total_guests_today ?? 0),
    };
  }

  async getReservationDetail(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto | null> {
    const detail = await this.fetchDetailWithClient(
      this.database,
      params.reservationId,
      params.timeZone,
    );
    if (!detail) return null;
    if (
      params.actor.role === 'customer' &&
      (detail.isGuestReservation || detail.customerId !== params.actor.id)
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'RESERVATION_ACCESS_DENIED',
        message: 'لا تملك صلاحية عرض حجز لا يخص حسابك',
      });
    }
    return detail;
  }

  async updateReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    dto: UpdateReservationDto;
    resolvedWindow: { reservedFromIso: string; reservedUntilIso: string } | null;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, dto, resolvedWindow, timeZone } = params;

    try {
      await this.database.withTransaction(async (client) => {
        const lockRes = await client.query<{
          id: string;
          confirmation_code: string;
          customer_id: string;
          table_id: string | null;
          party_size: number;
          preferred_zone: TableZone;
          reserved_from: Date | string;
          reserved_until: Date | string;
          grace_period_minutes: number;
          status: ReservationStatus;
          special_requests: string | null;
        }>(
          `SELECT * FROM public.reservations WHERE id = $1 FOR UPDATE`,
          [reservationId],
        );
        const existing = lockRes.rows[0];
        if (!existing) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'RESERVATION_NOT_FOUND',
            message: 'الحجز المطلوب غير موجود',
          });
        }

        this.assertCustomerOwnership(actor, existing);

        if (
          existing.status === 'completed' ||
          existing.status === 'cancelled' ||
          existing.status === 'no_show'
        ) {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'RESERVATION_IMMUTABLE_STATE',
            message: `لا يمكن تعديل حجز في حالة "${RESERVATION_STATUS_LABELS_AR[existing.status]}"`,
          });
        }
        if (actor.role === 'customer' && existing.status === 'seated') {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'RESERVATION_ALREADY_SEATED',
            message: 'لا يمكن للزبون تعديل الحجز بعد الجلوس على الطاولة',
          });
        }

        const nextPartySize = dto.partySize ?? Number(existing.party_size);
        const nextZone = dto.preferredZone ?? existing.preferred_zone;
        const nextFrom =
          resolvedWindow?.reservedFromIso ??
          new Date(existing.reserved_from).toISOString();
        const nextUntil =
          resolvedWindow?.reservedUntilIso ??
          new Date(existing.reserved_until).toISOString();
        const nextTableId =
          dto.tableId !== undefined ? dto.tableId : existing.table_id;
        const nextGrace =
          dto.gracePeriodMinutes ?? Number(existing.grace_period_minutes);

        if (nextTableId) {
          await this.lockAndValidateTableForWindow(client, {
            tableId: nextTableId,
            partySize: nextPartySize,
            reservedFromIso: nextFrom,
            reservedUntilIso: nextUntil,
            excludeReservationId: reservationId,
            lockExtraTableId: existing.table_id,
          });
        }

        const parsed = parseReservationSpecialRequests(existing.special_requests);
        const nextSpecial = serializeReservationSpecialRequests({
          specialRequests:
            dto.specialRequests !== undefined
              ? dto.specialRequests
              : parsed.specialRequests,
          meta: {
            isGuest: parsed.meta.isGuest,
            name:
              parsed.meta.isGuest && dto.customerName !== undefined
                ? dto.customerName
                : parsed.meta.name,
            phone:
              dto.customerPhone !== undefined
                ? dto.customerPhone
                : parsed.meta.phone,
            email:
              dto.customerEmail !== undefined
                ? dto.customerEmail
                : parsed.meta.email,
            notes:
              dto.reservationNotes !== undefined
                ? dto.reservationNotes
                : parsed.meta.notes,
          },
        });

        await client.query(
          `
            UPDATE public.reservations
               SET party_size = $2,
                   preferred_zone = $3::public.table_zone,
                   table_id = $4,
                   reserved_from = $5::timestamptz,
                   reserved_until = $6::timestamptz,
                   grace_period_minutes = $7,
                   special_requests = $8
             WHERE id = $1
          `,
          [
            reservationId,
            nextPartySize,
            nextZone,
            nextTableId,
            nextFrom,
            nextUntil,
            nextGrace,
            nextSpecial,
          ],
        );

        if (existing.table_id && existing.table_id !== nextTableId) {
          await this.releaseTableIfNoOtherImminentBooking(
            client,
            existing.table_id,
            reservationId,
          );
        }
        if (
          nextTableId &&
          (existing.status === 'confirmed' || existing.status === 'reminded')
        ) {
          await this.syncTableReservedStatusIfImminent(
            client,
            nextTableId,
            nextFrom,
          );
        }

        await this.recordAuditNotification(client, {
          recipientUserId: existing.customer_id,
          type: 'reservation_confirmation',
          reservationId,
          confirmationCode: existing.confirmation_code,
          titleAr: `تعديل الحجز ${existing.confirmation_code}`,
          messageAr: `تم تحديث بيانات الحجز بواسطة ${actor.fullName}.`,
          actor,
          eventType: 'reservation_updated',
        });
      });
    } catch (err) {
      this.mapPgError(err);
    }

    const updated = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!updated) throw new Error('Reservation disappeared after update');
    return updated;
  }

  async confirmReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, timeZone } = params;

    try {
      await this.database.withTransaction(async (client) => {
        const lockRes = await client.query<{
          id: string;
          confirmation_code: string;
          customer_id: string;
          table_id: string | null;
          party_size: number;
          reserved_from: Date | string;
          reserved_until: Date | string;
          status: ReservationStatus;
        }>(
          `SELECT * FROM public.reservations WHERE id = $1 FOR UPDATE`,
          [reservationId],
        );
        const existing = lockRes.rows[0];
        if (!existing) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'RESERVATION_NOT_FOUND',
            message: 'الحجز المطلوب غير موجود',
          });
        }

        assertValidReservationTransition(existing.status, 'confirmed');

        const fromIso = new Date(existing.reserved_from).toISOString();
        const untilIso = new Date(existing.reserved_until).toISOString();

        if (existing.table_id) {
          await this.lockAndValidateTableForWindow(client, {
            tableId: existing.table_id,
            partySize: Number(existing.party_size),
            reservedFromIso: fromIso,
            reservedUntilIso: untilIso,
            excludeReservationId: reservationId,
          });
        }

        await client.query(
          `UPDATE public.reservations SET status = 'confirmed'::public.reservation_status WHERE id = $1`,
          [reservationId],
        );

        await this.syncTableReservedStatusIfImminent(
          client,
          existing.table_id,
          fromIso,
        );

        await this.recordAuditNotification(client, {
          recipientUserId: existing.customer_id,
          type: 'reservation_confirmation',
          reservationId,
          confirmationCode: existing.confirmation_code,
          titleAr: `تأكيد الحجز ${existing.confirmation_code}`,
          messageAr: `تم تأكيد الحجز بنجاح بواسطة ${actor.fullName}.`,
          actor,
          eventType: 'reservation_confirmed',
        });
      });
    } catch (err) {
      this.mapPgError(err);
    }

    const detail = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!detail) throw new Error('Reservation disappeared after confirm');
    return detail;
  }

  async assignTableAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    tableId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, tableId, timeZone } = params;

    try {
      await this.database.withTransaction(async (client) => {
        const lockRes = await client.query<{
          id: string;
          confirmation_code: string;
          customer_id: string;
          table_id: string | null;
          party_size: number;
          reserved_from: Date | string;
          reserved_until: Date | string;
          status: ReservationStatus;
        }>(
          `SELECT * FROM public.reservations WHERE id = $1 FOR UPDATE`,
          [reservationId],
        );
        const existing = lockRes.rows[0];
        if (!existing) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'RESERVATION_NOT_FOUND',
            message: 'الحجز المطلوب غير موجود',
          });
        }

        if (
          existing.status === 'completed' ||
          existing.status === 'cancelled' ||
          existing.status === 'no_show'
        ) {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'CANNOT_ASSIGN_TABLE_TO_CLOSED_RESERVATION',
            message: 'لا يمكن تخصيص أو نقل طاولة لحجز مغلق أو ملغي',
          });
        }

        const fromIso = new Date(existing.reserved_from).toISOString();
        const untilIso = new Date(existing.reserved_until).toISOString();

        const targetTable = await this.lockAndValidateTableForWindow(client, {
          tableId,
          partySize: Number(existing.party_size),
          reservedFromIso: fromIso,
          reservedUntilIso: untilIso,
          excludeReservationId: reservationId,
          lockExtraTableId: existing.table_id,
        });

        await client.query(
          `UPDATE public.reservations SET table_id = $2 WHERE id = $1`,
          [reservationId, tableId],
        );

        if (existing.table_id && existing.table_id !== tableId) {
          if (existing.status === 'seated') {
            await client.query(
              `UPDATE public.restaurant_tables SET status = 'cleaning'::public.restaurant_table_status WHERE id = $1 AND status = 'occupied'`,
              [existing.table_id],
            );
            await client.query(
              `UPDATE public.restaurant_tables SET status = 'occupied'::public.restaurant_table_status WHERE id = $1`,
              [tableId],
            );
          } else {
            await this.releaseTableIfNoOtherImminentBooking(
              client,
              existing.table_id,
              reservationId,
            );
          }
        }

        if (existing.status === 'confirmed' || existing.status === 'reminded') {
          await this.syncTableReservedStatusIfImminent(client, tableId, fromIso);
        }

        await this.recordAuditNotification(client, {
          recipientUserId: existing.customer_id,
          type: 'reservation_confirmation',
          reservationId,
          confirmationCode: existing.confirmation_code,
          titleAr: `تخصيص طاولة للحجز ${existing.confirmation_code}`,
          messageAr: `تم تعيين الطاولة "${targetTable.label}" (رقم ${targetTable.tableNumber}) للحجز بواسطة ${actor.fullName}.`,
          actor,
          eventType: 'reservation_updated',
          extraPayload: {
            previousTableId: existing.table_id,
            newTableId: tableId,
          },
        });
      });
    } catch (err) {
      this.mapPgError(err);
    }

    const detail = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!detail) throw new Error('Reservation disappeared after table assignment');
    return detail;
  }

  async seatReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    tableId?: string | null;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, tableId, timeZone } = params;

    try {
      await this.database.withTransaction(async (client) => {
        const lockRes = await client.query<{
          id: string;
          confirmation_code: string;
          customer_id: string;
          table_id: string | null;
          party_size: number;
          reserved_from: Date | string;
          reserved_until: Date | string;
          status: ReservationStatus;
        }>(
          `SELECT * FROM public.reservations WHERE id = $1 FOR UPDATE`,
          [reservationId],
        );
        const existing = lockRes.rows[0];
        if (!existing) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'RESERVATION_NOT_FOUND',
            message: 'الحجز المطلوب غير موجود',
          });
        }

        assertValidReservationTransition(existing.status, 'seated');

        const finalTableId = tableId ?? existing.table_id;
        if (!finalTableId) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'TABLE_REQUIRED_TO_SEAT',
            message: 'يجب تخصيص طاولة صالحة قبل تسجيل جلوس الضيوف',
          });
        }

        const targetTable = await this.lockAndValidateTableForWindow(client, {
          tableId: finalTableId,
          partySize: Number(existing.party_size),
          reservedFromIso: new Date(existing.reserved_from).toISOString(),
          reservedUntilIso: new Date(existing.reserved_until).toISOString(),
          excludeReservationId: reservationId,
          lockExtraTableId: existing.table_id,
        });

        const otherSeated = await client.query<{ cnt: number }>(
          `
            SELECT COUNT(*)::int AS cnt
            FROM public.reservations
            WHERE table_id = $1 AND status = 'seated' AND id <> $2
          `,
          [finalTableId, reservationId],
        );
        if (
          (otherSeated.rows[0]?.cnt ?? 0) > 0 ||
          targetTable.status === 'occupied'
        ) {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'TABLE_CURRENTLY_OCCUPIED',
            message: `الطاولة "${targetTable.label}" مشغولة حالياً ولا يمكن إجلاس حجز آخر عليها`,
          });
        }

        await client.query(
          `
            UPDATE public.reservations
               SET status = 'seated'::public.reservation_status,
                   table_id = $2,
                   seated_at = COALESCE(seated_at, clock_timestamp())
             WHERE id = $1
          `,
          [reservationId, finalTableId],
        );

        await client.query(
          `
            UPDATE public.restaurant_tables
               SET status = 'occupied'::public.restaurant_table_status
             WHERE id = $1
          `,
          [finalTableId],
        );

        if (existing.table_id && existing.table_id !== finalTableId) {
          await this.releaseTableIfNoOtherImminentBooking(
            client,
            existing.table_id,
            reservationId,
          );
        }

        await this.recordAuditNotification(client, {
          recipientUserId: existing.customer_id,
          type: 'reservation_confirmation',
          reservationId,
          confirmationCode: existing.confirmation_code,
          titleAr: `تسجيل جلوس الحجز ${existing.confirmation_code}`,
          messageAr: `تم إجلاس الضيوف على الطاولة "${targetTable.label}" وتحويل حالتها إلى مشغولة.`,
          actor,
          eventType: 'reservation_seated',
          extraPayload: { tableId: finalTableId },
        });
      });
    } catch (err) {
      this.mapPgError(err);
    }

    const detail = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!detail) throw new Error('Reservation disappeared after seating');
    return detail;
  }

  async completeReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, timeZone } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        confirmation_code: string;
        customer_id: string;
        table_id: string | null;
        status: ReservationStatus;
      }>(
        `SELECT id, confirmation_code, customer_id, table_id, status FROM public.reservations WHERE id = $1 FOR UPDATE`,
        [reservationId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'RESERVATION_NOT_FOUND',
          message: 'الحجز المطلوب غير موجود',
        });
      }

      assertValidReservationTransition(existing.status, 'completed');

      await client.query(
        `UPDATE public.reservations SET status = 'completed'::public.reservation_status WHERE id = $1`,
        [reservationId],
      );

      if (existing.table_id) {
        const openOrders = await client.query<{ cnt: number }>(
          `
            SELECT COUNT(*)::int AS cnt
            FROM public.orders
            WHERE table_id = $1 AND order_status NOT IN ('completed', 'cancelled')
          `,
          [existing.table_id],
        );
        if ((openOrders.rows[0]?.cnt ?? 0) === 0) {
          await client.query(
            `
              UPDATE public.restaurant_tables
                 SET status = 'cleaning'::public.restaurant_table_status
               WHERE id = $1 AND status = 'occupied'
            `,
            [existing.table_id],
          );
        }
      }

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        type: 'reservation_confirmation',
        reservationId,
        confirmationCode: existing.confirmation_code,
        titleAr: `إكمال الحجز ${existing.confirmation_code}`,
        messageAr: `اكتملت زيارة الضيوف وتم تحويل الطاولة إلى التنظيف عند عدم وجود طلبات مفتوحة.`,
        actor,
        eventType: 'reservation_completed',
      });
    });

    const detail = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!detail) throw new Error('Reservation disappeared after complete');
    return detail;
  }

  async cancelReservationAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    reason: string;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, reason, timeZone } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        confirmation_code: string;
        customer_id: string;
        table_id: string | null;
        status: ReservationStatus;
        special_requests: string | null;
      }>(
        `SELECT id, confirmation_code, customer_id, table_id, status, special_requests FROM public.reservations WHERE id = $1 FOR UPDATE`,
        [reservationId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'RESERVATION_NOT_FOUND',
          message: 'الحجز المطلوب غير موجود',
        });
      }

      this.assertCustomerOwnership(actor, existing);
      assertValidReservationTransition(existing.status, 'cancelled');

      await client.query(
        `
          UPDATE public.reservations
             SET status = 'cancelled'::public.reservation_status,
                 cancelled_at = clock_timestamp(),
                 cancellation_reason = $2
           WHERE id = $1
        `,
        [reservationId, reason.trim()],
      );

      await this.releaseTableIfNoOtherImminentBooking(
        client,
        existing.table_id,
        reservationId,
      );

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        type: 'reservation_confirmation',
        reservationId,
        confirmationCode: existing.confirmation_code,
        titleAr: `إلغاء الحجز ${existing.confirmation_code}`,
        messageAr: `تم إلغاء الحجز بواسطة ${actor.fullName}. السبب: ${reason.trim()}`,
        actor,
        eventType: 'reservation_cancelled',
        extraPayload: { reason: reason.trim() },
      });
    });

    const detail = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!detail) throw new Error('Reservation disappeared after cancel');
    return detail;
  }

  async markNoShowAtomic(params: {
    actor: AuthenticatedUser;
    reservationId: string;
    reason?: string | null;
    timeZone: string;
  }): Promise<ReservationDetailDto> {
    const { actor, reservationId, reason, timeZone } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        confirmation_code: string;
        customer_id: string;
        table_id: string | null;
        reserved_from: Date | string;
        grace_period_minutes: number;
        status: ReservationStatus;
        server_now_ms: number;
      }>(
        `
          SELECT
            id,
            confirmation_code,
            customer_id,
            table_id,
            reserved_from,
            grace_period_minutes,
            status,
            (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::double precision AS server_now_ms
          FROM public.reservations
          WHERE id = $1
          FOR UPDATE
        `,
        [reservationId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'RESERVATION_NOT_FOUND',
          message: 'الحجز المطلوب غير موجود',
        });
      }

      assertValidReservationTransition(existing.status, 'no_show');
      assertGracePeriodElapsedForNoShow({
        reservedFromIso: new Date(existing.reserved_from).toISOString(),
        gracePeriodMinutes: Number(existing.grace_period_minutes ?? 15),
        serverNowMs: Number(existing.server_now_ms),
      });

      const finalReason =
        reason && reason.trim() !== ''
          ? reason.trim()
          : 'تجاوز الضيف فترة السماح دون حضور';

      await client.query(
        `
          UPDATE public.reservations
             SET status = 'no_show'::public.reservation_status,
                 cancellation_reason = $2
           WHERE id = $1
        `,
        [reservationId, finalReason],
      );

      await this.releaseTableIfNoOtherImminentBooking(
        client,
        existing.table_id,
        reservationId,
      );

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        type: 'reservation_reminder',
        reservationId,
        confirmationCode: existing.confirmation_code,
        titleAr: `تسجيل عدم حضور للحجز ${existing.confirmation_code}`,
        messageAr: `تم تحويل الحجز إلى عدم حضور (No-Show) بعد انقضاء فترة السماح: ${finalReason}`,
        actor,
        eventType: 'reservation_no_show',
        extraPayload: { reason: finalReason },
      });
    });

    const detail = await this.fetchDetailWithClient(
      this.database,
      reservationId,
      timeZone,
    );
    if (!detail) throw new Error('Reservation disappeared after no_show');
    return detail;
  }
}
