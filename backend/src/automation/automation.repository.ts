import { Injectable } from '@nestjs/common';
import type pg from 'pg';
import {
  getRestaurantDateString,
  getRestaurantDayBoundsUtc,
} from '../common/timezone.helper.js';
import { DatabaseService } from '../database/database.module.js';
import type { ListAutomationLogsQueryDto } from './automation.schemas.js';
import type {
  AutomationExecutionLogDto,
  DailyRestaurantSummaryDto,
  DelayedOrderAlertCandidateDto,
  DueReservationReminderDto,
} from './automation.types.js';

export const AUTOMATION_REPOSITORY = Symbol('AUTOMATION_REPOSITORY');

export interface LogAutomationExecutionInput {
  workflowName: string;
  n8nExecutionId?: string | null;
  featureKey:
    | 'n8n_outbound_event'
    | 'n8n_inbound_action'
    | 'n8n_execution_report';
  inputSummary: Record<string, unknown>;
  outputPayload: Record<string, unknown>;
  latencyMs?: number | null;
  succeeded: boolean;
  errorMessage?: string | null;
  triggeredBy?: string | null;
}

export interface AutomationRepository {
  findExecutionByIdempotencyKey(
    featureKey: string,
    idempotencyKey: string,
  ): Promise<AutomationExecutionLogDto | null>;
  logExecution(
    input: LogAutomationExecutionInput,
  ): Promise<AutomationExecutionLogDto>;
  findLogById(logId: string): Promise<AutomationExecutionLogDto | null>;
  listLogs(query: ListAutomationLogsQueryDto): Promise<{
    items: AutomationExecutionLogDto[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>;
  getExecutionStats(): Promise<{
    totalExecutions: number;
    succeededCount: number;
    failedCount: number;
    last24hCount: number;
  }>;
  findDueReservationReminders(
    windowMinutes: number,
  ): Promise<DueReservationReminderDto[]>;
  markReservationRemindedAtomic(
    reservationId: string,
  ): Promise<{
    updated: boolean;
    reservation: {
      id: string;
      confirmationCode: string;
      customerId: string;
      reservedFrom: string;
      status: string;
      alreadyReminded: boolean;
    } | null;
  }>;
  findDelayedOrders(
    criticalDelayMinutes: number,
  ): Promise<DelayedOrderAlertCandidateDto[]>;
  findLowAndOutOfStockItems(): Promise<
    Array<{
      ingredientId: string;
      nameAr: string;
      availableQty: number;
      minThreshold: number;
      criticalThreshold: number;
      unit: string;
      stockStatus: string;
    }>
  >;
  getDailySummary(params: {
    dateStr?: string;
    timeZone: string;
    currencyCode: string;
  }): Promise<DailyRestaurantSummaryDto>;
  findNextWaitlistCandidate(params: {
    tableCapacity: number;
    preferredZone?: 'indoor' | 'outdoor';
  }): Promise<{
    entryId: string;
    customerId: string;
    partySize: number;
    preferredZone: string;
    queuePosition: number | null;
    estimatedWaitMinutes: number | null;
  } | null>;
}

interface AiLogRow extends pg.QueryResultRow {
  id: string;
  workflow_name: string;
  n8n_execution_id: string | null;
  feature_key: string;
  decision_source: string;
  succeeded: boolean;
  latency_ms: number | null;
  error_message: string | null;
  input_summary: Record<string, unknown> | null;
  output_payload: Record<string, unknown> | null;
  triggered_by: string | null;
  created_at: Date | string;
}

function toIso(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapLogRow(r: AiLogRow): AutomationExecutionLogDto {
  return {
    id: r.id,
    workflowName: r.workflow_name,
    n8nExecutionId: r.n8n_execution_id,
    featureKey: r.feature_key,
    decisionSource: r.decision_source,
    succeeded: Boolean(r.succeeded),
    latencyMs: r.latency_ms === null ? null : Number(r.latency_ms),
    errorMessage: r.error_message,
    inputSummary: r.input_summary ?? {},
    outputPayload: r.output_payload ?? {},
    triggeredBy: r.triggered_by,
    createdAt: toIso(r.created_at),
  };
}

@Injectable()
export class PgAutomationRepository implements AutomationRepository {
  constructor(private readonly database: DatabaseService) {}

  async findExecutionByIdempotencyKey(
    featureKey: string,
    idempotencyKey: string,
  ): Promise<AutomationExecutionLogDto | null> {
    const res = await this.database.query<AiLogRow>(
      `
        SELECT
          id,
          workflow_name,
          n8n_execution_id,
          feature_key,
          decision_source,
          succeeded,
          latency_ms,
          error_message,
          input_summary,
          output_payload,
          triggered_by,
          created_at
        FROM public.ai_workflow_logs
        WHERE feature_key = $1
          AND input_summary ->> 'idempotencyKey' = $2
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [featureKey, idempotencyKey],
    );
    return res.rows[0] ? mapLogRow(res.rows[0]) : null;
  }

  async logExecution(
    input: LogAutomationExecutionInput,
  ): Promise<AutomationExecutionLogDto> {
    const res = await this.database.query<AiLogRow>(
      `
        INSERT INTO public.ai_workflow_logs (
          workflow_name,
          n8n_execution_id,
          feature_key,
          decision_source,
          fallback_used,
          input_summary,
          output_payload,
          latency_ms,
          succeeded,
          error_message,
          triggered_by
        ) VALUES (
          $1,
          $2,
          $3,
          'statistical_rule',
          false,
          $4::jsonb,
          $5::jsonb,
          $6,
          $7,
          $8,
          $9
        )
        RETURNING
          id,
          workflow_name,
          n8n_execution_id,
          feature_key,
          decision_source,
          succeeded,
          latency_ms,
          error_message,
          input_summary,
          output_payload,
          triggered_by,
          created_at
      `,
      [
        input.workflowName,
        input.n8nExecutionId ?? null,
        input.featureKey,
        JSON.stringify(input.inputSummary),
        JSON.stringify(input.outputPayload),
        input.latencyMs ?? null,
        input.succeeded,
        input.errorMessage ?? null,
        input.triggeredBy ?? null,
      ],
    );

    return mapLogRow(res.rows[0]);
  }

  async findLogById(logId: string): Promise<AutomationExecutionLogDto | null> {
    const res = await this.database.query<AiLogRow>(
      `
        SELECT
          id,
          workflow_name,
          n8n_execution_id,
          feature_key,
          decision_source,
          succeeded,
          latency_ms,
          error_message,
          input_summary,
          output_payload,
          triggered_by,
          created_at
        FROM public.ai_workflow_logs
        WHERE id = $1
          AND feature_key IN ('n8n_outbound_event', 'n8n_inbound_action', 'n8n_execution_report')
        LIMIT 1
      `,
      [logId],
    );
    return res.rows[0] ? mapLogRow(res.rows[0]) : null;
  }

  async listLogs(query: ListAutomationLogsQueryDto): Promise<{
    items: AutomationExecutionLogDto[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const conditions: string[] = [
      `feature_key IN ('n8n_outbound_event', 'n8n_inbound_action', 'n8n_execution_report')`,
    ];
    const values: unknown[] = [];

    if (query.featureKey) {
      values.push(query.featureKey);
      conditions.push(`feature_key = $${values.length}`);
    }
    if (query.succeeded !== undefined) {
      values.push(query.succeeded);
      conditions.push(`succeeded = $${values.length}`);
    }

    const whereSql = conditions.join(' AND ');
    const offset = (query.page - 1) * query.pageSize;

    const [countRes, rowsRes] = await Promise.all([
      this.database.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM public.ai_workflow_logs WHERE ${whereSql}`,
        values,
      ),
      this.database.query<AiLogRow>(
        `
          SELECT
            id,
            workflow_name,
            n8n_execution_id,
            feature_key,
            decision_source,
            succeeded,
            latency_ms,
            error_message,
            input_summary,
            output_payload,
            triggered_by,
            created_at
          FROM public.ai_workflow_logs
          WHERE ${whereSql}
          ORDER BY created_at DESC
          LIMIT $${values.length + 1}
          OFFSET $${values.length + 2}
        `,
        [...values, query.pageSize, offset],
      ),
    ]);

    const total = Number(countRes.rows[0]?.total ?? 0);
    return {
      items: rowsRes.rows.map(mapLogRow),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async getExecutionStats(): Promise<{
    totalExecutions: number;
    succeededCount: number;
    failedCount: number;
    last24hCount: number;
  }> {
    const res = await this.database.query<{
      total: number;
      succeeded_cnt: number;
      failed_cnt: number;
      last24h_cnt: number;
    }>(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE succeeded = true)::int AS succeeded_cnt,
        COUNT(*) FILTER (WHERE succeeded = false)::int AS failed_cnt,
        COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS last24h_cnt
      FROM public.ai_workflow_logs
      WHERE feature_key IN ('n8n_outbound_event', 'n8n_inbound_action', 'n8n_execution_report')
    `);

    const row = res.rows[0];
    return {
      totalExecutions: Number(row?.total ?? 0),
      succeededCount: Number(row?.succeeded_cnt ?? 0),
      failedCount: Number(row?.failed_cnt ?? 0),
      last24hCount: Number(row?.last24h_cnt ?? 0),
    };
  }

  async findDueReservationReminders(
    windowMinutes: number,
  ): Promise<DueReservationReminderDto[]> {
    const res = await this.database.query<{
      id: string;
      confirmation_code: string;
      customer_id: string;
      party_size: number;
      reserved_from: Date | string;
      reserved_until: Date | string;
      table_label: string | null;
      minutes_until: number;
      notifications_enabled: boolean;
    }>(
      `
        SELECT
          r.id,
          r.confirmation_code,
          r.customer_id,
          r.party_size,
          r.reserved_from,
          r.reserved_until,
          t.label AS table_label,
          GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (r.reserved_from - clock_timestamp())) / 60))::int AS minutes_until,
          COALESCE(u.notifications_enabled, false) AS notifications_enabled
        FROM public.reservations r
        LEFT JOIN public.restaurant_tables t ON t.id = r.table_id
        LEFT JOIN public.users u ON u.id = r.customer_id
        WHERE r.status IN ('pending', 'confirmed')
          AND r.reminder_sent_at IS NULL
          AND r.reserved_from > clock_timestamp()
          AND r.reserved_from <= clock_timestamp() + make_interval(mins => $1::int)
        ORDER BY r.reserved_from ASC
        LIMIT 100
      `,
      [windowMinutes],
    );

    return res.rows.map((r) => ({
      reservationId: r.id,
      confirmationCode: r.confirmation_code,
      customerId: r.customer_id,
      partySize: Number(r.party_size),
      reservedFrom: toIso(r.reserved_from),
      reservedUntil: toIso(r.reserved_until),
      tableLabel: r.table_label,
      minutesUntilStart: Number(r.minutes_until),
      eligibleForInAppReminder: Boolean(r.notifications_enabled),
    }));
  }

  async markReservationRemindedAtomic(reservationId: string): Promise<{
    updated: boolean;
    reservation: {
      id: string;
      confirmationCode: string;
      customerId: string;
      reservedFrom: string;
      status: string;
      alreadyReminded: boolean;
    } | null;
  }> {
    return this.database.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        confirmation_code: string;
        customer_id: string;
        reserved_from: Date | string;
        status: string;
        reminder_sent_at: Date | string | null;
      }>(
        `
          SELECT id, confirmation_code, customer_id, reserved_from, status, reminder_sent_at
            FROM public.reservations
           WHERE id = $1
           FOR UPDATE
        `,
        [reservationId],
      );

      const row = existing.rows[0];
      if (!row) {
        return { updated: false, reservation: null };
      }

      if (
        row.reminder_sent_at !== null ||
        !['pending', 'confirmed', 'reminded'].includes(row.status)
      ) {
        return {
          updated: false,
          reservation: {
            id: row.id,
            confirmationCode: row.confirmation_code,
            customerId: row.customer_id,
            reservedFrom: toIso(row.reserved_from),
            status: row.status,
            alreadyReminded: row.reminder_sent_at !== null,
          },
        };
      }

      await client.query(
        `
          UPDATE public.reservations
             SET reminder_sent_at = clock_timestamp(),
                 status = CASE WHEN status = 'confirmed' THEN 'reminded'::public.reservation_status ELSE status END
           WHERE id = $1
        `,
        [reservationId],
      );

      return {
        updated: true,
        reservation: {
          id: row.id,
          confirmationCode: row.confirmation_code,
          customerId: row.customer_id,
          reservedFrom: toIso(row.reserved_from),
          status: row.status === 'confirmed' ? 'reminded' : row.status,
          alreadyReminded: false,
        },
      };
    });
  }

  async findDelayedOrders(
    criticalDelayMinutes: number,
  ): Promise<DelayedOrderAlertCandidateDto[]> {
    const res = await this.database.query<{
      id: string;
      order_number: string;
      order_type: string;
      order_status: string;
      table_number: number | null;
      estimated_prep_minutes: number;
      elapsed_minutes: number;
      placed_at: Date | string;
    }>(
      `
        SELECT
          o.id,
          o.order_number,
          o.order_type::text AS order_type,
          o.order_status::text AS order_status,
          t.table_number,
          o.estimated_prep_minutes,
          FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - COALESCE(o.prep_started_at, o.placed_at))) / 60)::int AS elapsed_minutes,
          o.placed_at
        FROM public.orders o
        LEFT JOIN public.restaurant_tables t ON t.id = o.table_id
        WHERE o.order_status IN ('pending', 'confirmed', 'preparing')
          AND EXTRACT(EPOCH FROM (clock_timestamp() - COALESCE(o.prep_started_at, o.placed_at))) / 60
              >= (o.estimated_prep_minutes + $1)
        ORDER BY elapsed_minutes DESC
        LIMIT 50
      `,
      [criticalDelayMinutes],
    );

    return res.rows.map((r) => ({
      orderId: r.id,
      orderNumber: r.order_number,
      orderType: r.order_type,
      orderStatus: r.order_status,
      tableNumber: r.table_number === null ? null : Number(r.table_number),
      estimatedPrepMinutes: Number(r.estimated_prep_minutes),
      elapsedMinutes: Number(r.elapsed_minutes),
      delayMinutes: Math.max(
        0,
        Number(r.elapsed_minutes) - Number(r.estimated_prep_minutes),
      ),
      placedAt: toIso(r.placed_at),
    }));
  }

  async findLowAndOutOfStockItems() {
    const res = await this.database.query<{
      ingredient_id: string;
      name_ar: string;
      available_qty: string | number;
      min_threshold: string | number;
      critical_threshold: string | number;
      unit: string;
      stock_status: string;
    }>(`
      SELECT
        i.id AS ingredient_id,
        i.name_ar,
        s.available_qty,
        s.min_threshold,
        s.critical_threshold,
        i.unit::text AS unit,
        s.stock_status::text AS stock_status
      FROM public.inventory_stock s
      JOIN public.ingredients i ON i.id = s.ingredient_id
      WHERE i.is_active = true
        AND s.stock_status IN ('low', 'critical', 'out_of_stock')
      ORDER BY
        CASE s.stock_status WHEN 'out_of_stock' THEN 1 WHEN 'critical' THEN 2 ELSE 3 END,
        s.available_qty ASC
      LIMIT 50
    `);

    return res.rows.map((r) => ({
      ingredientId: r.ingredient_id,
      nameAr: r.name_ar,
      availableQty: Number(r.available_qty),
      minThreshold: Number(r.min_threshold),
      criticalThreshold: Number(r.critical_threshold),
      unit: r.unit,
      stockStatus: r.stock_status,
    }));
  }

  async getDailySummary(params: {
    dateStr?: string;
    timeZone: string;
    currencyCode: string;
  }): Promise<DailyRestaurantSummaryDto> {
    const date =
      params.dateStr ?? getRestaurantDateString(new Date(), params.timeZone);
    const { startIso, endExclusiveIso } = getRestaurantDayBoundsUtc(
      date,
      params.timeZone,
    );

    const [ordersRes, billingRes, reservationsRes, topItemsRes, lowStockItems] =
      await Promise.all([
        this.database.query<{
          total_cnt: number;
          completed_cnt: number;
          cancelled_cnt: number;
          active_cnt: number;
          gross_sales: string | number;
        }>(
          `
            SELECT
              COUNT(*)::int AS total_cnt,
              COUNT(*) FILTER (WHERE order_status IN ('served', 'completed'))::int AS completed_cnt,
              COUNT(*) FILTER (WHERE order_status = 'cancelled')::int AS cancelled_cnt,
              COUNT(*) FILTER (WHERE order_status IN ('pending', 'confirmed', 'preparing', 'ready'))::int AS active_cnt,
              COALESCE(SUM(CASE WHEN order_status <> 'cancelled' THEN total_amount ELSE 0 END), 0)::numeric(14,2) AS gross_sales
            FROM public.orders
            WHERE placed_at >= $1::timestamptz AND placed_at < $2::timestamptz
          `,
          [startIso, endExclusiveIso],
        ),
        this.database.query<{
          invoices_cnt: number;
          total_invoiced: string | number;
          net_collected: string | number;
          outstanding: string | number;
        }>(
          `
            WITH inv_day AS (
              SELECT
                inv.id,
                inv.status,
                inv.total_amount,
                COALESCE(SUM(CASE WHEN p.status = 'succeeded' THEN p.amount ELSE 0 END), 0)::numeric(14,2) AS gross_paid,
                COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0)::numeric(14,2) AS refunded_sum
              FROM public.invoices inv
              LEFT JOIN public.payments p ON p.invoice_id = inv.id
              WHERE inv.issued_at >= $1::timestamptz AND inv.issued_at < $2::timestamptz
              GROUP BY inv.id
            )
            SELECT
              COUNT(*)::int AS invoices_cnt,
              COALESCE(SUM(CASE WHEN status <> 'void' THEN total_amount ELSE 0 END), 0)::numeric(14,2) AS total_invoiced,
              COALESCE(SUM(GREATEST(0, gross_paid - refunded_sum)), 0)::numeric(14,2) AS net_collected,
              COALESCE(SUM(
                CASE WHEN status IN ('void', 'refunded') THEN 0
                ELSE GREATEST(0, total_amount - GREATEST(0, gross_paid - refunded_sum)) END
              ), 0)::numeric(14,2) AS outstanding
            FROM inv_day
          `,
          [startIso, endExclusiveIso],
        ),
        this.database.query<{
          total_cnt: number;
          seated_completed_cnt: number;
          cancelled_cnt: number;
          no_show_cnt: number;
        }>(
          `
            SELECT
              COUNT(*)::int AS total_cnt,
              COUNT(*) FILTER (WHERE status IN ('seated', 'completed'))::int AS seated_completed_cnt,
              COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_cnt,
              COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show_cnt
            FROM public.reservations
            WHERE reserved_from >= $1::timestamptz AND reserved_from < $2::timestamptz
          `,
          [startIso, endExclusiveIso],
        ),
        this.database.query<{
          menu_item_id: string;
          name_ar: string;
          qty_sold: number;
          gross_sales: string | number;
        }>(
          `
            SELECT
              oi.menu_item_id,
              mi.name_ar,
              COALESCE(SUM(oi.quantity), 0)::int AS qty_sold,
              COALESCE(SUM(oi.line_total), 0)::numeric(14,2) AS gross_sales
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            JOIN public.menu_items mi ON mi.id = oi.menu_item_id
            WHERE o.placed_at >= $1::timestamptz
              AND o.placed_at < $2::timestamptz
              AND o.order_status <> 'cancelled'
              AND oi.item_status <> 'cancelled'
            GROUP BY oi.menu_item_id, mi.name_ar
            ORDER BY qty_sold DESC, gross_sales DESC
            LIMIT 5
          `,
          [startIso, endExclusiveIso],
        ),
        this.findLowAndOutOfStockItems(),
      ]);

    const ord = ordersRes.rows[0];
    const nonCancelledOrders =
      Number(ord?.total_cnt ?? 0) - Number(ord?.cancelled_cnt ?? 0);
    const grossOrderSales = Number(ord?.gross_sales ?? 0);
    const avgOrderValue =
      nonCancelledOrders > 0
        ? Math.round((grossOrderSales / nonCancelledOrders) * 100) / 100
        : 0;

    const bil = billingRes.rows[0];
    const resv = reservationsRes.rows[0];

    return {
      date,
      timeZone: params.timeZone,
      currencyCode: params.currencyCode,
      orders: {
        totalCount: Number(ord?.total_cnt ?? 0),
        completedCount: Number(ord?.completed_cnt ?? 0),
        cancelledCount: Number(ord?.cancelled_cnt ?? 0),
        activeCount: Number(ord?.active_cnt ?? 0),
        grossOrderSales,
        averageOrderValue: avgOrderValue,
      },
      billing: {
        invoicesIssuedCount: Number(bil?.invoices_cnt ?? 0),
        totalInvoicedAmount: Number(bil?.total_invoiced ?? 0),
        netCollectedCashflow: Number(bil?.net_collected ?? 0),
        outstandingBalance: Number(bil?.outstanding ?? 0),
      },
      reservations: {
        totalCount: Number(resv?.total_cnt ?? 0),
        seatedOrCompletedCount: Number(resv?.seated_completed_cnt ?? 0),
        cancelledCount: Number(resv?.cancelled_cnt ?? 0),
        noShowCount: Number(resv?.no_show_cnt ?? 0),
      },
      topSellingItems: topItemsRes.rows.map((r) => ({
        menuItemId: r.menu_item_id,
        nameAr: r.name_ar,
        quantitySold: Number(r.qty_sold),
        grossSales: Number(r.gross_sales),
      })),
      inventoryAlerts: {
        lowStockCount: lowStockItems.filter((i) => i.stockStatus === 'low')
          .length,
        criticalCount: lowStockItems.filter((i) => i.stockStatus === 'critical')
          .length,
        outOfStockCount: lowStockItems.filter(
          (i) => i.stockStatus === 'out_of_stock',
        ).length,
        criticalItems: lowStockItems.slice(0, 10).map((i) => ({
          ingredientId: i.ingredientId,
          nameAr: i.nameAr,
          availableQty: i.availableQty,
          minThreshold: i.minThreshold,
          unit: i.unit,
          stockStatus: i.stockStatus,
        })),
      },
    };
  }

  async findNextWaitlistCandidate(params: {
    tableCapacity: number;
    preferredZone?: 'indoor' | 'outdoor';
  }) {
    const values: unknown[] = [params.tableCapacity];
    let zoneBonus = '0';
    if (params.preferredZone) {
      values.push(params.preferredZone);
      zoneBonus = `CASE WHEN preferred_zone = $${values.length}::public.table_zone THEN 0 ELSE 1 END`;
    }

    const res = await this.database.query<{
      id: string;
      customer_id: string;
      party_size: number;
      preferred_zone: string;
      queue_position: number | null;
      estimated_wait_minutes: number | null;
    }>(
      `
        SELECT
          id,
          customer_id,
          party_size,
          preferred_zone::text AS preferred_zone,
          queue_position,
          estimated_wait_minutes
        FROM public.waitlist_entries
        WHERE status = 'waiting'
          AND party_size <= $1
        ORDER BY ${zoneBonus} ASC, COALESCE(queue_position, 999999) ASC, requested_for ASC
        LIMIT 1
      `,
      values,
    );

    const row = res.rows[0];
    if (!row) return null;
    return {
      entryId: row.id,
      customerId: row.customer_id,
      partySize: Number(row.party_size),
      preferredZone: row.preferred_zone,
      queuePosition:
        row.queue_position === null ? null : Number(row.queue_position),
      estimatedWaitMinutes:
        row.estimated_wait_minutes === null
          ? null
          : Number(row.estimated_wait_minutes),
    };
  }
}
