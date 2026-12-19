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
} from '../common/timezone.helper.js';
import { DatabaseService } from '../database/database.module.js';
import {
  computeTableFitScore,
  parseTableNotesMetadata,
} from '../tables/tables.metadata.js';
import {
  TABLE_SHAPE_LABELS_AR,
  TABLE_STATUS_LABELS_AR,
  TABLE_ZONE_LABELS_AR,
  type TableStatus,
  type TableSummaryDto,
  type TableZone,
} from '../tables/tables.types.js';
import {
  assertValidWaitlistTransition,
  ESTIMATED_WAIT_DISCLAIMER_AR,
  estimateWaitlistWaitTime,
  parseWaitlistNotesMetadata,
  serializeWaitlistNotesMetadata,
} from './waitlist-estimator.js';
import type {
  CreateWaitlistEntryDto,
  ListWaitlistQueryDto,
  UpdateWaitlistEntryDto,
} from './waitlist.schemas.js';
import {
  WAITLIST_STATUS_LABELS_AR,
  type PaginatedResult,
  type WaitlistAuditEventDto,
  type WaitlistCandidatesForTableDto,
  type WaitlistDbStatus,
  type WaitlistDetailDto,
  type WaitlistEffectiveStatus,
  type WaitlistEntryDto,
  type WaitlistSummaryDto,
} from './waitlist.types.js';

export const WAITLIST_REPOSITORY = Symbol('WAITLIST_REPOSITORY');

