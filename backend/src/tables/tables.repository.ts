import {
  BadRequestException,
  ConflictException,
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
  clampCoordinate,
  computeDefaultFloorPosition,
  computeTableFitScore,
  parseTableNotesMetadata,
  serializeTableNotesMetadata,
} from './tables.metadata.js';
import type {
  CreateTableDto,
  ListTablesQueryDto,
  SaveFloorPlanDto,
  UpdateTableDto,
} from './tables.schemas.js';
import {
  TABLE_SHAPE_LABELS_AR,
  TABLE_STATUS_LABELS_AR,
  TABLE_ZONE_LABELS_AR,
  type TableActiveOrderDto,
  type TableAvailabilityCandidateDto,
  type TableDetailDto,
  type TableReservationSlotDto,
  type TableStatus,
  type TableSummaryDto,
  type TableZone,
} from './tables.types.js';

export const TABLES_REPOSITORY = Symbol('TABLES_REPOSITORY');

export interface TablesRepository {
  listTables(params: {
    actor: AuthenticatedUser;
    query: ListTablesQueryDto;
  }): Promise<TableSummaryDto[]>;
  getTableDetail(params: {
    actor: AuthenticatedUser;
    tableId: string;
    timeZone: string;
  }): Promise<TableDetailDto | null>;
  createTable(params: {
    actor: AuthenticatedUser;
    dto: CreateTableDto;
  }): Promise<TableSummaryDto>;
  updateTable(params: {
    actor: AuthenticatedUser;
    tableId: string;
    dto: UpdateTableDto;
  }): Promise<TableSummaryDto>;
  updateTableStatus(params: {
    actor: AuthenticatedUser;
    tableId: string;
    status: TableStatus;
    reason?: string | null;
  }): Promise<TableSummaryDto>;
  deactivateTable(params: {
    actor: AuthenticatedUser;
    tableId: string;
    reason?: string | null;
  }): Promise<TableSummaryDto>;
  saveFloorPlanLayout(params: {
    actor: AuthenticatedUser;
    dto: SaveFloorPlanDto;
  }): Promise<TableSummaryDto[]>;
  evaluateAvailability(params: {
    reservedFromIso: string;
    reservedUntilIso: string;
    partySize: number;
    preferredZone?: TableZone | null;
    excludeReservationId?: string | null;
  }): Promise<{
    availableTables: TableAvailabilityCandidateDto[];
    unavailableTables: TableAvailabilityCandidateDto[];
    recommendedTableId: string | null;
  }>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface TableRow extends pg.QueryResultRow {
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
  active_order_count: string | number;
  active_order_number: string | null;
  next_res_id: string | null;
  next_res_code: string | null;
  next_res_from: Date | string | null;
  next_res_until: Date | string | null;
  next_res_party_size: number | null;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapTableRow(row: TableRow, redactOperationalMeta: boolean): TableSummaryDto {
  const parsed = parseTableNotesMetadata(
    row.notes,
    Number(row.table_number),
    row.zone,
  );
  return {
    id: row.id,
    tableNumber: Number(row.table_number),
    label: row.label,
    capacity: Number(row.capacity),
    zone: row.zone,
    zoneLabelAr: TABLE_ZONE_LABELS_AR[row.zone],
    status: row.status,
    statusLabelAr: TABLE_STATUS_LABELS_AR[row.status],
    isActive: Boolean(row.is_active),
    description: parsed.description,
    section: parsed.layout.section,
    floorX: parsed.layout.floorX,
    floorY: parsed.layout.floorY,
    shape: parsed.layout.shape,
    shapeLabelAr: TABLE_SHAPE_LABELS_AR[parsed.layout.shape],
    activeOrderCount: redactOperationalMeta
      ? 0
      : Number(row.active_order_count ?? 0),
    activeOrderNumber: redactOperationalMeta ? null : row.active_order_number,
    nextReservationId: redactOperationalMeta ? null : row.next_res_id,
    nextReservationCode: redactOperationalMeta ? null : row.next_res_code,
    nextReservationFrom: redactOperationalMeta
      ? null
      : toIso(row.next_res_from),
    nextReservationUntil: redactOperationalMeta
      ? null
      : toIso(row.next_res_until),
    nextReservationPartySize:
      redactOperationalMeta || row.next_res_party_size === null
        ? null
        : Number(row.next_res_party_size),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

const TABLE_SUMMARY_SELECT_SQL = `
  SELECT
    t.id,
    t.table_number,
    t.label,
    t.capacity,
    t.zone,
    t.status,
    t.is_active,
    t.notes,
    t.created_at,
    t.updated_at,
    COALESCE(ao.cnt, 0)::int AS active_order_count,
    ao.latest_order_number AS active_order_number,
    nr.id AS next_res_id,
    nr.confirmation_code AS next_res_code,
    nr.reserved_from AS next_res_from,
    nr.reserved_until AS next_res_until,
    nr.party_size AS next_res_party_size
  FROM public.restaurant_tables t
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*)::int AS cnt,
      MAX(o.order_number) AS latest_order_number
    FROM public.orders o
    WHERE o.table_id = t.id
      AND o.order_status NOT IN ('completed', 'cancelled')
  ) ao ON true
  LEFT JOIN LATERAL (
    SELECT
      r.id,
      r.confirmation_code,
      r.reserved_from,
      r.reserved_until,
      r.party_size
    FROM public.reservations r
    WHERE r.table_id = t.id
      AND r.status IN ('pending', 'confirmed', 'reminded', 'seated')
      AND r.reserved_until > clock_timestamp()
    ORDER BY r.reserved_from ASC
    LIMIT 1
  ) nr ON true
`;

@Injectable()
export class PgTablesRepository implements TablesRepository {
  constructor(private readonly database: DatabaseService) {}

  private async fetchTableSummaryById(
    client: QueryableClient,
    tableId: string,
    redactOperationalMeta: boolean,
  ): Promise<TableSummaryDto | null> {
    const res = await client.query<TableRow>(
      `${TABLE_SUMMARY_SELECT_SQL} WHERE t.id = $1 LIMIT 1`,
      [tableId],
    );
    return res.rows[0] ? mapTableRow(res.rows[0], redactOperationalMeta) : null;
  }

  private async recordTableAudit(
    client: QueryableClient,
    params: {
      actor: AuthenticatedUser;
      tableId: string;
      eventType: string;
      titleAr: string;
      messageAr: string;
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
          'system_alert',
          'in_app',
          $2,
          $3,
          '/tables',
          'restaurant_table',
          $4,
          $5::jsonb,
          'sent',
          true,
          clock_timestamp()
        )
      `,
      [
        params.actor.id,
        params.titleAr,
        params.messageAr,
        params.tableId,
        JSON.stringify({
          eventType: params.eventType,
          actorId: params.actor.id,
          actorName: params.actor.fullName,
          ...params.extraPayload,
        }),
      ],
    );
  }

  async listTables(params: {
    actor: AuthenticatedUser;
    query: ListTablesQueryDto;
  }): Promise<TableSummaryDto[]> {
    const { actor, query } = params;
    const isCustomer = actor.role === 'customer';
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (isCustomer) {
      conditions.push(`t.is_active = true`);
    } else if (query.isActive !== undefined) {
      values.push(query.isActive);
      conditions.push(`t.is_active = $${values.length}`);
    }

    if (query.zone) {
      values.push(query.zone);
      conditions.push(`t.zone = $${values.length}::public.table_zone`);
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(
        `t.status = $${values.length}::public.restaurant_table_status`,
      );
    }
    if (query.minCapacity !== undefined) {
      values.push(query.minCapacity);
      conditions.push(`t.capacity >= $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(t.label ILIKE $${values.length} OR t.table_number::text ILIKE $${values.length} OR COALESCE(t.notes, '') ILIKE $${values.length})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.database.query<TableRow>(
      `${TABLE_SUMMARY_SELECT_SQL} ${whereClause} ORDER BY t.table_number ASC`,
      values,
    );
    return res.rows.map((r) => mapTableRow(r, isCustomer));
  }

  async getTableDetail(params: {
    actor: AuthenticatedUser;
    tableId: string;
    timeZone: string;
  }): Promise<TableDetailDto | null> {
    const { actor, tableId, timeZone } = params;
    const isCustomer = actor.role === 'customer';
    const summary = await this.fetchTableSummaryById(
      this.database,
      tableId,
      isCustomer,
    );
    if (!summary) return null;
    if (isCustomer && !summary.isActive) return null;

    if (isCustomer) {
      return {
        ...summary,
        todayReservations: [],
        activeOrders: [],
      };
    }

    const todayStr = getRestaurantDateString(new Date(), timeZone);
    const { startIso, endExclusiveIso } = getRestaurantDayBoundsUtc(
      todayStr,
      timeZone,
    );

    const [resRows, orderRows] = await Promise.all([
      this.database.query<{
        id: string;
        confirmation_code: string;
        customer_name: string;
        party_size: number;
        status: string;
        reserved_from: Date | string;
        reserved_until: Date | string;
        special_requests: string | null;
      }>(
        `
          SELECT
            r.id,
            r.confirmation_code,
            u.full_name AS customer_name,
            r.party_size,
            r.status,
            r.reserved_from,
            r.reserved_until,
            r.special_requests
          FROM public.reservations r
          JOIN public.users u ON u.id = r.customer_id
          WHERE r.table_id = $1
            AND r.reserved_from < $3::timestamptz
            AND r.reserved_until > $2::timestamptz
          ORDER BY r.reserved_from ASC
        `,
        [tableId, startIso, endExclusiveIso],
      ),
      this.database.query<{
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
          WHERE table_id = $1
            AND order_status NOT IN ('completed', 'cancelled')
          ORDER BY placed_at DESC
        `,
        [tableId],
      ),
    ]);

    const todayReservations: TableReservationSlotDto[] = resRows.rows.map(
      (r) => {
        let displayName = r.customer_name;
        const guestMatch = /\[\[GUEST_META:(\{.*?\})\]\]\s*$/.exec(
          r.special_requests ?? '',
        );
        if (guestMatch) {
          try {
            const parsed = JSON.parse(guestMatch[1]) as { name?: string };
            if (parsed.name) displayName = parsed.name;
          } catch {
            // fallback to user full name
          }
        }
        return {
          id: r.id,
          confirmationCode: r.confirmation_code,
          customerName: displayName,
          partySize: Number(r.party_size),
          status: r.status,
          reservedFrom: toIso(r.reserved_from) ?? new Date().toISOString(),
          reservedUntil: toIso(r.reserved_until) ?? new Date().toISOString(),
        };
      },
    );

    const activeOrders: TableActiveOrderDto[] = orderRows.rows.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      orderStatus: o.order_status,
      paymentStatus: o.payment_status,
      totalAmount: Number(o.total_amount),
      placedAt: toIso(o.placed_at) ?? new Date().toISOString(),
    }));

    return {
      ...summary,
      todayReservations,
      activeOrders,
    };
  }

  async createTable(params: {
    actor: AuthenticatedUser;
    dto: CreateTableDto;
  }): Promise<TableSummaryDto> {
    const { actor, dto } = params;
    const defaultPos = computeDefaultFloorPosition(dto.tableNumber, dto.zone);
    const notesEncoded = serializeTableNotesMetadata({
      description: dto.description ?? null,
      layout: {
        floorX:
          dto.floorX !== undefined
            ? clampCoordinate(dto.floorX, 1200)
            : defaultPos.floorX,
        floorY:
          dto.floorY !== undefined
            ? clampCoordinate(dto.floorY, 800)
            : defaultPos.floorY,
        shape: dto.shape ?? 'rectangle',
        section: dto.section ?? null,
      },
    });

    try {
      const tableId = await this.database.withTransaction(async (client) => {
        const insertRes = await client.query<{ id: string }>(
          `
            INSERT INTO public.restaurant_tables (
              table_number,
              label,
              capacity,
              zone,
              status,
              is_active,
              notes
            ) VALUES ($1, $2, $3, $4::public.table_zone, 'available', true, $5)
            RETURNING id
          `,
          [dto.tableNumber, dto.label.trim(), dto.capacity, dto.zone, notesEncoded],
        );
        const createdId = insertRes.rows[0].id;
        await this.recordTableAudit(client, {
          actor,
          tableId: createdId,
          eventType: 'table_created',
          titleAr: `إضافة طاولة جديدة #${dto.tableNumber}`,
          messageAr: `أُضيفت الطاولة "${dto.label.trim()}" بسعة ${dto.capacity} مقاعد في ${TABLE_ZONE_LABELS_AR[dto.zone]}.`,
          extraPayload: {
            tableNumber: dto.tableNumber,
            capacity: dto.capacity,
            zone: dto.zone,
          },
        });
        return createdId;
      });

      const created = await this.fetchTableSummaryById(
        this.database,
        tableId,
        false,
      );
      if (!created) throw new Error('Created table disappeared after commit');
      return created;
    } catch (error) {
      const pgErr = error as { code?: string };
      if (pgErr?.code === '23505') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'TABLE_NUMBER_ALREADY_EXISTS',
          message: `رقم الطاولة (${dto.tableNumber}) مستخدم مسبقاً في المطعم`,
        });
      }
      throw error;
    }
  }

  async updateTable(params: {
    actor: AuthenticatedUser;
    tableId: string;
    dto: UpdateTableDto;
  }): Promise<TableSummaryDto> {
    const { actor, tableId, dto } = params;

    try {
      await this.database.withTransaction(async (client) => {
        const lockRes = await client.query<{
          id: string;
          table_number: number;
          label: string;
          capacity: number;
          zone: TableZone;
          status: TableStatus;
          is_active: boolean;
          notes: string | null;
        }>(
          `SELECT * FROM public.restaurant_tables WHERE id = $1 FOR UPDATE`,
          [tableId],
        );
        const existing = lockRes.rows[0];
        if (!existing) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'TABLE_NOT_FOUND',
            message: 'الطاولة المطلوبة غير موجودة',
          });
        }

        const nextCapacity = dto.capacity ?? Number(existing.capacity);
        if (nextCapacity < Number(existing.capacity)) {
          const conflictRes = await client.query<{ cnt: number }>(
            `
              SELECT COUNT(*)::int AS cnt
              FROM public.reservations
              WHERE table_id = $1
                AND status IN ('pending', 'confirmed', 'reminded', 'seated')
                AND reserved_until > clock_timestamp()
                AND party_size > $2
            `,
            [tableId, nextCapacity],
          );
          if ((conflictRes.rows[0]?.cnt ?? 0) > 0) {
            throw new ConflictException({
              statusCode: 409,
              errorCode: 'TABLE_CAPACITY_CONFLICT_WITH_RESERVATIONS',
              message:
                'لا يمكن تقليل سعة الطاولة لوجود حجوزات نشطة بعدد ضيوف أكبر من السعة الجديدة',
            });
          }
        }

        if (dto.isActive === false && existing.is_active) {
          await this.assertCanDeactivateTable(client, tableId);
        }

        const nextTableNumber = dto.tableNumber ?? Number(existing.table_number);
        const nextZone = dto.zone ?? existing.zone;
        const parsed = parseTableNotesMetadata(
          existing.notes,
          Number(existing.table_number),
          existing.zone,
        );

        const nextDescription =
          dto.description !== undefined
            ? dto.description && dto.description.trim() !== ''
              ? dto.description.trim()
              : null
            : parsed.description;

        const nextNotes = serializeTableNotesMetadata({
          description: nextDescription,
          layout: {
            floorX:
              dto.floorX !== undefined
                ? clampCoordinate(dto.floorX, 1200)
                : parsed.layout.floorX,
            floorY:
              dto.floorY !== undefined
                ? clampCoordinate(dto.floorY, 800)
                : parsed.layout.floorY,
            shape: dto.shape ?? parsed.layout.shape,
            section:
              dto.section !== undefined
                ? dto.section && dto.section.trim() !== ''
                  ? dto.section.trim()
                  : null
                : parsed.layout.section,
          },
        });

        const nextIsActive = dto.isActive ?? Boolean(existing.is_active);
        const nextStatus: TableStatus =
          !nextIsActive
            ? 'out_of_service'
            : existing.status === 'out_of_service' && dto.isActive === true
              ? 'available'
              : existing.status;

        await client.query(
          `
            UPDATE public.restaurant_tables
               SET table_number = $2,
                   label = $3,
                   capacity = $4,
                   zone = $5::public.table_zone,
                   is_active = $6,
                   status = $7::public.restaurant_table_status,
                   notes = $8
             WHERE id = $1
          `,
          [
            tableId,
            nextTableNumber,
            dto.label ? dto.label.trim() : existing.label,
            nextCapacity,
            nextZone,
            nextIsActive,
            nextStatus,
            nextNotes,
          ],
        );

        await this.recordTableAudit(client, {
          actor,
          tableId,
          eventType: 'table_updated',
          titleAr: `تحديث بيانات الطاولة #${nextTableNumber}`,
          messageAr: `تم تحديث بيانات الطاولة "${dto.label ? dto.label.trim() : existing.label}" بواسطة ${actor.fullName}.`,
        });
      });

      const updated = await this.fetchTableSummaryById(
        this.database,
        tableId,
        false,
      );
      if (!updated) throw new Error('Table disappeared after update');
      return updated;
    } catch (error) {
      const pgErr = error as { code?: string };
      if (pgErr?.code === '23505') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'TABLE_NUMBER_ALREADY_EXISTS',
          message: 'رقم الطاولة الجديد مستخدم مسبقاً لطاولة أخرى',
        });
      }
      throw error;
    }
  }

  private async assertCanDeactivateTable(
    client: QueryableClient,
    tableId: string,
  ): Promise<void> {
    const [activeRes, activeOrd] = await Promise.all([
      client.query<{ cnt: number }>(
        `
          SELECT COUNT(*)::int AS cnt
          FROM public.reservations
          WHERE table_id = $1
            AND status IN ('pending', 'confirmed', 'reminded', 'seated')
            AND reserved_until > clock_timestamp()
        `,
        [tableId],
      ),
      client.query<{ cnt: number }>(
        `
          SELECT COUNT(*)::int AS cnt
          FROM public.orders
          WHERE table_id = $1
            AND order_status NOT IN ('completed', 'cancelled')
        `,
        [tableId],
      ),
    ]);

    if ((activeRes.rows[0]?.cnt ?? 0) > 0) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'TABLE_HAS_ACTIVE_RESERVATIONS',
        message:
          'لا يمكن تعطيل الطاولة لوجود حجوزات نشطة أو قادمة مرتبطة بها؛ انقل الحجوزات أو ألغِها أولاً',
      });
    }
    if ((activeOrd.rows[0]?.cnt ?? 0) > 0) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'TABLE_HAS_ACTIVE_ORDERS',
        message:
          'لا يمكن تعطيل الطاولة لوجود طلبات صالة مفتوحة عليها حالياً',
      });
    }
  }

  async updateTableStatus(params: {
    actor: AuthenticatedUser;
    tableId: string;
    status: TableStatus;
    reason?: string | null;
  }): Promise<TableSummaryDto> {
    const { actor, tableId, status, reason } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        table_number: number;
        label: string;
        status: TableStatus;
        is_active: boolean;
      }>(
        `SELECT id, table_number, label, status, is_active FROM public.restaurant_tables WHERE id = $1 FOR UPDATE`,
        [tableId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'TABLE_NOT_FOUND',
          message: 'الطاولة المطلوبة غير موجودة',
        });
      }

      if (!existing.is_active && status !== 'out_of_service') {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'TABLE_IS_INACTIVE',
          message:
            'الطاولة معطلة حالياً؛ فعّل الطاولة من الإدارة قبل تغيير حالتها التشغيلية',
        });
      }

      if (status === 'out_of_service') {
        const seatedRes = await client.query<{ cnt: number }>(
          `
            SELECT COUNT(*)::int AS cnt
            FROM public.reservations
            WHERE table_id = $1 AND status = 'seated'
          `,
          [tableId],
        );
        if ((seatedRes.rows[0]?.cnt ?? 0) > 0) {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'TABLE_CURRENTLY_SEATED',
            message:
              'لا يمكن تحويل طاولة عليها ضيوف جالسون حالياً إلى خارج الخدمة قبل إنهاء الجلوس',
          });
        }
      }

      await client.query(
        `UPDATE public.restaurant_tables SET status = $2::public.restaurant_table_status WHERE id = $1`,
        [tableId, status],
      );

      await this.recordTableAudit(client, {
        actor,
        tableId,
        eventType: 'table_status_changed',
        titleAr: `تغيير حالة الطاولة #${existing.table_number}`,
        messageAr: `تغيّرت حالة "${existing.label}" من (${TABLE_STATUS_LABELS_AR[existing.status]}) إلى (${TABLE_STATUS_LABELS_AR[status]})${reason ? ` — ${reason.trim()}` : ''}.`,
        extraPayload: {
          previousStatus: existing.status,
          nextStatus: status,
          reason: reason?.trim() || null,
        },
      });
    });

    const updated = await this.fetchTableSummaryById(
      this.database,
      tableId,
      false,
    );
    if (!updated) throw new Error('Table disappeared after status update');
    return updated;
  }

  async deactivateTable(params: {
    actor: AuthenticatedUser;
    tableId: string;
    reason?: string | null;
  }): Promise<TableSummaryDto> {
    const { actor, tableId, reason } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        table_number: number;
        label: string;
      }>(
        `SELECT id, table_number, label FROM public.restaurant_tables WHERE id = $1 FOR UPDATE`,
        [tableId],
      );
      const existing = lockRes.rows[0];
      if (!existing) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'TABLE_NOT_FOUND',
          message: 'الطاولة المطلوبة غير موجودة',
        });
      }

      await this.assertCanDeactivateTable(client, tableId);

      await client.query(
        `
          UPDATE public.restaurant_tables
             SET is_active = false,
                 status = 'out_of_service'::public.restaurant_table_status
           WHERE id = $1
        `,
        [tableId],
      );

      await this.recordTableAudit(client, {
        actor,
        tableId,
        eventType: 'table_deactivated',
        titleAr: `تعطيل الطاولة #${existing.table_number}`,
        messageAr: `تم تعطيل الطاولة "${existing.label}" وتحويلها إلى خارج الخدمة${reason ? ` — ${reason.trim()}` : ''}.`,
      });
    });

    const updated = await this.fetchTableSummaryById(
      this.database,
      tableId,
      false,
    );
    if (!updated) throw new Error('Table disappeared after deactivation');
    return updated;
  }

  async saveFloorPlanLayout(params: {
    actor: AuthenticatedUser;
    dto: SaveFloorPlanDto;
  }): Promise<TableSummaryDto[]> {
    const { actor, dto } = params;
    const sortedItems = [...dto.items].sort((a, b) =>
      a.tableId.localeCompare(b.tableId),
    );
    const ids = sortedItems.map((i) => i.tableId);

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        table_number: number;
        zone: TableZone;
        notes: string | null;
      }>(
        `
          SELECT id, table_number, zone, notes
          FROM public.restaurant_tables
          WHERE id = ANY($1::uuid[])
          ORDER BY id ASC
          FOR UPDATE
        `,
        [ids],
      );
      const existingMap = new Map(lockRes.rows.map((r) => [r.id, r]));

      for (const item of sortedItems) {
        const existing = existingMap.get(item.tableId);
        if (!existing) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'TABLE_NOT_FOUND',
            message: `الطاولة (${item.tableId}) غير موجودة في قاعدة البيانات`,
          });
        }
        const parsed = parseTableNotesMetadata(
          existing.notes,
          Number(existing.table_number),
          existing.zone,
        );
        const nextNotes = serializeTableNotesMetadata({
          description: parsed.description,
          layout: {
            floorX: clampCoordinate(item.floorX, 1200),
            floorY: clampCoordinate(item.floorY, 800),
            shape: item.shape ?? parsed.layout.shape,
            section:
              item.section !== undefined
                ? item.section && item.section.trim() !== ''
                  ? item.section.trim()
                  : null
                : parsed.layout.section,
          },
        });
        await client.query(
          `UPDATE public.restaurant_tables SET notes = $2 WHERE id = $1`,
          [item.tableId, nextNotes],
        );
      }

      if (sortedItems[0]) {
        await this.recordTableAudit(client, {
          actor,
          tableId: sortedItems[0].tableId,
          eventType: 'table_layout_updated',
          titleAr: 'حفظ مخطط الصالة المحدث',
          messageAr: `تم حفظ مواقع ${sortedItems.length} طاولة على خريطة المطعم بواسطة ${actor.fullName}.`,
          extraPayload: { updatedCount: sortedItems.length },
        });
      }
    });

    const res = await this.database.query<TableRow>(
      `${TABLE_SUMMARY_SELECT_SQL} ORDER BY t.table_number ASC`,
    );
    return res.rows.map((r) => mapTableRow(r, false));
  }

  async evaluateAvailability(params: {
    reservedFromIso: string;
    reservedUntilIso: string;
    partySize: number;
    preferredZone?: TableZone | null;
    excludeReservationId?: string | null;
  }): Promise<{
    availableTables: TableAvailabilityCandidateDto[];
    unavailableTables: TableAvailabilityCandidateDto[];
    recommendedTableId: string | null;
  }> {
    const [tablesRes, conflictsRes, waitlistHoldsRes, immediateOrdersRes] =
      await Promise.all([
        this.database.query<TableRow>(
          `${TABLE_SUMMARY_SELECT_SQL} ORDER BY t.table_number ASC`,
        ),
        this.database.query<{
          table_id: string;
          confirmation_code: string;
          reserved_from: Date | string;
          reserved_until: Date | string;
        }>(
          `
            SELECT table_id, confirmation_code, reserved_from, reserved_until
            FROM public.reservations
            WHERE table_id IS NOT NULL
              AND status IN ('pending', 'confirmed', 'reminded', 'seated')
              AND ($3::uuid IS NULL OR id <> $3::uuid)
              AND tstzrange(reserved_from, reserved_until, '[)')
                  && tstzrange($1::timestamptz, $2::timestamptz, '[)')
          `,
          [
            params.reservedFromIso,
            params.reservedUntilIso,
            params.excludeReservationId ?? null,
          ],
        ),
        this.database.query<{ assigned_table_id: string }>(
          `
            SELECT assigned_table_id
            FROM public.waitlist_entries
            WHERE assigned_table_id IS NOT NULL
              AND status = 'notified'
              AND (expires_at IS NULL OR expires_at > clock_timestamp())
              AND $1::timestamptz <= clock_timestamp() + interval '45 minutes'
          `,
          [params.reservedFromIso],
        ),
        this.database.query<{ table_id: string; order_number: string }>(
          `
            SELECT table_id, order_number
            FROM public.orders
            WHERE table_id IS NOT NULL
              AND order_status NOT IN ('completed', 'cancelled')
              AND $1::timestamptz <= clock_timestamp() + interval '45 minutes'
          `,
          [params.reservedFromIso],
        ),
      ]);

    const conflictMap = new Map<string, string[]>();
    for (const row of conflictsRes.rows) {
      const arr = conflictMap.get(row.table_id) ?? [];
      arr.push(`محجوزة في الفترة المتداخلة (${row.confirmation_code})`);
      conflictMap.set(row.table_id, arr);
    }

    const waitlistHoldSet = new Set(
      waitlistHoldsRes.rows.map((r) => r.assigned_table_id),
    );
    const immediateOrderMap = new Map(
      immediateOrdersRes.rows.map((r) => [r.table_id, r.order_number]),
    );

    const startMs = Date.parse(params.reservedFromIso);
    const isImminentWindow = startMs <= Date.now() + 45 * 60_000;

    const availableTables: TableAvailabilityCandidateDto[] = [];
    const unavailableTables: TableAvailabilityCandidateDto[] = [];

    for (const row of tablesRes.rows) {
      const summary = mapTableRow(row, false);
      const reasons: string[] = [];

      if (!summary.isActive) {
        reasons.push('الطاولة معطلة إدارياً');
      }
      if (summary.status === 'out_of_service') {
        reasons.push('الطاولة خارج الخدمة حالياً');
      }
      if (summary.capacity < params.partySize) {
        reasons.push(
          `السعة القصوى (${summary.capacity}) أقل من عدد الضيوف (${params.partySize})`,
        );
      }
      if (params.preferredZone && summary.zone !== params.preferredZone) {
        // المنطقة المفضلة تؤثر في الأولوية ولكن نوضحها فقط في حال عدم وجود تعارض أو نفلترها لاحقاً
      }
      const timeConflicts = conflictMap.get(summary.id) ?? [];
      reasons.push(...timeConflicts);

      if (waitlistHoldSet.has(summary.id)) {
        reasons.push('مخصصة مؤقتاً لزبون مستدعى من قائمة الانتظار');
      }

      if (isImminentWindow) {
        if (summary.status === 'occupied') {
          reasons.push('الطاولة مشغولة حالياً');
        } else if (summary.status === 'cleaning') {
          reasons.push('الطاولة قيد التنظيف حالياً');
        }
        const activeOrd = immediateOrderMap.get(summary.id);
        if (activeOrd) {
          reasons.push(`يوجد طلب صالة نشط حالياً (${activeOrd})`);
        }
      }

      const fitScore =
        reasons.length === 0
          ? computeTableFitScore({
              capacity: summary.capacity,
              partySize: params.partySize,
              zone: summary.zone,
              preferredZone: params.preferredZone,
              status: summary.status,
            })
          : 0;

      const candidate: TableAvailabilityCandidateDto = {
        ...summary,
        isAvailableForWindow: reasons.length === 0,
        conflictReasons: reasons,
        fitScore,
      };

      if (candidate.isAvailableForWindow) {
        availableTables.push(candidate);
      } else {
        unavailableTables.push(candidate);
      }
    }

    availableTables.sort(
      (a, b) =>
        b.fitScore - a.fitScore ||
        a.capacity - b.capacity ||
        a.tableNumber - b.tableNumber,
    );

    const recommendedTableId = availableTables[0]?.id ?? null;

    return {
      availableTables,
      unavailableTables,
      recommendedTableId,
    };
  }
}