export interface WaitlistRepository {
  createEntryAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateWaitlistEntryDto;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
  listEntries(params: {
    actor: AuthenticatedUser;
    query: ListWaitlistQueryDto;
  }): Promise<PaginatedResult<WaitlistEntryDto>>;
  getEntryDetail(params: {
    actor: AuthenticatedUser;
    entryId: string;
  }): Promise<WaitlistDetailDto | null>;
  getSummary(params: { timeZone: string }): Promise<WaitlistSummaryDto>;
  getCandidatesForTable(tableId: string): Promise<WaitlistCandidatesForTableDto>;
  updateEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    dto: UpdateWaitlistEntryDto;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
  notifyEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    tableId?: string | null;
    expiryMinutes: number;
    message?: string | null;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
  assignTableAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    tableId: string;
    expiryMinutes: number;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
  seatEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    tableId?: string | null;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
  cancelEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    reason: string;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
  markNoShowAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    reason?: string | null;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface WaitlistJoinRow extends pg.QueryResultRow {
  id: string;
  customer_id: string;
  customer_user_name: string;
  customer_user_phone: string | null;
  party_size: number;
  preferred_zone: TableZone;
  requested_for: Date | string;
  estimated_wait_minutes: number | null;
  queue_position: number | null;
  status: WaitlistDbStatus;
  assigned_table_id: string | null;
  assigned_table_number: number | null;
  assigned_table_label: string | null;
  promoted_reservation_id: string | null;
  notified_at: Date | string | null;
  expires_at: Date | string | null;
  notes: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapWaitlistRow(row: WaitlistJoinRow): WaitlistEntryDto {
  const parsed = parseWaitlistNotesMetadata(row.notes);
  const isGuest = parsed.meta.isGuest;
  const effectiveStatus: WaitlistEffectiveStatus =
    row.status === 'expired' && parsed.meta.outcome === 'no_show'
      ? 'no_show'
      : row.status;

  return {
    id: row.id,
    customerId: isGuest ? null : row.customer_id,
    isGuestEntry: isGuest,
    customerName: isGuest
      ? (parsed.meta.name ?? 'ضيف حضوري')
      : row.customer_user_name,
    customerPhone: isGuest
      ? (parsed.meta.phone ?? null)
      : (parsed.meta.phone ?? row.customer_user_phone),
    partySize: Number(row.party_size),
    preferredZone: row.preferred_zone,
    preferredZoneLabelAr: TABLE_ZONE_LABELS_AR[row.preferred_zone],
    preferredArea: parsed.meta.preferredArea ?? null,
    requestedFor: toIso(row.requested_for) ?? new Date().toISOString(),
    queuePosition:
      row.queue_position !== null ? Number(row.queue_position) : null,
    estimatedWaitMinutes:
      row.estimated_wait_minutes !== null
        ? Number(row.estimated_wait_minutes)
        : null,
    isWaitTimeEstimate: true,
    estimationDisclaimerAr: ESTIMATED_WAIT_DISCLAIMER_AR,
    estimationBasisAr: parsed.meta.estimationBasisAr ?? null,
    priorityLevel: parsed.meta.priorityLevel,
    priorityReason: parsed.meta.priorityReason ?? null,
    status: row.status,
    effectiveStatus,
    statusLabelAr: WAITLIST_STATUS_LABELS_AR[effectiveStatus],
    assignedTableId: row.assigned_table_id,
    assignedTableNumber:
      row.assigned_table_number !== null
        ? Number(row.assigned_table_number)
        : null,
    assignedTableLabel: row.assigned_table_label,
    promotedReservationId: row.promoted_reservation_id,
    notifiedAt: toIso(row.notified_at),
    expiresAt: toIso(row.expires_at),
    notes: parsed.notes,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

const WAITLIST_SELECT_SQL = `
  SELECT
    w.id,
    w.customer_id,
    u.full_name AS customer_user_name,
    u.phone AS customer_user_phone,
    w.party_size,
    w.preferred_zone,
    w.requested_for,
    w.estimated_wait_minutes,
    w.queue_position,
    w.status,
    w.assigned_table_id,
    rt.table_number AS assigned_table_number,
    rt.label AS assigned_table_label,
    w.promoted_reservation_id,
    w.notified_at,
    w.expires_at,
    w.notes,
    w.created_at,
    w.updated_at
  FROM public.waitlist_entries w
  JOIN public.users u ON u.id = w.customer_id
  LEFT JOIN public.restaurant_tables rt ON rt.id = w.assigned_table_id
`;

@Injectable()
export class PgWaitlistRepository implements WaitlistRepository {
  constructor(private readonly database: DatabaseService) {}

  private async findIdempotentEntryId(
    client: QueryableClient,
    actorId: string,
    idempotencyKey: string,
  ): Promise<string | null> {
    const res = await client.query<{ entry_id: string }>(
      `
        SELECT w.id AS entry_id
        FROM public.notifications n
        JOIN public.waitlist_entries w ON w.id = n.related_entity_id
        WHERE n.related_entity_type = 'waitlist'
          AND n.payload ->> 'eventType' = 'waitlist_created'
          AND n.payload ->> 'actorId' = $1
          AND n.payload ->> 'idempotencyKey' = $2
        ORDER BY n.created_at DESC
        LIMIT 1
      `,
      [actorId, idempotencyKey],
    );
    return res.rows[0]?.entry_id ?? null;
  }

  private async recordAuditNotification(
    client: QueryableClient,
    params: {
      recipientUserId: string;
      entryId: string;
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
          'waitlist_alert',
          'in_app',
          $2,
          $3,
          '/waitlist',
          'waitlist',
          $4,
          $5::jsonb,
          'sent',
          false,
          clock_timestamp()
        )
      `,
      [
        params.recipientUserId,
        params.titleAr,
        params.messageAr,
        params.entryId,
        JSON.stringify({
          eventType: params.eventType,
          actorId: params.actor.id,
          actorName: params.actor.fullName,
          ...params.extraPayload,
        }),
      ],
    );
  }

  /**
   * يعيد ترتيب جميع السجلات النشطة في قائمة الانتظار بحتمية وعدالة داخل نفس المعاملة
   * وفق (مستوى الأولوية المعتمدة DESC ← وقت الطلب ASC ← وقت الإنشاء ASC)
   * ويحدّث الوقت التقديري لكل مجموعة بالاعتماد على الطاولات ومتوسط الإشغال التاريخي.
   */
  private async recalculateActiveQueueLocked(
    client: QueryableClient,
    defaultTurnMinutes: number,
  ): Promise<void> {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('waitlist_queue_reorder'))`);

    const activeRes = await client.query<{
      id: string;
      party_size: number;
      preferred_zone: TableZone;
      requested_for: Date | string;
      created_at: Date | string;
      notes: string | null;
    }>(
      `
        SELECT id, party_size, preferred_zone, requested_for, created_at, notes
        FROM public.waitlist_entries
        WHERE status IN ('waiting', 'notified')
        ORDER BY id ASC
        FOR UPDATE
      `,
    );
    const tablesRes = await client.query<{
      capacity: number;
      zone: TableZone;
      status: TableStatus;
    }>(
      `
        SELECT capacity, zone, status
        FROM public.restaurant_tables
        WHERE is_active = true AND status <> 'out_of_service'
      `,
    );
    const avgTurnRes = await client.query<{ avg_turn: string | number | null }>(
      `
        SELECT AVG(EXTRACT(EPOCH FROM (completed_at - placed_at)) / 60.0) AS avg_turn
        FROM public.orders
        WHERE order_type = 'dine_in'
          AND order_status = 'completed'
          AND completed_at IS NOT NULL
          AND completed_at > placed_at
          AND completed_at >= clock_timestamp() - interval '30 days'
      `,
    );

    const historicalAvgTurn =
      avgTurnRes.rows[0]?.avg_turn !== null &&
      avgTurnRes.rows[0]?.avg_turn !== undefined
        ? Number(avgTurnRes.rows[0].avg_turn)
        : defaultTurnMinutes;

    const enriched = activeRes.rows.map((r) => {
      const parsed = parseWaitlistNotesMetadata(r.notes);
      return {
        row: r,
        parsed,
        priority: parsed.meta.priorityLevel,
        reqMs: new Date(r.requested_for).getTime(),
        createdMs: new Date(r.created_at).getTime(),
      };
    });

    enriched.sort(
      (a, b) =>
        b.priority - a.priority ||
        a.reqMs - b.reqMs ||
        a.createdMs - b.createdMs ||
        a.row.id.localeCompare(b.row.id),
    );

    for (let idx = 0; idx < enriched.length; idx++) {
      const item = enriched[idx];
      const position = idx + 1;
      const partySize = Number(item.row.party_size);

      const matchingTables = tablesRes.rows.filter(
        (t) => Number(t.capacity) >= partySize,
      );
      const matchingAvailable = matchingTables.filter(
        (t) => t.status === 'available',
      ).length;
      const matchingCleaning = matchingTables.filter(
        (t) => t.status === 'cleaning',
      ).length;

      const partiesAheadForCapacity = enriched
        .slice(0, idx)
        .filter((prev) => Number(prev.row.party_size) <= partySize + 2).length;

      const est = estimateWaitlistWaitTime({
        partiesAhead: partiesAheadForCapacity,
        partySize,
        matchingAvailableTables: matchingAvailable,
        matchingCleaningTables: matchingCleaning,
        totalMatchingActiveTables: matchingTables.length,
        historicalAvgTurnMinutes: historicalAvgTurn,
      });

      const updatedNotes = serializeWaitlistNotesMetadata({
        notes: item.parsed.notes,
        meta: {
          ...item.parsed.meta,
          estimationBasisAr: est.estimationBasisAr,
        },
      });

      await client.query(
        `
          UPDATE public.waitlist_entries
             SET queue_position = $2,
                 estimated_wait_minutes = $3,
                 notes = $4
           WHERE id = $1
        `,
        [item.row.id, position, est.estimatedWaitMinutes, updatedNotes],
      );
    }
  }

  /**
   * يقفل الطاولة أولاً ثم يتحقق ذرياً من عدم تخصيصها لأي مجموعة أخرى في قائمة الانتظار
   * أو إشغالها بحجز نشط حالياً (منع تخصيص الطاولة لمجموعتين تحت التزامن).
   */
  private async lockAndValidateTableForWaitlist(
    client: QueryableClient,
    params: {
      tableId: string;
      entryId: string;
      partySize: number;
      currentEntryAssignedTableId: string | null;
      forSeating: boolean;
    },
  ): Promise<{ id: string; tableNumber: number; label: string; capacity: number }> {
    const tblRes = await client.query<{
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
        WHERE id = $1
        FOR UPDATE
      `,
      [params.tableId],
    );
    const table = tblRes.rows[0];
    if (!table) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'TABLE_NOT_FOUND',
        message: 'الطاولة المحددة غير موجودة',
      });
    }
    if (!table.is_active || table.status === 'out_of_service') {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_UNAVAILABLE',
        message: `الطاولة "${table.label}" غير نشطة أو خارج الخدمة`,
      });
    }
    if (Number(table.capacity) < params.partySize) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'TABLE_CAPACITY_EXCEEDED',
        message: `سعة الطاولة "${table.label}" (${table.capacity}) لا تكفي لـ ${params.partySize} ضيوف`,
      });
    }

    const otherWaitlistRes = await client.query<{ id: string }>(
      `
        SELECT id
        FROM public.waitlist_entries
        WHERE assigned_table_id = $1
          AND id <> $2
          AND status IN ('waiting', 'notified')
        LIMIT 1
      `,
      [params.tableId, params.entryId],
    );
    if (otherWaitlistRes.rows[0]) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'TABLE_ALREADY_ASSIGNED_TO_WAITLIST',
        message: `الطاولة "${table.label}" مخصصة بالفعل لمجموعة أخرى في قائمة الانتظار`,
      });
    }

    const isAlreadyReservedForThisEntry =
      params.currentEntryAssignedTableId === params.tableId &&
      table.status === 'reserved';

    if (
      table.status !== 'available' &&
      !isAlreadyReservedForThisEntry
    ) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'TABLE_NOT_AVAILABLE_FOR_WAITLIST',
        message: `لا يمكن تخصيص الطاولة "${table.label}" لأن حالتها الحالية هي (${TABLE_STATUS_LABELS_AR[table.status]})`,
      });
    }

    const conflictRes = await client.query<{ confirmation_code: string }>(
      `
        SELECT confirmation_code
        FROM public.reservations
        WHERE table_id = $1
          AND status IN ('confirmed', 'reminded', 'seated')
          AND tstzrange(reserved_from, reserved_until, '[)')
              && tstzrange(clock_timestamp(), clock_timestamp() + interval '60 minutes', '[)')
        LIMIT 1
      `,
      [params.tableId],
    );
    if (conflictRes.rows[0]) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'TABLE_CONFLICTS_WITH_IMMINENT_RESERVATION',
        message: `الطاولة "${table.label}" مرتبطة بحجز مؤكد قريب (${conflictRes.rows[0].confirmation_code})`,
      });
    }

    return {
      id: table.id,
      tableNumber: Number(table.table_number),
      label: table.label,
      capacity: Number(table.capacity),
    };
  }

  private async releaseWaitlistTableIfHeld(
    client: QueryableClient,
    tableId: string | null,
    entryId: string,
  ): Promise<void> {
    if (!tableId) return;
    const otherHold = await client.query<{ cnt: number }>(
      `
        SELECT COUNT(*)::int AS cnt
        FROM public.waitlist_entries
        WHERE assigned_table_id = $1
          AND id <> $2
          AND status IN ('waiting', 'notified')
      `,
      [tableId, entryId],
    );
    const imminentRes = await client.query<{ cnt: number }>(
      `
        SELECT COUNT(*)::int AS cnt
        FROM public.reservations
        WHERE table_id = $1
          AND status IN ('confirmed', 'reminded', 'seated')
          AND reserved_from <= clock_timestamp() + interval '2 hours'
          AND reserved_until > clock_timestamp()
      `,
      [tableId],
    );
    if (
      (otherHold.rows[0]?.cnt ?? 0) === 0 &&
      (imminentRes.rows[0]?.cnt ?? 0) === 0
    ) {
      await client.query(
        `
          UPDATE public.restaurant_tables
             SET status = 'available'::public.restaurant_table_status
           WHERE id = $1 AND status = 'reserved'
        `,
        [tableId],
      );
    }
  }

  private async fetchDetailWithClient(
    client: QueryableClient,
    entryId: string,
  ): Promise<WaitlistDetailDto | null> {
    const rowRes = await client.query<WaitlistJoinRow>(
      `${WAITLIST_SELECT_SQL} WHERE w.id = $1 LIMIT 1`,
      [entryId],
    );
    const row = rowRes.rows[0];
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
        WHERE related_entity_type = 'waitlist'
          AND related_entity_id = $1
        ORDER BY created_at ASC
      `,
      [entryId],
    );

    const base = mapWaitlistRow(row);
    const auditEvents: WaitlistAuditEventDto[] = auditRes.rows.map((a) => ({
      id: a.id,
      eventType: a.payload?.eventType ?? a.type,
      titleAr: a.title_ar,
      messageAr: a.message_ar,
      actorName: a.payload?.actorName ?? null,
      createdAt: toIso(a.created_at) ?? new Date().toISOString(),
    }));

    return {
      ...base,
      auditEvents,
    };
  }

  private assertCustomerOwnership(
    actor: AuthenticatedUser,
    row: { customer_id: string; notes: string | null },
  ): void {
    if (actor.role !== 'customer') return;
    const parsed = parseWaitlistNotesMetadata(row.notes);
    if (parsed.meta.isGuest || row.customer_id !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'WAITLIST_ACCESS_DENIED',
        message: 'لا تملك صلاحية الوصول إلى سجل انتظار لا يخص حسابك',
      });
    }
  }

  async createEntryAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateWaitlistEntryDto;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    const { actor, dto, defaultTurnMinutes } = params;
    const isCustomerActor = actor.role === 'customer';
    const isGuestEntry = !isCustomerActor && !dto.customerId;

    if (isGuestEntry) {
      if (!dto.customerName || dto.customerName.trim().length < 2) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'GUEST_NAME_REQUIRED',
          message: 'يجب إدخال اسم الزبون لإضافته إلى قائمة الانتظار',
        });
      }
      if (!dto.customerPhone || dto.customerPhone.trim().length < 7) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'GUEST_PHONE_REQUIRED',
          message: 'يجب إدخال رقم هاتف الزبون لاستدعائه عند توفر الطاولة',
        });
      }
    }

    const dbCustomerId = isCustomerActor
      ? actor.id
      : (dto.customerId ?? actor.id);

    const entryId = await this.database.withTransaction(async (client) => {
      if (dto.idempotencyKey) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          `wl_create:${actor.id}:${dto.idempotencyKey}`,
        ]);
        const existingId = await this.findIdempotentEntryId(
          client,
          actor.id,
          dto.idempotencyKey,
        );
        if (existingId) return existingId;
      }

      if (!isGuestEntry && !isCustomerActor) {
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

      const encodedNotes = serializeWaitlistNotesMetadata({
        notes: dto.notes ?? null,
        meta: {
          isGuest: isGuestEntry,
          name: isGuestEntry ? dto.customerName?.trim() : null,
          phone: dto.customerPhone?.trim() || null,
          preferredArea: dto.preferredArea?.trim() || null,
          priorityLevel: 0,
        },
      });

      const insertRes = await client.query<{ id: string }>(
        `
          INSERT INTO public.waitlist_entries (
            customer_id,
            party_size,
            preferred_zone,
            requested_for,
            status,
            notes
          ) VALUES (
            $1,
            $2,
            $3::public.table_zone,
            COALESCE($4::timestamptz, clock_timestamp()),
            'waiting'::public.waitlist_status,
            $5
          )
          RETURNING id
        `,
        [
          dbCustomerId,
          dto.partySize,
          dto.preferredZone ?? 'indoor',
          dto.requestedFor ?? null,
          encodedNotes,
        ],
      );

      const createdId = insertRes.rows[0].id;
      await this.recalculateActiveQueueLocked(client, defaultTurnMinutes);

      await this.recordAuditNotification(client, {
        recipientUserId: dbCustomerId,
        entryId: createdId,
        titleAr: 'تسجيل جديد في قائمة الانتظار',
        messageAr: `أُضيف طلب انتظار لـ ${dto.partySize} ضيوف (${TABLE_ZONE_LABELS_AR[dto.preferredZone ?? 'indoor']}).`,
        actor,
        eventType: 'waitlist_created',
        extraPayload: {
          idempotencyKey: dto.idempotencyKey ?? null,
          partySize: dto.partySize,
        },
      });

      return createdId;
    });

    const detail = await this.fetchDetailWithClient(this.database, entryId);
    if (!detail) throw new Error('Created waitlist entry disappeared');
    return detail;
  }

  async listEntries(params: {
    actor: AuthenticatedUser;
    query: ListWaitlistQueryDto;
  }): Promise<PaginatedResult<WaitlistEntryDto>> {
    const { actor, query } = params;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (actor.role === 'customer') {
      values.push(actor.id);
      conditions.push(
        `w.customer_id = $${values.length} AND COALESCE(w.notes, '') NOT LIKE '%"isGuest":true%'`,
      );
    }

    if (query.activeOnly) {
      conditions.push(`w.status IN ('waiting', 'notified')`);
    }

    if (query.status) {
      if (query.status === 'no_show') {
        conditions.push(
          `w.status = 'expired' AND COALESCE(w.notes, '') LIKE '%"outcome":"no_show"%'`,
        );
      } else if (query.status === 'expired') {
        conditions.push(
          `w.status = 'expired' AND COALESCE(w.notes, '') NOT LIKE '%"outcome":"no_show"%'`,
        );
      } else {
        values.push(query.status);
        conditions.push(`w.status = $${values.length}::public.waitlist_status`);
      }
    }

    if (query.preferredZone) {
      values.push(query.preferredZone);
      conditions.push(
        `w.preferred_zone = $${values.length}::public.table_zone`,
      );
    }

    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      const p = `$${values.length}`;
      conditions.push(
        `(u.full_name ILIKE ${p} OR COALESCE(u.phone, '') ILIKE ${p} OR COALESCE(w.notes, '') ILIKE ${p})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countVals = [...values];
    values.push(pageSize, offset);

    const [countRes, rowsRes] = await Promise.all([
      this.database.query<{ total: number }>(
        `
          SELECT COUNT(*)::int AS total
          FROM public.waitlist_entries w
          JOIN public.users u ON u.id = w.customer_id
          ${whereClause}
        `,
        countVals,
      ),
      this.database.query<WaitlistJoinRow>(
        `
          ${WAITLIST_SELECT_SQL}
          ${whereClause}
          ORDER BY
            CASE WHEN w.status IN ('waiting', 'notified') THEN 0 ELSE 1 END ASC,
            COALESCE(w.queue_position, 999999) ASC,
            w.created_at DESC
          LIMIT $${values.length - 1} OFFSET $${values.length}
        `,
        values,
      ),
    ]);

    const total = Number(countRes.rows[0]?.total ?? 0);
    return {
      items: rowsRes.rows.map(mapWaitlistRow),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getEntryDetail(params: {
    actor: AuthenticatedUser;
    entryId: string;
  }): Promise<WaitlistDetailDto | null> {
    const detail = await this.fetchDetailWithClient(
      this.database,
      params.entryId,
    );
    if (!detail) return null;
    if (
      params.actor.role === 'customer' &&
      (detail.isGuestEntry || detail.customerId !== params.actor.id)
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'WAITLIST_ACCESS_DENIED',
        message: 'لا تملك صلاحية عرض سجل انتظار لا يخص حسابك',
      });
    }
    return detail;
  }

  async getSummary(params: { timeZone: string }): Promise<WaitlistSummaryDto> {
    const todayStr = getRestaurantDateString(new Date(), params.timeZone);
    const { startIso, endExclusiveIso } = getRestaurantDayBoundsUtc(
      todayStr,
      params.timeZone,
    );

    const res = await this.database.query<{
      waiting_count: number;
      notified_count: number;
      seated_today: number;
      cancelled_today: number;
      no_show_today: number;
      avg_est_wait: string | number | null;
    }>(
      `
        SELECT
          COUNT(*) FILTER (WHERE status = 'waiting')::int AS waiting_count,
          COUNT(*) FILTER (WHERE status = 'notified')::int AS notified_count,
          COUNT(*) FILTER (
            WHERE status = 'seated' AND updated_at >= $1::timestamptz AND updated_at < $2::timestamptz
          )::int AS seated_today,
          COUNT(*) FILTER (
            WHERE status = 'cancelled' AND updated_at >= $1::timestamptz AND updated_at < $2::timestamptz
          )::int AS cancelled_today,
          COUNT(*) FILTER (
            WHERE status = 'expired' AND updated_at >= $1::timestamptz AND updated_at < $2::timestamptz
          )::int AS no_show_today,
          AVG(estimated_wait_minutes) FILTER (WHERE status IN ('waiting', 'notified')) AS avg_est_wait
        FROM public.waitlist_entries
      `,
      [startIso, endExclusiveIso],
    );

    const r = res.rows[0];
    const waitingCount = Number(r?.waiting_count ?? 0);
    const notifiedCount = Number(r?.notified_count ?? 0);
    return {
      waitingCount,
      notifiedCount,
      totalActiveCount: waitingCount + notifiedCount,
      seatedTodayCount: Number(r?.seated_today ?? 0),
      cancelledTodayCount: Number(r?.cancelled_today ?? 0),
      noShowTodayCount: Number(r?.no_show_today ?? 0),
      averageEstimatedWaitMinutes: r?.avg_est_wait
        ? Math.round(Number(r.avg_est_wait))
        : 0,
    };
  }

  async getCandidatesForTable(
    tableId: string,
  ): Promise<WaitlistCandidatesForTableDto> {
    const tblRes = await this.database.query<{
      id: string;
      table_number: number;
      label: string;
      capacity: number;
      zone: TableZone;
      status: TableStatus;
      is_active: boolean;
      notes: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(`SELECT * FROM public.restaurant_tables WHERE id = $1 LIMIT 1`, [
      tableId,
    ]);
    const tbl = tblRes.rows[0];
    if (!tbl) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'TABLE_NOT_FOUND',
        message: 'الطاولة المطلوبة غير موجودة',
      });
    }

    const entriesRes = await this.database.query<WaitlistJoinRow>(
      `
        ${WAITLIST_SELECT_SQL}
        WHERE w.status = 'waiting'
          AND w.party_size <= $1
        ORDER BY COALESCE(w.queue_position, 999999) ASC, w.requested_for ASC
        LIMIT 25
      `,
      [tbl.capacity],
    );

    const parsedTbl = parseTableNotesMetadata(
      tbl.notes,
      Number(tbl.table_number),
      tbl.zone,
    );
    const tableSummary: TableSummaryDto = {
      id: tbl.id,
      tableNumber: Number(tbl.table_number),
      label: tbl.label,
      capacity: Number(tbl.capacity),
      zone: tbl.zone,
      zoneLabelAr: TABLE_ZONE_LABELS_AR[tbl.zone],
      status: tbl.status,
      statusLabelAr: TABLE_STATUS_LABELS_AR[tbl.status],
      isActive: Boolean(tbl.is_active),
      description: parsedTbl.description,
      section: parsedTbl.layout.section,
      floorX: parsedTbl.layout.floorX,
      floorY: parsedTbl.layout.floorY,
      shape: parsedTbl.layout.shape,
      shapeLabelAr: TABLE_SHAPE_LABELS_AR[parsedTbl.layout.shape],
      activeOrderCount: 0,
      activeOrderNumber: null,
      nextReservationId: null,
      nextReservationCode: null,
      nextReservationFrom: null,
      nextReservationUntil: null,
      nextReservationPartySize: null,
      createdAt: toIso(tbl.created_at) ?? new Date().toISOString(),
      updatedAt: toIso(tbl.updated_at) ?? new Date().toISOString(),
    };

    const candidates = entriesRes.rows.map((row) => {
      const entry = mapWaitlistRow(row);
      return {
        entry,
        zoneMatched: entry.preferredZone === tbl.zone,
        capacityFitScore: computeTableFitScore({
          capacity: Number(tbl.capacity),
          partySize: entry.partySize,
          zone: tbl.zone,
          preferredZone: entry.preferredZone,
          status: tbl.status,
        }),
      };
    });

    return { table: tableSummary, candidates };
  }

  async updateEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    dto: UpdateWaitlistEntryDto;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    const { actor, entryId, dto, defaultTurnMinutes } = params;

    if (
      dto.priorityLevel !== undefined &&
      actor.role !== 'manager' &&
      actor.role !== 'owner'
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'WAITLIST_PRIORITY_FORBIDDEN',
        message:
          'تعديل أولوية الدور في قائمة الانتظار مقتصر على المدير أو المالك فقط لضمان العدالة والشفافية',
      });
    }
    if (
      dto.priorityLevel === 1 &&
      (!dto.priorityReason || dto.priorityReason.trim().length < 3)
    ) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'PRIORITY_REASON_REQUIRED',
        message:
          'يجب توثيق سبب واضح عند منح أولوية استثنائية في قائمة الانتظار',
      });
    }

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        customer_id: string;
        party_size: number;
        preferred_zone: TableZone;
        status: WaitlistDbStatus;
        notes: string | null;
      }>(`SELECT * FROM public.waitlist_entries WHERE id = $1 FOR UPDATE`, [
        entryId,
      ]);
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      this.assertCustomerOwnership(actor, existing);

      if (existing.status !== 'waiting' && existing.status !== 'notified') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'WAITLIST_ENTRY_CLOSED',
          message: 'لا يمكن تعديل سجل انتظار مغلق أو منتهٍ',
        });
      }

      const parsed = parseWaitlistNotesMetadata(existing.notes);
      const nextPriority: 0 | 1 =
        dto.priorityLevel !== undefined
          ? dto.priorityLevel
          : parsed.meta.priorityLevel;
      const nextPriorityReason =
        dto.priorityLevel === 0
          ? null
          : dto.priorityReason !== undefined
            ? dto.priorityReason
            : parsed.meta.priorityReason;

      const encodedNotes = serializeWaitlistNotesMetadata({
        notes: dto.notes !== undefined ? dto.notes : parsed.notes,
        meta: {
          ...parsed.meta,
          name:
            parsed.meta.isGuest && dto.customerName !== undefined
              ? dto.customerName
              : parsed.meta.name,
          phone:
            dto.customerPhone !== undefined
              ? dto.customerPhone
              : parsed.meta.phone,
          preferredArea:
            dto.preferredArea !== undefined
              ? dto.preferredArea
              : parsed.meta.preferredArea,
          priorityLevel: nextPriority,
          priorityReason: nextPriorityReason,
        },
      });

      await client.query(
        `
          UPDATE public.waitlist_entries
             SET party_size = $2,
                 preferred_zone = $3::public.table_zone,
                 notes = $4
           WHERE id = $1
        `,
        [
          entryId,
          dto.partySize ?? Number(existing.party_size),
          dto.preferredZone ?? existing.preferred_zone,
          encodedNotes,
        ],
      );

      await this.recalculateActiveQueueLocked(client, defaultTurnMinutes);

      const priorityChanged = dto.priorityLevel !== undefined && dto.priorityLevel !== parsed.meta.priorityLevel;
      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        entryId,
        titleAr: priorityChanged
          ? 'تعديل أولوية موثّق في قائمة الانتظار'
          : 'تحديث بيانات قائمة الانتظار',
        messageAr: priorityChanged
          ? `تم تعديل أولوية الدور بواسطة ${actor.fullName} — السبب: ${nextPriorityReason ?? 'إعادة للوضع العادي'}.`
          : `تم تحديث بيانات الانتظار بواسطة ${actor.fullName}.`,
        actor,
        eventType: priorityChanged
          ? 'waitlist_position_changed'
          : 'waitlist_updated',
        extraPayload: {
          priorityLevel: nextPriority,
          priorityReason: nextPriorityReason,
        },
      });
    });

    const detail = await this.fetchDetailWithClient(this.database, entryId);
    if (!detail) throw new Error('Waitlist entry disappeared after update');
    return detail;
  }

  async notifyEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    tableId?: string | null;
    expiryMinutes: number;
    message?: string | null;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    const { actor, entryId, tableId, expiryMinutes, message, defaultTurnMinutes } =
      params;

    await this.database.withTransaction(async (client) => {
      // قفل الطاولة أولاً إن كانت محددة لمنع الجمود المتبادل
      const preCheck = await client.query<{
        id: string;
        customer_id: string;
        party_size: number;
        status: WaitlistDbStatus;
        assigned_table_id: string | null;
      }>(
        `SELECT id, customer_id, party_size, status, assigned_table_id FROM public.waitlist_entries WHERE id = $1`,
        [entryId],
      );
      if (!preCheck.rows[0]) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      const targetTableId = tableId ?? preCheck.rows[0].assigned_table_id;
      let lockedTableLabel: string | null = null;
      if (targetTableId) {
        const lockedTable = await this.lockAndValidateTableForWaitlist(client, {
          tableId: targetTableId,
          entryId,
          partySize: Number(preCheck.rows[0].party_size),
          currentEntryAssignedTableId: preCheck.rows[0].assigned_table_id,
          forSeating: false,
        });
        lockedTableLabel = lockedTable.label;
      }

      const lockRes = await client.query<{
        id: string;
        customer_id: string;
        status: WaitlistDbStatus;
        assigned_table_id: string | null;
      }>(
        `SELECT id, customer_id, status, assigned_table_id FROM public.waitlist_entries WHERE id = $1 FOR UPDATE`,
        [entryId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      if (existing.status !== 'notified') {
        assertValidWaitlistTransition(existing.status, 'notified');
      }

      await client.query(
        `
          UPDATE public.waitlist_entries
             SET status = 'notified'::public.waitlist_status,
                 assigned_table_id = $2,
                 notified_at = clock_timestamp(),
                 expires_at = clock_timestamp() + ($3 * interval '1 minute')
           WHERE id = $1
        `,
        [entryId, targetTableId, expiryMinutes],
      );

      if (targetTableId) {
        await client.query(
          `
            UPDATE public.restaurant_tables
               SET status = 'reserved'::public.restaurant_table_status
             WHERE id = $1 AND status = 'available'
          `,
          [targetTableId],
        );
      }

      if (
        existing.assigned_table_id &&
        existing.assigned_table_id !== targetTableId
      ) {
        await this.releaseWaitlistTableIfHeld(
          client,
          existing.assigned_table_id,
          entryId,
        );
      }

      await this.recalculateActiveQueueLocked(client, defaultTurnMinutes);

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        entryId,
        titleAr: 'طاولتك أصبحت جاهزة — يرجى التوجه للاستقبال',
        messageAr:
          message?.trim() ||
          `تم استدعاء الزبون من قائمة الانتظار${lockedTableLabel ? ` وتخصيص "${lockedTableLabel}"` : ''} بمهلة ${expiryMinutes} دقيقة.`,
        actor,
        eventType: 'waitlist_notified',
        extraPayload: { tableId: targetTableId, expiryMinutes },
      });
    });

    const detail = await this.fetchDetailWithClient(this.database, entryId);
    if (!detail) throw new Error('Waitlist entry disappeared after notify');
    return detail;
  }

  async assignTableAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    tableId: string;
    expiryMinutes: number;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    return this.notifyEntryAtomic({
      actor: params.actor,
      entryId: params.entryId,
      tableId: params.tableId,
      expiryMinutes: params.expiryMinutes,
      defaultTurnMinutes: params.defaultTurnMinutes,
    });
  }

  async seatEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    tableId?: string | null;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    const { actor, entryId, tableId, defaultTurnMinutes } = params;

    await this.database.withTransaction(async (client) => {
      const preRes = await client.query<{
        id: string;
        customer_id: string;
        party_size: number;
        status: WaitlistDbStatus;
        assigned_table_id: string | null;
      }>(
        `SELECT id, customer_id, party_size, status, assigned_table_id FROM public.waitlist_entries WHERE id = $1`,
        [entryId],
      );
      const pre = preRes.rows[0];
      if (!pre) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      const finalTableId = tableId ?? pre.assigned_table_id;
      if (!finalTableId) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'TABLE_REQUIRED_TO_SEAT',
          message: 'يجب اختيار طاولة متاحة قبل إجلاس الضيوف من قائمة الانتظار',
        });
      }

      // قفل الطاولة أولاً ثم سجل قائمة الانتظار لضمان عدم تخصيص الطاولة مرتين أبداً
      const lockedTable = await this.lockAndValidateTableForWaitlist(client, {
        tableId: finalTableId,
        entryId,
        partySize: Number(pre.party_size),
        currentEntryAssignedTableId: pre.assigned_table_id,
        forSeating: true,
      });

      const lockRes = await client.query<{
        id: string;
        customer_id: string;
        status: WaitlistDbStatus;
        assigned_table_id: string | null;
      }>(
        `SELECT id, customer_id, status, assigned_table_id FROM public.waitlist_entries WHERE id = $1 FOR UPDATE`,
        [entryId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      assertValidWaitlistTransition(existing.status, 'seated');

      await client.query(
        `
          UPDATE public.waitlist_entries
             SET status = 'seated'::public.waitlist_status,
                 assigned_table_id = $2,
                 queue_position = NULL,
                 estimated_wait_minutes = 0
           WHERE id = $1
        `,
        [entryId, finalTableId],
      );

      await client.query(
        `
          UPDATE public.restaurant_tables
             SET status = 'occupied'::public.restaurant_table_status
           WHERE id = $1
        `,
        [finalTableId],
      );

      if (
        existing.assigned_table_id &&
        existing.assigned_table_id !== finalTableId
      ) {
        await this.releaseWaitlistTableIfHeld(
          client,
          existing.assigned_table_id,
          entryId,
        );
      }

      await this.recalculateActiveQueueLocked(client, defaultTurnMinutes);

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        entryId,
        titleAr: 'تم إجلاس الضيوف من قائمة الانتظار',
        messageAr: `أُجلس الضيوف على "${lockedTable.label}" (رقم ${lockedTable.tableNumber}) وتحولت حالة الطاولة إلى مشغولة.`,
        actor,
        eventType: 'waitlist_seated',
        extraPayload: { tableId: finalTableId },
      });
    });

    const detail = await this.fetchDetailWithClient(this.database, entryId);
    if (!detail) throw new Error('Waitlist entry disappeared after seat');
    return detail;
  }

  async cancelEntryAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    reason: string;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    const { actor, entryId, reason, defaultTurnMinutes } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        customer_id: string;
        status: WaitlistDbStatus;
        assigned_table_id: string | null;
        notes: string | null;
      }>(`SELECT * FROM public.waitlist_entries WHERE id = $1 FOR UPDATE`, [
        entryId,
      ]);
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      this.assertCustomerOwnership(actor, existing);
      assertValidWaitlistTransition(existing.status, 'cancelled');

      await client.query(
        `
          UPDATE public.waitlist_entries
             SET status = 'cancelled'::public.waitlist_status,
                 queue_position = NULL,
                 assigned_table_id = NULL
           WHERE id = $1
        `,
        [entryId],
      );

      await this.releaseWaitlistTableIfHeld(
        client,
        existing.assigned_table_id,
        entryId,
      );

      await this.recalculateActiveQueueLocked(client, defaultTurnMinutes);

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        entryId,
        titleAr: 'إلغاء الدور في قائمة الانتظار',
        messageAr: `تم إلغاء الانتظار بواسطة ${actor.fullName}. السبب: ${reason.trim()}`,
        actor,
        eventType: 'waitlist_cancelled',
        extraPayload: { reason: reason.trim() },
      });
    });

    const detail = await this.fetchDetailWithClient(this.database, entryId);
    if (!detail) throw new Error('Waitlist entry disappeared after cancel');
    return detail;
  }

  async markNoShowAtomic(params: {
    actor: AuthenticatedUser;
    entryId: string;
    reason?: string | null;
    defaultTurnMinutes: number;
  }): Promise<WaitlistDetailDto> {
    const { actor, entryId, reason, defaultTurnMinutes } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        customer_id: string;
        status: WaitlistDbStatus;
        assigned_table_id: string | null;
        notes: string | null;
      }>(`SELECT * FROM public.waitlist_entries WHERE id = $1 FOR UPDATE`, [
        entryId,
      ]);
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'WAITLIST_ENTRY_NOT_FOUND',
          message: 'سجل قائمة الانتظار غير موجود',
        });
      }

      assertValidWaitlistTransition(existing.status, 'expired');

      const parsed = parseWaitlistNotesMetadata(existing.notes);
      const updatedNotes = serializeWaitlistNotesMetadata({
        notes: parsed.notes,
        meta: {
          ...parsed.meta,
          outcome: 'no_show',
        },
      });

      await client.query(
        `
          UPDATE public.waitlist_entries
             SET status = 'expired'::public.waitlist_status,
                 queue_position = NULL,
                 assigned_table_id = NULL,
                 notes = $2
           WHERE id = $1
        `,
        [entryId, updatedNotes],
      );

      await this.releaseWaitlistTableIfHeld(
        client,
        existing.assigned_table_id,
        entryId,
      );

      await this.recalculateActiveQueueLocked(client, defaultTurnMinutes);

      const finalReason =
        reason && reason.trim() !== ''
          ? reason.trim()
          : 'لم يستجب الزبون للاستدعاء ضمن المهلة المحددة';

      await this.recordAuditNotification(client, {
        recipientUserId: existing.customer_id,
        entryId,
        titleAr: 'تسجيل عدم حضور في قائمة الانتظار',
        messageAr: `أُغلق الدور كعدم حضور (No-Show) وحُرر الطابور: ${finalReason}`,
        actor,
        eventType: 'waitlist_no_show',
        extraPayload: { reason: finalReason },
      });
    });

    const detail = await this.fetchDetailWithClient(this.database, entryId);
    if (!detail) throw new Error('Waitlist entry disappeared after no-show');
    return detail;
  }
}
