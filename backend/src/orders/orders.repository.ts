import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.module.js';
import type { InventoryTxType } from '../inventory/inventory.types.js';
import { nextUtcDateString } from '../inventory/ledger-history.helper.js';
import type { MeasurementUnit, PaginatedResult } from '../menu/menu.types.js';
import {
  assertValidOrderItemTransition,
  assertValidOrderTransition,
  computeOrderSlaMetrics,
  resolveKitchenStation,
} from './orders-state-machine.js';
import type {
  CreateOrderDto,
  KdsQueueQueryDto,
  ListOrdersQueryDto,
  OrderLineInputDto,
  UpdateOrderDto,
} from './orders.schemas.js';
import {
  type CartSubstituteSuggestionDto,
  type CartValidationItemDto,
  type CartValidationResponseDto,
  type DiningTableDto,
  INVENTORY_COMMITMENT_LABELS_AR,
  type InventoryCommitmentState,
  KDS_PRIORITY_LABELS_AR,
  type KdsItemIngredientDto,
  type KdsPriorityLevel,
  KITCHEN_STATION_LABELS_AR,
  type KitchenStation,
  ORDER_ITEM_STATUS_LABELS_AR,
  ORDER_PAYMENT_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  ORDER_TYPE_LABELS_AR,
  type OrderAuditEventDto,
  type OrderDetailDto,
  type OrderInventoryMovementDto,
  type OrderItemDto,
  type OrderItemStatus,
  type OrderLifecycleStatus,
  type OrderPaymentStatus,
  type OrderSummaryDto,
  type OrderType,
  SLA_STATUS_LABELS_AR,
  type KdsOrderDto,
  type KdsOrderItemDto,
  type KdsQueueResponseDto,
} from './orders.types.js';

export const ORDERS_REPOSITORY = Symbol('ORDERS_REPOSITORY');

export interface OrdersSlaConfig {
  warningThresholdPct: number;
  criticalDelayMinutes: number;
}

export interface OrdersRepository {
  listAvailableTables(): Promise<DiningTableDto[]>;
  validateCartPreview(
    dto: { orderType?: OrderType; tableId?: string | null; items: OrderLineInputDto[] },
    taxRatePct: number,
  ): Promise<CartValidationResponseDto>;
  createOrderAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateOrderDto;
    taxRatePct: number;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  updatePendingOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    dto: UpdateOrderDto;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  confirmOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  startPreparationAtomic(params: {
    actor: AuthenticatedUser;
    orderId: string;
    assignedChefId?: string | null;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  updateOrderItemStatus(params: {
    actor: AuthenticatedUser;
    orderId: string;
    itemId: string;
    status: 'preparing' | 'ready' | 'served';
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  markOrderReady(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  serveOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  completeOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  cancelOrderAtomic(params: {
    actor: AuthenticatedUser;
    orderId: string;
    reason: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto>;
  listOrders(params: {
    actor: AuthenticatedUser;
    query: ListOrdersQueryDto;
    slaConfig: OrdersSlaConfig;
  }): Promise<PaginatedResult<OrderSummaryDto>>;
  getOrderDetail(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto | null>;
  getOrderAudit(params: {
    actor: AuthenticatedUser;
    orderId: string;
  }): Promise<{
    orderId: string;
    orderNumber: string;
    auditEvents: OrderAuditEventDto[];
    inventoryMovements: OrderInventoryMovementDto[];
  } | null>;
  listKdsQueue(params: {
    query: KdsQueueQueryDto;
    slaConfig: OrdersSlaConfig;
  }): Promise<KdsQueueResponseDto>;
  findLowStockIngredientsForOrder?(orderId: string): Promise<
    {
      ingredientId: string;
      nameAr: string;
      unit: string;
      availableQty: number;
      minThreshold: number;
      stockStatus: 'low' | 'critical' | 'out_of_stock';
    }[]
  >;
  findOrderCustomersByIds?(
    orderIds: string[],
  ): Promise<
    {
      orderId: string;
      orderNumber: string;
      customerId: string | null;
      delayMinutes: number;
      estimatedPrepMinutes: number;
    }[]
  >;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface OrderHeaderRow extends pg.QueryResultRow {
  id: string;
  order_number: string;
  customer_id: string | null;
  customer_name: string | null;
  table_id: string | null;
  table_number: number | null;
  table_label: string | null;
  order_type: OrderType;
  order_status: OrderLifecycleStatus;
  payment_status: OrderPaymentStatus;
  inventory_state: InventoryCommitmentState;
  priority_score: string | number;
  subtotal: string | number;
  discount_amount: string | number;
  tax_amount: string | number;
  total_amount: string | number;
  estimated_prep_minutes: number;
  actual_prep_minutes: number | null;
  customer_notes: string | null;
  cancellation_reason: string | null;
  placed_at: Date | string;
  confirmed_at: Date | string | null;
  prep_started_at: Date | string | null;
  ready_at: Date | string | null;
  served_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  sla_breached_at: Date | string | null;
  items_count: string | number;
  total_units_count: string | number;
  server_now_ms?: string | number;
}

interface OrderItemSnapshotPayload {
  orderItemId: string;
  menuItemId: string;
  sku: string;
  nameAr: string;
  nameEn: string | null;
  unitPrice: number;
  quantity: number;
  station: KitchenStation;
}

interface OrderItemJoinRow extends pg.QueryResultRow {
  id: string;
  order_id: string;
  menu_item_id: string;
  menu_item_sku: string;
  menu_item_name_ar: string;
  menu_item_name_en: string | null;
  menu_item_tags: string[] | null;
  category_slug: string | null;
  quantity: number;
  unit_price: string | number;
  line_total: string | number;
  item_status: OrderItemStatus;
  special_instructions: string | null;
  prepared_by: string | null;
  prepared_by_name: string | null;
  started_at: Date | string | null;
  ready_at: Date | string | null;
  created_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function roundTo2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function roundTo3(val: number): number {
  return Math.round((val + Number.EPSILON) * 1000) / 1000;
}

function mapOrderSummary(
  row: OrderHeaderRow,
  slaConfig: OrdersSlaConfig,
  nowMs: number,
): OrderSummaryDto {
  const placedAt = toIso(row.placed_at) ?? new Date().toISOString();
  const prepStartedAt = toIso(row.prep_started_at);
  const readyAt = toIso(row.ready_at);
  const completedAt = toIso(row.completed_at);
  const cancelledAt = toIso(row.cancelled_at);

  const sla = computeOrderSlaMetrics({
    placedAt,
    prepStartedAt,
    readyAt,
    completedAt,
    cancelledAt,
    estimatedPrepMinutes: Number(row.estimated_prep_minutes ?? 15),
    orderStatus: row.order_status,
    warningThresholdPct: slaConfig.warningThresholdPct,
    criticalDelayMinutes: slaConfig.criticalDelayMinutes,
    nowMs,
  });

  return {
    id: row.id,
    orderNumber: row.order_number,
    orderType: row.order_type,
    orderTypeLabelAr: ORDER_TYPE_LABELS_AR[row.order_type],
    orderStatus: row.order_status,
    orderStatusLabelAr: ORDER_STATUS_LABELS_AR[row.order_status],
    paymentStatus: row.payment_status,
    paymentStatusLabelAr: ORDER_PAYMENT_LABELS_AR[row.payment_status],
    inventoryState: row.inventory_state,
    inventoryStateLabelAr: INVENTORY_COMMITMENT_LABELS_AR[row.inventory_state],
    customerId: row.customer_id,
    customerName: row.customer_name,
    tableId: row.table_id,
    tableNumber: row.table_number !== null ? Number(row.table_number) : null,
    tableLabel: row.table_label,
    priorityScore: Number(row.priority_score ?? 50),
    subtotal: Number(row.subtotal ?? 0),
    discountAmount: Number(row.discount_amount ?? 0),
    taxAmount: Number(row.tax_amount ?? 0),
    totalAmount: Number(row.total_amount ?? 0),
    estimatedPrepMinutes: Number(row.estimated_prep_minutes ?? 15),
    actualPrepMinutes:
      row.actual_prep_minutes !== null ? Number(row.actual_prep_minutes) : null,
    elapsedMinutes: sla.elapsedMinutes,
    delayMinutes: sla.delayMinutes,
    slaStatus: sla.slaStatus,
    itemsCount: Number(row.items_count ?? 0),
    totalUnitsCount: Number(row.total_units_count ?? 0),
    customerNotes: row.customer_notes,
    cancellationReason: row.cancellation_reason,
    placedAt,
    confirmedAt: toIso(row.confirmed_at),
    prepStartedAt,
    readyAt,
    servedAt: toIso(row.served_at),
    completedAt,
    cancelledAt,
    slaBreachedAt: toIso(row.sla_breached_at),
  };
}

function mapOrderItemRow(
  row: OrderItemJoinRow,
  snapshot?: OrderItemSnapshotPayload | null,
): OrderItemDto {
  const station =
    snapshot?.station ??
    resolveKitchenStation(row.menu_item_tags, row.category_slug);
  return {
    id: row.id,
    orderId: row.order_id,
    menuItemId: row.menu_item_id,
    menuItemSku: snapshot?.sku ?? row.menu_item_sku,
    menuItemNameAr: snapshot?.nameAr ?? row.menu_item_name_ar,
    menuItemNameEn:
      snapshot !== undefined && snapshot !== null
        ? snapshot.nameEn
        : row.menu_item_name_en,
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    lineTotal: Number(row.line_total),
    itemStatus: row.item_status,
    itemStatusLabelAr: ORDER_ITEM_STATUS_LABELS_AR[row.item_status],
    station,
    stationLabelAr: KITCHEN_STATION_LABELS_AR[station],
    specialInstructions: row.special_instructions,
    preparedByEmployeeId: row.prepared_by,
    preparedByName: row.prepared_by_name,
    startedAt: toIso(row.started_at),
    readyAt: toIso(row.ready_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

const ORDER_HEADER_SELECT_SQL = `
  SELECT
    o.id,
    o.order_number,
    o.customer_id,
    cust.full_name AS customer_name,
    o.table_id,
    rt.table_number,
    rt.label AS table_label,
    o.order_type,
    o.order_status,
    o.payment_status,
    o.inventory_state,
    o.priority_score,
    o.subtotal,
    o.discount_amount,
    o.tax_amount,
    o.total_amount,
    o.estimated_prep_minutes,
    o.actual_prep_minutes,
    o.customer_notes,
    o.cancellation_reason,
    o.placed_at,
    o.confirmed_at,
    o.prep_started_at,
    o.ready_at,
    o.served_at,
    o.completed_at,
    o.cancelled_at,
    o.sla_breached_at,
    COUNT(oi.id)::int AS items_count,
    COALESCE(SUM(oi.quantity), 0)::int AS total_units_count,
    (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::double precision AS server_now_ms
  FROM public.orders o
  LEFT JOIN public.users cust ON cust.id = o.customer_id
  LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id
  LEFT JOIN public.order_items oi ON oi.order_id = o.id
`;

const ORDER_ITEM_SELECT_SQL = `
  SELECT
    oi.id,
    oi.order_id,
    oi.menu_item_id,
    mi.sku AS menu_item_sku,
    mi.name_ar AS menu_item_name_ar,
    mi.name_en AS menu_item_name_en,
    mi.tags AS menu_item_tags,
    mc.slug AS category_slug,
    oi.quantity,
    oi.unit_price,
    oi.line_total,
    oi.item_status,
    oi.special_instructions,
    oi.prepared_by,
    emp_u.full_name AS prepared_by_name,
    oi.started_at,
    oi.ready_at,
    oi.created_at
  FROM public.order_items oi
  JOIN public.menu_items mi ON mi.id = oi.menu_item_id
  JOIN public.menu_categories mc ON mc.id = mi.category_id
  LEFT JOIN public.employees emp ON emp.id = oi.prepared_by
  LEFT JOIN public.users emp_u ON emp_u.id = emp.user_id
`;

@Injectable()
export class PgOrdersRepository implements OrdersRepository {
  constructor(private readonly database: DatabaseService) {}

  private async findExistingIdempotentOrderId(
    client: QueryableClient,
    actorId: string,
    idempotencyKey: string,
  ): Promise<string | null> {
    const existingRes = await client.query<{ order_id: string }>(
      `
        SELECT o.id AS order_id
          FROM public.notifications n
          JOIN public.orders o ON o.id = n.related_entity_id
         WHERE n.related_entity_type = 'order'
           AND n.payload ->> 'eventType' = 'order_created'
           AND n.payload ->> 'actorId' = $1
           AND n.payload ->> 'idempotencyKey' = $2
         ORDER BY n.created_at DESC
         LIMIT 1
      `,
      [actorId, idempotencyKey],
    );
    return existingRes.rows[0]?.order_id ?? null;
  }

  private async resolveEmployeeIdForUser(
    client: QueryableClient,
    userId: string,
  ): Promise<string | null> {
    const res = await client.query<{ id: string }>(
      `SELECT id FROM public.employees WHERE user_id = $1 AND is_active = true LIMIT 1`,
      [userId],
    );
    return res.rows[0]?.id ?? null;
  }

  private async recordOrderAuditNotification(
    client: QueryableClient,
    params: {
      recipientUserId: string | null;
      type: 'order_update' | 'order_delay_sla';
      orderId: string;
      orderNumber: string;
      titleAr: string;
      messageAr: string;
      actorId: string;
      actorName: string;
      eventType: string;
      extraPayload?: Record<string, unknown>;
    },
  ): Promise<void> {
    const targetUserId = params.recipientUserId ?? params.actorId;
    if (!targetUserId) return;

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
          $2,
          'in_app',
          $3,
          $4,
          $5,
          'order',
          $6,
          $7::jsonb,
          'sent',
          false,
          clock_timestamp()
        )
      `,
      [
        targetUserId,
        params.type,
        params.titleAr,
        params.messageAr,
        `/orders/${params.orderId}`,
        params.orderId,
        JSON.stringify({
          eventType: params.eventType,
          orderNumber: params.orderNumber,
          actorId: params.actorId,
          actorName: params.actorName,
          ...params.extraPayload,
        }),
      ],
    );
  }

  private mapPgError(error: unknown): never {
    const pgErr = error as { code?: string; message?: string };
    const msg = pgErr?.message ?? 'حدث خطأ أثناء معالجة معاملة الطلب';

    if (msg.includes('INSUFFICIENT_STOCK:')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'INSUFFICIENT_STOCK',
        message: msg.replace(/^INSUFFICIENT_STOCK:\s*/i, ''),
      });
    }
    if (msg.includes('ITEM_UNAVAILABLE:')) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'MENU_ITEM_UNAVAILABLE',
        message: msg.replace(/^ITEM_UNAVAILABLE:\s*/i, ''),
      });
    }
    if (msg.includes('INVALID_TABLE:')) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_TABLE',
        message: 'الطاولة المحددة غير موجودة أو غير نشطة حالياً',
      });
    }
    if (msg.includes('INVALID_DISCOUNT:')) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_DISCOUNT',
        message: 'قيمة الخصم تتجاوز المجموع الفرعي للطلب أو غير صالحة',
      });
    }
    if (msg.includes('DOUBLE_DEDUCTION_PREVENTED:')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'DOUBLE_DEDUCTION_PREVENTED',
        message:
          'تم رفض خصم المخزون المكرر: سبق خصم مكونات هذا الطلب عند بدء التحضير',
      });
    }
    if (msg.includes('ALREADY_CANCELLED:')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'ALREADY_CANCELLED',
        message: 'هذا الطلب ملغي بالفعل ولا يمكن إلغاؤه مرة أخرى',
      });
    }
    if (msg.includes('CANNOT_AUTO_RELEASE_CONSUMED:')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'CANNOT_CANCEL_AFTER_PREPARATION_STARTED',
        message:
          'لا يمكن إلغاء الطلب أو استرجاع المكونات تلقائياً بعد بدء التحضير واستهلاك المخزون',
      });
    }
    if (msg.includes('ORDER_NOT_FOUND:')) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب غير موجود',
      });
    }

    throw error;
  }

  private async fetchOrderDetailWithClient(
    client: QueryableClient,
    params: {
      orderId: string;
      slaConfig: OrdersSlaConfig;
      includeMovements: boolean;
      redactCosts: boolean;
    },
  ): Promise<OrderDetailDto | null> {
    const headerRes = await client.query<OrderHeaderRow>(
      `
        ${ORDER_HEADER_SELECT_SQL}
        WHERE o.id = $1
        GROUP BY o.id, cust.full_name, rt.table_number, rt.label
        LIMIT 1
      `,
      [params.orderId],
    );
    const header = headerRes.rows[0];
    if (!header) return null;

    const [itemsRes, recipeMissingRes, auditRes, movRes] = await Promise.all([
      client.query<OrderItemJoinRow>(
        `${ORDER_ITEM_SELECT_SQL} WHERE oi.order_id = $1 ORDER BY oi.created_at ASC, oi.id ASC`,
        [params.orderId],
      ),
      client.query<{ menu_item_name: string }>(
        `
          SELECT DISTINCT mi.name_ar AS menu_item_name
            FROM public.order_items oi
            JOIN public.menu_items mi ON mi.id = oi.menu_item_id
            LEFT JOIN public.menu_item_ingredients mii ON mii.menu_item_id = mi.id
           WHERE oi.order_id = $1
             AND mii.id IS NULL
        `,
        [params.orderId],
      ),
      client.query<{
        id: string;
        type: string;
        title_ar: string;
        message_ar: string;
        payload: {
          eventType?: string;
          actorName?: string;
          itemSnapshots?: OrderItemSnapshotPayload[];
        } | null;
        created_at: Date | string;
      }>(
        `
          SELECT id, type, title_ar, message_ar, payload, created_at
            FROM public.notifications
           WHERE related_entity_type = 'order'
             AND related_entity_id = $1
           ORDER BY created_at ASC
        `,
        [params.orderId],
      ),
      params.includeMovements
        ? client.query<{
            id: string;
            ingredient_id: string;
            ingredient_code: string;
            ingredient_name_ar: string;
            unit: MeasurementUnit;
            transaction_type: InventoryTxType;
            quantity_delta: string | number;
            on_hand_before: string | number;
            on_hand_after: string | number;
            reserved_before: string | number;
            reserved_after: string | number;
            unit_cost_snapshot: string | number | null;
            notes: string | null;
            performed_by_name: string | null;
            created_at: Date | string;
            created_at_iso: string | null;
          }>(
            `
              SELECT
                tx.id,
                tx.ingredient_id,
                i.code AS ingredient_code,
                i.name_ar AS ingredient_name_ar,
                i.unit,
                tx.transaction_type,
                tx.quantity_delta,
                tx.on_hand_before,
                tx.on_hand_after,
                tx.reserved_before,
                tx.reserved_after,
                tx.unit_cost_snapshot,
                tx.notes,
                u.full_name AS performed_by_name,
                tx.created_at,
                to_char(tx.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_iso
              FROM public.inventory_transactions tx
              JOIN public.ingredients i ON i.id = tx.ingredient_id
              LEFT JOIN public.users u ON u.id = tx.performed_by
              WHERE tx.reference_order_id = $1
              ORDER BY tx.created_at ASC, tx.ctid ASC
            `,
            [params.orderId],
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const serverNowMs = Number(header.server_now_ms ?? Date.now());
    const summary = mapOrderSummary(header, params.slaConfig, serverNowMs);

    const snapshotByOrderItemId = new Map<string, OrderItemSnapshotPayload>();
    const snapshotOrderByItemId = new Map<string, number>();
    for (const ev of auditRes.rows) {
      if (
        ev.payload?.eventType === 'order_created' &&
        Array.isArray(ev.payload.itemSnapshots)
      ) {
        ev.payload.itemSnapshots.forEach((snap, idx) => {
          snapshotByOrderItemId.set(snap.orderItemId, snap);
          if (!snapshotOrderByItemId.has(snap.orderItemId)) {
            snapshotOrderByItemId.set(snap.orderItemId, idx);
          }
        });
      }
    }

    const items = itemsRes.rows
      .map((row) =>
        mapOrderItemRow(row, snapshotByOrderItemId.get(row.id) ?? null),
      )
      .sort(
        (a, b) =>
          (snapshotOrderByItemId.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (snapshotOrderByItemId.get(b.id) ?? Number.MAX_SAFE_INTEGER),
      );
    const recipeWarnings = recipeMissingRes.rows.map(
      (r) =>
        `تنبيه وصفة: الصنف "${r.menu_item_name}" لا يملك مكونات BOM معرفة حالياً، لذا لا يتم خصم مكونات له تلقائياً.`,
    );

    const inventoryMovements: OrderInventoryMovementDto[] = movRes.rows.map(
      (m) => ({
        id: m.id,
        ingredientId: m.ingredient_id,
        ingredientCode: m.ingredient_code,
        ingredientNameAr: m.ingredient_name_ar,
        unit: m.unit,
        transactionType: m.transaction_type,
        quantityDelta: Number(m.quantity_delta),
        onHandBefore: Number(m.on_hand_before),
        onHandAfter: Number(m.on_hand_after),
        reservedBefore: Number(m.reserved_before),
        reservedAfter: Number(m.reserved_after),
        unitCostSnapshot: params.redactCosts
          ? null
          : m.unit_cost_snapshot !== null
            ? Number(m.unit_cost_snapshot)
            : null,
        notes: m.notes,
        performedByName: m.performed_by_name,
        createdAt:
          m.created_at_iso ?? toIso(m.created_at) ?? new Date().toISOString(),
      }),
    );

    const auditEvents: OrderAuditEventDto[] = auditRes.rows.map((a) => ({
      id: a.id,
      eventType: a.payload?.eventType ?? a.type,
      titleAr: a.title_ar,
      messageAr: a.message_ar,
      actorName: a.payload?.actorName ?? null,
      createdAt: toIso(a.created_at) ?? new Date().toISOString(),
    }));

    return {
      ...summary,
      items,
      recipeWarnings,
      inventoryMovements,
      auditEvents,
    };
  }

  async listAvailableTables(): Promise<DiningTableDto[]> {
    const res = await this.database.query<{
      id: string;
      table_number: number;
      label: string;
      capacity: number;
      zone: 'indoor' | 'outdoor';
      status: string;
      is_active: boolean;
    }>(`
      SELECT id, table_number, label, capacity, zone, status, is_active
        FROM public.restaurant_tables
       WHERE is_active = true
       ORDER BY table_number ASC
    `);

    return res.rows.map((r) => ({
      id: r.id,
      tableNumber: Number(r.table_number),
      label: r.label,
      capacity: Number(r.capacity),
      zone: r.zone,
      status: r.status,
      isActive: Boolean(r.is_active),
    }));
  }

  async validateCartPreview(
    dto: { orderType?: OrderType; tableId?: string | null; items: OrderLineInputDto[] },
    taxRatePct: number,
  ): Promise<CartValidationResponseDto> {
    const aggregatedQtyByMenu = new Map<string, number>();
    for (const line of dto.items) {
      aggregatedQtyByMenu.set(
        line.menuItemId,
        (aggregatedQtyByMenu.get(line.menuItemId) ?? 0) + line.quantity,
      );
    }
    const menuIds = [...aggregatedQtyByMenu.keys()];

    const [menuRes, bomRes] = await Promise.all([
      this.database.query<{
        id: string;
        sku: string;
        name_ar: string;
        price: string | number;
        prep_time_minutes: number;
        is_available: boolean;
        category_is_active: boolean;
        category_slug: string;
        tags: string[] | null;
      }>(
        `
          SELECT
            mi.id,
            mi.sku,
            mi.name_ar,
            mi.price,
            mi.prep_time_minutes,
            mi.is_available,
            mc.is_active AS category_is_active,
            mc.slug AS category_slug,
            mi.tags
          FROM public.menu_items mi
          JOIN public.menu_categories mc ON mc.id = mi.category_id
          WHERE mi.id = ANY($1::uuid[])
        `,
        [menuIds],
      ),
      this.database.query<{
        menu_item_id: string;
        ingredient_id: string;
        ingredient_name_ar: string;
        ingredient_is_active: boolean;
        unit: MeasurementUnit;
        quantity_required: string | number;
        waste_factor_pct: string | number;
        is_optional: boolean;
        available_qty: string | number | null;
      }>(
        `
          SELECT
            mii.menu_item_id,
            i.id AS ingredient_id,
            i.name_ar AS ingredient_name_ar,
            i.is_active AS ingredient_is_active,
            i.unit,
            mii.quantity_required,
            mii.waste_factor_pct,
            mii.is_optional,
            st.available_qty
          FROM public.menu_item_ingredients mii
          JOIN public.ingredients i ON i.id = mii.ingredient_id
          LEFT JOIN public.inventory_stock st ON st.ingredient_id = i.id
          WHERE mii.menu_item_id = ANY($1::uuid[])
        `,
        [menuIds],
      ),
    ]);

    const menuMap = new Map(menuRes.rows.map((r) => [r.id, r]));
    const bomByMenu = new Map<string, typeof bomRes.rows>();
    for (const row of bomRes.rows) {
      const list = bomByMenu.get(row.menu_item_id) ?? [];
      list.push(row);
      bomByMenu.set(row.menu_item_id, list);
    }

    const blockingIssues: string[] = [];
    const recipeWarnings: string[] = [];
    const totalIngredientDemand = new Map<
      string,
      { nameAr: string; unit: MeasurementUnit; needed: number; available: number }
    >();

    if (dto.orderType === 'dine_in') {
      if (!dto.tableId) {
        blockingIssues.push('يرجى اختيار طاولة نشطة لطلبات الصالة');
      } else {
        const tblRes = await this.database.query<{ id: string }>(
          `SELECT id FROM public.restaurant_tables WHERE id = $1 AND is_active = true`,
          [dto.tableId],
        );
        if (tblRes.rowCount === 0) {
          blockingIssues.push('الطاولة المحددة غير موجودة أو موقوفة حالياً');
        }
      }
    }

    let subtotal = 0;
    let maxPrepMinutes = 5;
    const validatedItems: CartValidationItemDto[] = [];

    for (const line of dto.items) {
      const menu = menuMap.get(line.menuItemId);
      if (!menu) {
        blockingIssues.push(`الصنف (${line.menuItemId}) غير موجود في القائمة`);
        continue;
      }

      const unitPrice = Number(menu.price);
      const lineTotal = roundTo2(unitPrice * line.quantity);
      subtotal = roundTo2(subtotal + lineTotal);
      maxPrepMinutes = Math.max(maxPrepMinutes, Number(menu.prep_time_minutes));

      const recipeLines = bomByMenu.get(menu.id) ?? [];
      const mandatoryLines = recipeLines.filter((l) => !l.is_optional);
      const hasRecipe = recipeLines.length > 0;
      if (!hasRecipe) {
        recipeWarnings.push(
          `الصنف "${menu.name_ar}" لا يملك وصفة معيارية (BOM) مسجلة بعد.`,
        );
      }

      const isAvailable = Boolean(menu.is_available && menu.category_is_active);
      let canFulfillStock = true;
      let shortageReason: string | null = null;

      if (!isAvailable) {
        canFulfillStock = false;
        shortageReason = 'الصنف متوقف أو ضمن فئة غير نشطة حالياً';
        blockingIssues.push(`${menu.name_ar}: ${shortageReason}`);
      }

      for (const ingLine of mandatoryLines) {
        if (!ingLine.ingredient_is_active) {
          canFulfillStock = false;
          shortageReason = `المكون الأساسي "${ingLine.ingredient_name_ar}" غير نشط`;
          blockingIssues.push(`${menu.name_ar}: ${shortageReason}`);
          continue;
        }
        if (ingLine.available_qty === null) {
          canFulfillStock = false;
          shortageReason = `لا يوجد سجل مخزون مهيأ للمكون "${ingLine.ingredient_name_ar}"`;
          blockingIssues.push(`${menu.name_ar}: ${shortageReason}`);
          continue;
        }

        const effectivePerUnit = roundTo3(
          Number(ingLine.quantity_required) *
            (1 + Number(ingLine.waste_factor_pct ?? 0) / 100),
        );
        const lineNeeded = roundTo3(effectivePerUnit * line.quantity);
        const avail = Math.max(0, Number(ingLine.available_qty));

        const prev = totalIngredientDemand.get(ingLine.ingredient_id) ?? {
          nameAr: ingLine.ingredient_name_ar,
          unit: ingLine.unit,
          needed: 0,
          available: avail,
        };
        prev.needed = roundTo3(prev.needed + lineNeeded);
        totalIngredientDemand.set(ingLine.ingredient_id, prev);
      }

      const station = resolveKitchenStation(menu.tags, menu.category_slug);
      validatedItems.push({
        menuItemId: menu.id,
        sku: menu.sku,
        nameAr: menu.name_ar,
        unitPrice,
        quantity: line.quantity,
        lineTotal,
        prepTimeMinutes: Number(menu.prep_time_minutes),
        station,
        stationLabelAr: KITCHEN_STATION_LABELS_AR[station],
        hasRecipe,
        isAvailable,
        canFulfillStock,
        shortageReason,
      });
    }

    const shortIngredientMessages = new Map<string, string>();
    for (const [ingredientId, demand] of totalIngredientDemand.entries()) {
      if (demand.available < demand.needed) {
        const msg = `نقص مخزون المكون "${demand.nameAr}": المطلوب لإجمالي السلة (${demand.needed} ${demand.unit}) والمتاح (${demand.available} ${demand.unit})`;
        blockingIssues.push(msg);
        shortIngredientMessages.set(ingredientId, msg);
      }
    }

    if (shortIngredientMessages.size > 0) {
      for (const vItem of validatedItems) {
        const recipeLines = bomByMenu.get(vItem.menuItemId) ?? [];
        const shortReasons: string[] = [];
        for (const rLine of recipeLines) {
          if (rLine.is_optional) continue;
          const m = shortIngredientMessages.get(rLine.ingredient_id);
          if (m) shortReasons.push(m);
        }
        if (shortReasons.length > 0) {
          vItem.canFulfillStock = false;
          vItem.shortageReason = vItem.shortageReason
            ? `${vItem.shortageReason}؛ ${shortReasons.join('؛ ')}`
            : shortReasons.join('؛ ');
        }
      }
    }

    // استعلام عبء المطبخ الحالي واقتراح بدائل متاحة للأصناف غير المتوفرة (UC-03 / AD-1)
    const activeKitchenRes = await this.database.query<{ cnt: string }>(
      `
        SELECT COUNT(*)::text AS cnt
          FROM public.orders
         WHERE order_status IN ('pending', 'confirmed', 'preparing')
      `,
    );
    const activeOrdersCount = Number(activeKitchenRes.rows[0]?.cnt ?? 0);
    const capacityLimit = 12;
    const extraPrepMinutes = Math.min(activeOrdersCount * 2, 30);
    const isOverloaded = activeOrdersCount >= capacityLimit;
    const kitchenLoad = {
      activeOrdersCount,
      capacityLimit,
      isOverloaded,
      extraPrepMinutes,
      warningMessageAr: isOverloaded
        ? `المطبخ يشهد ضغطاً مرتفعاً حالياً (${activeOrdersCount} طلبات نشطة). الوقت التقديري يشمل ${extraPrepMinutes} دقيقة إضافية، ويمكنك الانتظار أو تعديل الطلب.`
        : null,
    };

    const unavailableItems = validatedItems.filter(
      (v) => !v.isAvailable || !v.canFulfillStock,
    );
    if (unavailableItems.length > 0) {
      const requestedIds = validatedItems.map((v) => v.menuItemId);
      const subRes = await this.database.query<{
        id: string;
        category_id: string;
        category_slug: string;
        category_name_ar: string;
        name_ar: string;
        price: string | number;
        prep_time_minutes: number;
        average_rating: string | number;
        image_url: string | null;
      }>(
        `
          SELECT
            mi.id,
            mi.category_id,
            mc.slug AS category_slug,
            mc.name_ar AS category_name_ar,
            mi.name_ar,
            mi.price,
            mi.prep_time_minutes,
            mi.average_rating,
            mi.image_url
          FROM public.menu_items mi
          JOIN public.menu_categories mc ON mc.id = mi.category_id
          WHERE mi.is_available = true
            AND mc.is_active = true
            AND NOT (mi.id = ANY($1::uuid[]))
            AND NOT EXISTS (
              SELECT 1
              FROM public.menu_item_ingredients req
              LEFT JOIN public.inventory_stock st ON st.ingredient_id = req.ingredient_id
              WHERE req.menu_item_id = mi.id
                AND req.is_optional = false
                AND COALESCE(st.on_hand_qty - st.reserved_qty, 0)
                    < ROUND(req.quantity_required * (1 + req.waste_factor_pct / 100.0), 3)
            )
          ORDER BY mi.average_rating DESC, mi.popularity_score DESC
          LIMIT 25
        `,
        [requestedIds],
      );

      for (const bad of unavailableItems) {
        const meta = menuMap.get(bad.menuItemId);
        const targetPrice = Math.max(1, bad.unitPrice);
        const ranked: CartSubstituteSuggestionDto[] = [...subRes.rows]
          .sort((a, b) => {
            const aSame =
              meta && a.category_slug === meta.category_slug ? 1 : 0;
            const bSame =
              meta && b.category_slug === meta.category_slug ? 1 : 0;
            if (bSame !== aSame) return bSame - aSame;
            const aDiff = Math.abs(Number(a.price) - targetPrice);
            const bDiff = Math.abs(Number(b.price) - targetPrice);
            return aDiff - bDiff;
          })
          .slice(0, 3)
          .map((s) => ({
            menuItemId: s.id,
            nameAr: s.name_ar,
            categoryNameAr: s.category_name_ar,
            price: Number(s.price),
            prepTimeMinutes: Number(s.prep_time_minutes),
            averageRating: Number(s.average_rating ?? 0),
            imageUrl: s.image_url ?? null,
          }));
        bad.suggestedSubstitutes = ranked;
      }
    }

    const estimatedTaxAmount = roundTo2(subtotal * (taxRatePct / 100));
    const estimatedTotal = roundTo2(subtotal + estimatedTaxAmount);

    return {
      valid: blockingIssues.length === 0 && validatedItems.length > 0,
      items: validatedItems,
      subtotal,
      taxRatePct,
      estimatedTaxAmount,
      estimatedTotal,
      estimatedPrepMinutes: maxPrepMinutes + extraPrepMinutes,
      kitchenLoad,
      blockingIssues: [...new Set(blockingIssues)],
      recipeWarnings: [...new Set(recipeWarnings)],
    };
  }

  async createOrderAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateOrderDto;
    taxRatePct: number;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, dto, taxRatePct, slaConfig } = params;

    if (actor.role === 'customer' && (dto.discountAmount ?? 0) > 0) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'CUSTOMER_CANNOT_APPLY_DISCOUNT',
        message: 'لا يملك الزبون صلاحية تطبيق خصومات مالية على الطلب',
      });
    }

    const targetCustomerId =
      actor.role === 'customer' ? actor.id : (dto.customerId ?? null);

    let createdOrderId = '';
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        createdOrderId = await this.database.withTransaction(async (client) => {
          if (dto.idempotencyKey) {
            await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
              `ord_create:${actor.id}:${dto.idempotencyKey}`,
            ]);
            const existingId = await this.findExistingIdempotentOrderId(
              client,
              actor.id,
              dto.idempotencyKey,
            );
            if (existingId) {
              return existingId;
            }
          }

          if (targetCustomerId && targetCustomerId !== actor.id) {
            const custCheck = await client.query<{ id: string }>(
              `SELECT id FROM public.users WHERE id = $1 LIMIT 1`,
              [targetCustomerId],
            );
            if (custCheck.rowCount === 0) {
              throw new BadRequestException({
                statusCode: 400,
                errorCode: 'INVALID_CUSTOMER_ID',
                message: 'الزبون المحدد غير موجود في النظام',
              });
            }
          }

          const menuIds = [...new Set(dto.items.map((i) => i.menuItemId))];
          const catCheck = await client.query<{
            id: string;
            name_ar: string;
            category_is_active: boolean;
          }>(
            `
              SELECT mi.id, mi.name_ar, mc.is_active AS category_is_active
                FROM public.menu_items mi
                JOIN public.menu_categories mc ON mc.id = mi.category_id
               WHERE mi.id = ANY($1::uuid[])
            `,
            [menuIds],
          );
          const inactiveCatItems = catCheck.rows.filter(
            (r) => !r.category_is_active,
          );
          if (inactiveCatItems.length > 0) {
            throw new BadRequestException({
              statusCode: 400,
              errorCode: 'MENU_ITEM_UNAVAILABLE',
              message: `الأصناف التالية تنتمي إلى فئات متوقفة حالياً: ${inactiveCatItems.map((i) => i.name_ar).join('، ')}`,
            });
          }

          const inactiveIngCheck = await client.query<{
            menu_item_name: string;
            ingredient_name: string;
          }>(
            `
              SELECT mi.name_ar AS menu_item_name, i.name_ar AS ingredient_name
                FROM public.menu_item_ingredients mii
                JOIN public.menu_items mi ON mi.id = mii.menu_item_id
                JOIN public.ingredients i ON i.id = mii.ingredient_id
               WHERE mii.menu_item_id = ANY($1::uuid[])
                 AND mii.is_optional = false
                 AND i.is_active = false
            `,
            [menuIds],
          );
          if (inactiveIngCheck.rows.length > 0) {
            const first = inactiveIngCheck.rows[0];
            throw new ConflictException({
              statusCode: 409,
              errorCode: 'INACTIVE_RECIPE_INGREDIENT',
              message: `لا يمكن طلب الصنف "${first.menu_item_name}" لأن المكون الأساسي "${first.ingredient_name}" موقوف حالياً في دليل المواد`,
            });
          }

          const rpcItems = dto.items.map((line) => ({
            menu_item_id: line.menuItemId,
            quantity: line.quantity,
            special_instructions:
              line.specialInstructions && line.specialInstructions.trim() !== ''
                ? line.specialInstructions.trim()
                : null,
          }));

          let rpcResult: {
            order_id: string;
            order_number: string;
          };

          try {
            const res = await client.query<{
              result: { order_id: string; order_number: string };
            }>(
              `
                SELECT public.create_order_atomic(
                  $1::uuid,
                  $2::public.order_type,
                  $3::jsonb,
                  $4::uuid,
                  NULL,
                  $5::uuid,
                  $6::numeric,
                  $7::numeric,
                  $8::text
                ) AS result
              `,
              [
                targetCustomerId,
                dto.orderType,
                JSON.stringify(rpcItems),
                dto.orderType === 'takeaway' ? null : (dto.tableId ?? null),
                actor.id,
                dto.discountAmount ?? 0,
                taxRatePct,
                dto.customerNotes && dto.customerNotes.trim() !== ''
                  ? dto.customerNotes.trim()
                  : null,
              ],
            );
            rpcResult = res.rows[0].result;
          } catch (err) {
            const pgErr = err as { code?: string; constraint?: string };
            if (
              pgErr?.code === '23505' &&
              (pgErr.constraint === 'orders_order_number_key' ||
                String((err as Error).message).includes('order_number'))
            ) {
              throw err;
            }
            this.mapPgError(err);
          }

          // حفظ Snapshot غير قابل للتغيير لأسماء وأكواد وأسعار ومحطات الأصناف وقت إنشاء الطلب بنفس ترتيب السلة/الطلب الأصلي
          const insertedItemsRes = await client.query<OrderItemJoinRow>(
            `${ORDER_ITEM_SELECT_SQL} WHERE oi.order_id = $1 ORDER BY oi.created_at ASC, oi.ctid ASC, oi.id ASC`,
            [rpcResult.order_id],
          );
          const requestPositionBuckets = new Map<string, number[]>();
          dto.items.forEach((reqItem, idx) => {
            const normNotes =
              reqItem.specialInstructions &&
              reqItem.specialInstructions.trim() !== ''
                ? reqItem.specialInstructions.trim()
                : '';
            const exactKey = `${reqItem.menuItemId}|${reqItem.quantity}|${normNotes}`;
            const bucket = requestPositionBuckets.get(exactKey) ?? [];
            bucket.push(idx);
            requestPositionBuckets.set(exactKey, bucket);
          });
          const orderedInsertedRows = insertedItemsRes.rows
            .map((r, fallbackIdx) => {
              const exactKey = `${r.menu_item_id}|${Number(r.quantity)}|${r.special_instructions ?? ''}`;
              const bucket = requestPositionBuckets.get(exactKey);
              const position =
                bucket && bucket.length > 0
                  ? bucket.shift()!
                  : Number.MAX_SAFE_INTEGER - 1000 + fallbackIdx;
              return { row: r, position };
            })
            .sort((a, b) => a.position - b.position)
            .map((entry) => entry.row);

          const itemSnapshots: OrderItemSnapshotPayload[] =
            orderedInsertedRows.map((r) => ({
              orderItemId: r.id,
              menuItemId: r.menu_item_id,
              sku: r.menu_item_sku,
              nameAr: r.menu_item_name_ar,
              nameEn: r.menu_item_name_en,
              unitPrice: Number(r.unit_price),
              quantity: Number(r.quantity),
              station: resolveKitchenStation(r.menu_item_tags, r.category_slug),
            }));

          await this.recordOrderAuditNotification(client, {
            recipientUserId: targetCustomerId,
            type: 'order_update',
            orderId: rpcResult.order_id,
            orderNumber: rpcResult.order_number,
            titleAr: `تم إنشاء الطلب رقم ${rpcResult.order_number}`,
            messageAr: `استُلم الطلب بنجاح وحُجزت مكوناته الأولية بانتظار التأكيد والتحضير.`,
            actorId: actor.id,
            actorName: actor.fullName,
            eventType: 'order_created',
            extraPayload: {
              idempotencyKey: dto.idempotencyKey ?? null,
              itemSnapshots,
            },
          });

          if (dto.orderType === 'dine_in' && dto.tableId) {
            await client.query(
              `
                UPDATE public.restaurant_tables
                   SET status = 'occupied'::public.restaurant_table_status
                 WHERE id = $1
                   AND is_active = true
                   AND status IN ('available', 'reserved')
              `,
              [dto.tableId],
            );
          }

          return rpcResult.order_id;
        });
        break;
      } catch (err) {
        const pgErr = err as { code?: string; constraint?: string };
        const isOrderNumberCollision =
          pgErr?.code === '23505' &&
          (pgErr.constraint === 'orders_order_number_key' ||
            String((err as Error).message).includes('order_number'));
        if (isOrderNumberCollision && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId: createdOrderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) {
      throw new Error('Created order disappeared immediately after commit');
    }
    return detail;
  }

  async updatePendingOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    dto: UpdateOrderDto;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, dto, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, order_type, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = lockRes.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      if (actor.role === 'customer' && order.customer_id !== actor.id) {
        throw new ForbiddenException({
          statusCode: 403,
          errorCode: 'ORDER_ACCESS_DENIED',
          message: 'لا تملك صلاحية تعديل هذا الطلب',
        });
      }

      if (order.order_status !== 'pending') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'ORDER_CANNOT_BE_UPDATED_AFTER_CONFIRMATION',
          message:
            'لا يمكن تعديل تفاصيل الطلب بعد تأكيده أو بدء تحضيره في المطبخ',
        });
      }

      let nextTableId: string | null | undefined = undefined;
      if (dto.tableId !== undefined) {
        if (order.order_type === 'dine_in') {
          if (!dto.tableId) {
            throw new BadRequestException({
              statusCode: 400,
              errorCode: 'TABLE_REQUIRED',
              message: 'طلبات الصالة تتطلب وجود طاولة صالحة',
            });
          }
          const tblCheck = await client.query<{ id: string }>(
            `SELECT id FROM public.restaurant_tables WHERE id = $1 AND is_active = true`,
            [dto.tableId],
          );
          if (tblCheck.rowCount === 0) {
            throw new BadRequestException({
              statusCode: 400,
              errorCode: 'INVALID_TABLE',
              message: 'الطاولة المحددة غير موجودة أو غير نشطة',
            });
          }
          nextTableId = dto.tableId;
        } else {
          nextTableId = null;
        }
      }

      const nextNotes =
        dto.customerNotes !== undefined
          ? dto.customerNotes && dto.customerNotes.trim() !== ''
            ? dto.customerNotes.trim()
            : null
          : undefined;

      await client.query(
        `
          UPDATE public.orders
             SET table_id = CASE WHEN $2::boolean THEN $3::uuid ELSE table_id END,
                 customer_notes = CASE WHEN $4::boolean THEN $5::text ELSE customer_notes END
           WHERE id = $1
        `,
        [
          orderId,
          nextTableId !== undefined,
          nextTableId ?? null,
          nextNotes !== undefined,
          nextNotes ?? null,
        ],
      );

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `تحديث بيانات الطلب ${order.order_number}`,
        messageAr: `تم تحديث ملاحظات أو طاولة الطلب قبل بدء التحضير بواسطة ${actor.fullName}.`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_updated',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after update');
    return detail;
  }

  async confirmOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        table_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, table_id, order_type, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = res.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      assertValidOrderTransition(
        order.order_status,
        'confirmed',
        order.order_type,
      );

      await client.query(
        `
          UPDATE public.orders
             SET order_status = 'confirmed',
                 confirmed_at = COALESCE(confirmed_at, clock_timestamp())
           WHERE id = $1
        `,
        [orderId],
      );

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `تم تأكيد الطلب ${order.order_number}`,
        messageAr: `أُرسل الطلب إلى طابور شاشة المطبخ للتجهيز.`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_confirmed',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after confirm');
    return detail;
  }

  async startPreparationAtomic(params: {
    actor: AuthenticatedUser;
    orderId: string;
    assignedChefId?: string | null;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, assignedChefId, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
        inventory_state: InventoryCommitmentState;
      }>(
        `SELECT id, order_number, customer_id, order_type, order_status, inventory_state FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = lockRes.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      if (order.inventory_state === 'consumed') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'DOUBLE_DEDUCTION_PREVENTED',
          message:
            'تم رفض خصم المخزون المكرر: مكونات هذا الطلب مخصومة بالفعل عند بدء التحضير',
        });
      }

      assertValidOrderTransition(
        order.order_status,
        'preparing',
        order.order_type,
      );

      try {
        await client.query(
          `SELECT public.consume_order_inventory_atomic($1::uuid, $2::uuid)`,
          [orderId, actor.id],
        );
      } catch (err) {
        this.mapPgError(err);
      }

      const chefId =
        assignedChefId ??
        (await this.resolveEmployeeIdForUser(client, actor.id));
      if (chefId) {
        await client.query(
          `UPDATE public.orders SET assigned_chef_id = COALESCE(assigned_chef_id, $2) WHERE id = $1`,
          [orderId, chefId],
        );
      }

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `بدأ تحضير الطلب ${order.order_number}`,
        messageAr: `بدأ المطبخ تجهيز الطلب وتم خصم مكونات الوصفات من المخزون ذرياً.`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'preparation_started',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after startPreparation');
    return detail;
  }

  async updateOrderItemStatus(params: {
    actor: AuthenticatedUser;
    orderId: string;
    itemId: string;
    status: 'preparing' | 'ready' | 'served';
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, itemId, status, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const orderRes = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = orderRes.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      const itemRes = await client.query<{
        id: string;
        item_status: OrderItemStatus;
        menu_item_name: string;
      }>(
        `
          SELECT oi.id, oi.item_status, mi.name_ar AS menu_item_name
            FROM public.order_items oi
            JOIN public.menu_items mi ON mi.id = oi.menu_item_id
           WHERE oi.id = $1 AND oi.order_id = $2
           FOR UPDATE OF oi
        `,
        [itemId, orderId],
      );
      const item = itemRes.rows[0];
      if (!item) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_ITEM_NOT_FOUND',
          message: 'عنصر الطلب المطلوب غير موجود ضمن هذا الطلب',
        });
      }

      assertValidOrderItemTransition(
        item.item_status,
        status,
        order.order_status,
      );

      const employeeId = await this.resolveEmployeeIdForUser(client, actor.id);

      await client.query(
        `
          UPDATE public.order_items
             SET item_status = $2::public.order_item_status,
                 started_at = CASE WHEN $2 = 'preparing' THEN COALESCE(started_at, clock_timestamp()) ELSE started_at END,
                 ready_at = CASE WHEN $2 = 'ready' THEN COALESCE(ready_at, clock_timestamp()) ELSE ready_at END,
                 prepared_by = COALESCE(prepared_by, $3)
           WHERE id = $1
        `,
        [itemId, status, employeeId],
      );

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `تحديث صنف في الطلب ${order.order_number}`,
        messageAr: `أصبح الصنف "${item.menu_item_name}" في حالة (${ORDER_ITEM_STATUS_LABELS_AR[status]}).`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_item_updated',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after item update');
    return detail;
  }

  async markOrderReady(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        table_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, table_id, order_type, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = res.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      assertValidOrderTransition(order.order_status, 'ready', order.order_type);

      const employeeId = await this.resolveEmployeeIdForUser(client, actor.id);

      await client.query(
        `
          UPDATE public.order_items
             SET item_status = 'ready',
                 ready_at = COALESCE(ready_at, clock_timestamp()),
                 prepared_by = COALESCE(prepared_by, $2)
           WHERE order_id = $1
             AND item_status IN ('pending', 'preparing')
        `,
        [orderId, employeeId],
      );

      await client.query(
        `
          UPDATE public.orders
             SET order_status = 'ready',
                 ready_at = COALESCE(ready_at, clock_timestamp()),
                 actual_prep_minutes = GREATEST(
                   0,
                   ROUND(EXTRACT(EPOCH FROM (clock_timestamp() - COALESCE(prep_started_at, placed_at))) / 60.0)
                 )::integer
           WHERE id = $1
        `,
        [orderId],
      );

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `الطلب ${order.order_number} جاهز للتقديم`,
        messageAr: `اكتمل تحضير جميع أصناف الطلب في المطبخ وهو جاهز الآن للتسليم.`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_ready',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after ready');
    return detail;
  }

  async serveOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        table_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, table_id, order_type, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = res.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      assertValidOrderTransition(
        order.order_status,
        'served',
        order.order_type,
      );

      await client.query(
        `
          UPDATE public.order_items
             SET item_status = 'served'
           WHERE order_id = $1
             AND item_status = 'ready'
        `,
        [orderId],
      );

      await client.query(
        `
          UPDATE public.orders
             SET order_status = 'served',
                 served_at = COALESCE(served_at, clock_timestamp())
           WHERE id = $1
        `,
        [orderId],
      );

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `تم تسليم الطلب ${order.order_number}`,
        messageAr: `تم تقديم الطلب للزبون / تسليمه بنجاح.`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_served',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after serve');
    return detail;
  }

  async completeOrder(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        table_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, table_id, order_type, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = res.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      assertValidOrderTransition(
        order.order_status,
        'completed',
        order.order_type,
      );

      await client.query(
        `
          UPDATE public.order_items
             SET item_status = 'served'
           WHERE order_id = $1
             AND item_status = 'ready'
        `,
        [orderId],
      );

      await client.query(
        `
          UPDATE public.orders
             SET order_status = 'completed',
                 served_at = COALESCE(served_at, clock_timestamp()),
                 completed_at = COALESCE(completed_at, clock_timestamp())
           WHERE id = $1
        `,
        [orderId],
      );

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `اكتمل الطلب ${order.order_number}`,
        messageAr: `تم إغلاق دورة الطلب التشغيلية بنجاح.`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_completed',
      });

      if (order.order_type === 'dine_in' && order.table_id) {
        const remainingRes = await client.query<{ cnt: number }>(
          `
            SELECT COUNT(*)::int AS cnt
            FROM public.orders
            WHERE table_id = $1
              AND id <> $2
              AND order_status NOT IN ('completed', 'cancelled')
          `,
          [order.table_id, orderId],
        );
        if ((remainingRes.rows[0]?.cnt ?? 0) === 0) {
          await client.query(
            `
              UPDATE public.restaurant_tables
                 SET status = 'cleaning'::public.restaurant_table_status
               WHERE id = $1
                 AND status = 'occupied'
            `,
            [order.table_id],
          );
        }
      }
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after complete');
    return detail;
  }

  async cancelOrderAtomic(params: {
    actor: AuthenticatedUser;
    orderId: string;
    reason: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto> {
    const { actor, orderId, reason, slaConfig } = params;

    await this.database.withTransaction(async (client) => {
      const res = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        table_id: string | null;
        order_type: OrderType;
        order_status: OrderLifecycleStatus;
      }>(
        `SELECT id, order_number, customer_id, table_id, order_type, order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = res.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      if (actor.role === 'customer' && order.customer_id !== actor.id) {
        throw new ForbiddenException({
          statusCode: 403,
          errorCode: 'ORDER_ACCESS_DENIED',
          message: 'لا تملك صلاحية إلغاء طلب لا يخص حسابك',
        });
      }

      assertValidOrderTransition(
        order.order_status,
        'cancelled',
        order.order_type,
      );

      try {
        await client.query(
          `SELECT public.cancel_order_atomic($1::uuid, $2::uuid, $3::text)`,
          [orderId, actor.id, reason.trim()],
        );
      } catch (err) {
        this.mapPgError(err);
      }

      await this.recordOrderAuditNotification(client, {
        recipientUserId: order.customer_id,
        type: 'order_update',
        orderId,
        orderNumber: order.order_number,
        titleAr: `تم إلغاء الطلب ${order.order_number}`,
        messageAr: `أُلغي الطلب قبل بدء التحضير وحُرر حجز المخزون إن وجد. السبب: ${reason.trim()}`,
        actorId: actor.id,
        actorName: actor.fullName,
        eventType: 'order_cancelled',
      });
    });

    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) throw new Error('Order disappeared after cancel');
    return detail;
  }

  async listOrders(params: {
    actor: AuthenticatedUser;
    query: ListOrdersQueryDto;
    slaConfig: OrdersSlaConfig;
  }): Promise<PaginatedResult<OrderSummaryDto>> {
    const { actor, query, slaConfig } = params;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (actor.role === 'customer') {
      values.push(actor.id);
      conditions.push(`o.customer_id = $${values.length}`);
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(`o.order_status = $${values.length}`);
    }
    if (query.activeOnly) {
      conditions.push(
        `o.order_status NOT IN ('completed', 'cancelled')`,
      );
    }
    if (query.orderType) {
      values.push(query.orderType);
      conditions.push(`o.order_type = $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(o.order_number ILIKE $${values.length} OR COALESCE(cust.full_name, '') ILIKE $${values.length} OR COALESCE(rt.label, '') ILIKE $${values.length})`,
      );
    }
    if (query.fromDate) {
      values.push(`${query.fromDate}T00:00:00.000000Z`);
      conditions.push(`o.placed_at >= $${values.length}::timestamptz`);
    }
    if (query.toDate) {
      values.push(`${nextUtcDateString(query.toDate)}T00:00:00.000000Z`);
      conditions.push(`o.placed_at < $${values.length}::timestamptz`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.database.query<{ total: number }>(
      `
        SELECT COUNT(*)::int AS total
          FROM public.orders o
          LEFT JOIN public.users cust ON cust.id = o.customer_id
          LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id
          ${whereSql}
      `,
      values,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const pagedValues = [...values, pageSize, offset];
    const rowsRes = await this.database.query<OrderHeaderRow>(
      `
        ${ORDER_HEADER_SELECT_SQL}
        ${whereSql}
        GROUP BY o.id, cust.full_name, rt.table_number, rt.label
        ORDER BY o.placed_at DESC, o.id DESC
        LIMIT $${pagedValues.length - 1} OFFSET $${pagedValues.length}
      `,
      pagedValues,
    );

    const fallbackNowMs = Date.now();
    return {
      items: rowsRes.rows.map((r) =>
        mapOrderSummary(r, slaConfig, Number(r.server_now_ms ?? fallbackNowMs)),
      ),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getOrderDetail(params: {
    actor: AuthenticatedUser;
    orderId: string;
    slaConfig: OrdersSlaConfig;
  }): Promise<OrderDetailDto | null> {
    const { actor, orderId, slaConfig } = params;
    const detail = await this.fetchOrderDetailWithClient(this.database, {
      orderId,
      slaConfig,
      includeMovements: actor.role !== 'customer' && actor.role !== 'receptionist',
      redactCosts: actor.role === 'kitchen_staff',
    });
    if (!detail) return null;

    if (actor.role === 'customer' && detail.customerId !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'ORDER_ACCESS_DENIED',
        message: 'لا تملك صلاحية عرض تفاصيل طلب يخص زبوناً آخر',
      });
    }

    return detail;
  }

  async getOrderAudit(params: {
    actor: AuthenticatedUser;
    orderId: string;
  }): Promise<{
    orderId: string;
    orderNumber: string;
    auditEvents: OrderAuditEventDto[];
    inventoryMovements: OrderInventoryMovementDto[];
  } | null> {
    const detail = await this.getOrderDetail({
      actor: params.actor,
      orderId: params.orderId,
      slaConfig: { warningThresholdPct: 80, criticalDelayMinutes: 5 },
    });
    if (!detail) return null;

    return {
      orderId: detail.id,
      orderNumber: detail.orderNumber,
      auditEvents: detail.auditEvents,
      inventoryMovements: detail.inventoryMovements,
    };
  }

  async listKdsQueue(params: {
    query: KdsQueueQueryDto;
    slaConfig: OrdersSlaConfig;
  }): Promise<KdsQueueResponseDto> {
    const { query, slaConfig } = params;

    const statusList = query.status
      ? [query.status]
      : query.includeRecentCompleted
        ? ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed']
        : ['pending', 'confirmed', 'preparing', 'ready'];

    const headerRes = await this.database.query<{
      id: string;
      order_number: string;
      order_type: OrderType;
      table_number: number | null;
      table_label: string | null;
      order_status: OrderLifecycleStatus;
      inventory_state: InventoryCommitmentState;
      priority_score: string | number;
      estimated_prep_minutes: number;
      actual_prep_minutes: number | null;
      customer_notes: string | null;
      placed_at: Date | string;
      confirmed_at: Date | string | null;
      prep_started_at: Date | string | null;
      ready_at: Date | string | null;
      completed_at: Date | string | null;
      cancelled_at: Date | string | null;
      sla_breached_at: Date | string | null;
      server_now_ms: string | number;
    }>(
      `
        SELECT
          o.id,
          o.order_number,
          o.order_type,
          rt.table_number,
          rt.label AS table_label,
          o.order_status,
          o.inventory_state,
          o.priority_score,
          o.estimated_prep_minutes,
          o.actual_prep_minutes,
          o.customer_notes,
          o.placed_at,
          o.confirmed_at,
          o.prep_started_at,
          o.ready_at,
          o.completed_at,
          o.cancelled_at,
          o.sla_breached_at,
          (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::double precision AS server_now_ms
        FROM public.orders o
        LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id
        WHERE o.order_status = ANY($1::public.order_lifecycle_status[])
          AND (
            o.order_status IN ('pending', 'confirmed', 'preparing', 'ready')
            OR o.placed_at >= now() - interval '12 hours'
          )
        ORDER BY
          CASE o.order_status
            WHEN 'preparing' THEN 0
            WHEN 'confirmed' THEN 1
            WHEN 'pending' THEN 2
            WHEN 'ready' THEN 3
            ELSE 4
          END ASC,
          o.priority_score DESC,
          o.placed_at ASC
        LIMIT 100
      `,
      [statusList],
    );

    const orderIds = headerRes.rows.map((r) => r.id);
    const itemsByOrder = new Map<string, KdsOrderItemDto[]>();

    if (orderIds.length > 0) {
      const [itemsRes, snapRes] = await Promise.all([
        this.database.query<OrderItemJoinRow>(
          `${ORDER_ITEM_SELECT_SQL} WHERE oi.order_id = ANY($1::uuid[]) ORDER BY oi.created_at ASC, oi.id ASC`,
          [orderIds],
        ),
        this.database.query<{
          related_entity_id: string;
          payload: { itemSnapshots?: OrderItemSnapshotPayload[] } | null;
        }>(
          `
            SELECT related_entity_id, payload
              FROM public.notifications
             WHERE related_entity_type = 'order'
               AND related_entity_id = ANY($1::uuid[])
               AND payload ->> 'eventType' = 'order_created'
          `,
          [orderIds],
        ),
      ]);

      const snapshotByItemId = new Map<string, OrderItemSnapshotPayload>();
      const snapshotOrderByItemId = new Map<string, number>();
      for (const sRow of snapRes.rows) {
        if (Array.isArray(sRow.payload?.itemSnapshots)) {
          sRow.payload.itemSnapshots.forEach((snap, idx) => {
            snapshotByItemId.set(snap.orderItemId, snap);
            if (!snapshotOrderByItemId.has(snap.orderItemId)) {
              snapshotOrderByItemId.set(snap.orderItemId, idx);
            }
          });
        }
      }

      const menuItemIds = [
        ...new Set(itemsRes.rows.map((r) => r.menu_item_id)),
      ];
      const ingredientsByMenuItem = new Map<string, KdsItemIngredientDto[]>();
      if (menuItemIds.length > 0) {
        const ingRes = await this.database.query<{
          menu_item_id: string;
          ingredient_id: string;
          name_ar: string;
          quantity_required: string | number;
          unit: string;
          is_optional: boolean;
          available_qty: string | number | null;
          stock_status: 'normal' | 'low' | 'critical' | 'out_of_stock' | null;
        }>(
          `
            SELECT
              mii.menu_item_id,
              mii.ingredient_id,
              ing.name_ar,
              mii.quantity_required,
              ing.unit::text AS unit,
              mii.is_optional,
              st.available_qty,
              st.stock_status::text AS stock_status
            FROM public.menu_item_ingredients mii
            JOIN public.ingredients ing ON ing.id = mii.ingredient_id
            LEFT JOIN public.inventory_stock st ON st.ingredient_id = mii.ingredient_id
            WHERE mii.menu_item_id = ANY($1::uuid[])
            ORDER BY mii.is_optional ASC, ing.name_ar ASC
          `,
          [menuItemIds],
        );
        for (const ir of ingRes.rows) {
          const arr = ingredientsByMenuItem.get(ir.menu_item_id) ?? [];
          arr.push({
            ingredientId: ir.ingredient_id,
            nameAr: ir.name_ar,
            quantityRequired: Number(ir.quantity_required),
            unit: ir.unit,
            isOptional: Boolean(ir.is_optional),
            availableQty: Number(ir.available_qty ?? 0),
            stockStatus: ir.stock_status ?? 'normal',
          });
          ingredientsByMenuItem.set(ir.menu_item_id, arr);
        }
      }

      for (const row of itemsRes.rows) {
        const mapped = mapOrderItemRow(
          row,
          snapshotByItemId.get(row.id) ?? null,
        );
        const list = itemsByOrder.get(row.order_id) ?? [];
        list.push({
          id: mapped.id,
          menuItemId: mapped.menuItemId,
          menuItemSku: mapped.menuItemSku,
          menuItemNameAr: mapped.menuItemNameAr,
          quantity: mapped.quantity,
          itemStatus: mapped.itemStatus,
          itemStatusLabelAr: mapped.itemStatusLabelAr,
          station: mapped.station,
          stationLabelAr: mapped.stationLabelAr,
          specialInstructions: mapped.specialInstructions,
          preparedByName: mapped.preparedByName,
          startedAt: mapped.startedAt,
          readyAt: mapped.readyAt,
          ingredients: (ingredientsByMenuItem.get(mapped.menuItemId) ?? []).map((ing) => ({
            ...ing,
            perPortionQuantity: ing.quantityRequired,
            quantityRequired: Math.round(ing.quantityRequired * mapped.quantity * 10000) / 10000,
          })),
        });
        itemsByOrder.set(row.order_id, list);
      }

      for (const list of itemsByOrder.values()) {
        list.sort(
          (a, b) =>
            (snapshotOrderByItemId.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
            (snapshotOrderByItemId.get(b.id) ?? Number.MAX_SAFE_INTEGER),
        );
      }
    }

    const nowMs =
      headerRes.rows.length > 0
        ? Number(headerRes.rows[0].server_now_ms)
        : Number(
            (
              await this.database.query<{ now_ms: string | number }>(
                `SELECT (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::double precision AS now_ms`,
              )
            ).rows[0]?.now_ms ?? Date.now(),
          );
    const newlyBreachedIds: string[] = [];
    const kdsOrders: KdsOrderDto[] = [];

    for (const row of headerRes.rows) {
      const placedAt = toIso(row.placed_at) ?? new Date().toISOString();
      const prepStartedAt = toIso(row.prep_started_at);
      const readyAt = toIso(row.ready_at);
      const completedAt = toIso(row.completed_at);
      const cancelledAt = toIso(row.cancelled_at);

      const sla = computeOrderSlaMetrics({
        placedAt,
        prepStartedAt,
        readyAt,
        completedAt,
        cancelledAt,
        estimatedPrepMinutes: Number(row.estimated_prep_minutes ?? 15),
        orderStatus: row.order_status,
        warningThresholdPct: slaConfig.warningThresholdPct,
        criticalDelayMinutes: slaConfig.criticalDelayMinutes,
        nowMs,
      });

      if (
        sla.slaStatus === 'delayed' &&
        !row.sla_breached_at &&
        ['pending', 'confirmed', 'preparing'].includes(row.order_status)
      ) {
        newlyBreachedIds.push(row.id);
      }

      const allItems = itemsByOrder.get(row.id) ?? [];
      const filteredItems = query.station
        ? allItems.filter((i) => i.station === query.station)
        : allItems;

      if (query.station && filteredItems.length === 0) {
        continue;
      }
      if (query.delayedOnly && sla.slaStatus !== 'delayed') {
        continue;
      }

      const stationsPresent = [
        ...new Set(allItems.map((i) => i.station)),
      ] as KitchenStation[];
      const allItemsReady =
        allItems.length > 0 &&
        allItems.every(
          (i) => i.itemStatus === 'ready' || i.itemStatus === 'served',
        );

      const basePriority = Number(row.priority_score ?? 50);
      const slaBoost =
        sla.slaStatus === 'delayed'
          ? 60 + sla.delayMinutes * 3
          : sla.slaStatus === 'warning'
            ? 25
            : 0;
      const smartPriorityScore = Number(
        (basePriority + sla.elapsedMinutes * 1.5 + slaBoost).toFixed(1),
      );
      const priorityLevel: KdsPriorityLevel =
        sla.slaStatus === 'delayed' || smartPriorityScore >= 120
          ? 'critical'
          : sla.slaStatus === 'warning' || smartPriorityScore >= 85
            ? 'high'
            : 'normal';

      kdsOrders.push({
        id: row.id,
        orderNumber: row.order_number,
        orderType: row.order_type,
        orderTypeLabelAr: ORDER_TYPE_LABELS_AR[row.order_type],
        tableNumber: row.table_number !== null ? Number(row.table_number) : null,
        tableLabel: row.table_label,
        orderStatus: row.order_status,
        orderStatusLabelAr: ORDER_STATUS_LABELS_AR[row.order_status],
        inventoryState: row.inventory_state,
        priorityScore: basePriority,
        smartPriorityScore,
        priorityLevel,
        priorityLabelAr: KDS_PRIORITY_LABELS_AR[priorityLevel],
        estimatedPrepMinutes: Number(row.estimated_prep_minutes ?? 15),
        actualPrepMinutes:
          row.actual_prep_minutes !== null &&
          row.actual_prep_minutes !== undefined
            ? Number(row.actual_prep_minutes)
            : null,
        elapsedMinutes: sla.elapsedMinutes,
        delayMinutes: sla.delayMinutes,
        slaStatus: sla.slaStatus,
        slaStatusLabelAr: SLA_STATUS_LABELS_AR[sla.slaStatus],
        customerNotes: row.customer_notes,
        placedAt,
        confirmedAt: toIso(row.confirmed_at),
        prepStartedAt,
        readyAt,
        slaBreachedAt:
          toIso(row.sla_breached_at) ??
          (newlyBreachedIds.includes(row.id)
            ? new Date(nowMs).toISOString()
            : null),
        stationsPresent,
        allItemsReady,
        items: filteredItems,
      });
    }

    // فرز ذكي وزمني: حالة التجهيز ثم درجة الأولوية الذكية ثم الأقدمية
    const statusBucket = (s: OrderLifecycleStatus): number => {
      switch (s) {
        case 'preparing':
          return 0;
        case 'confirmed':
          return 1;
        case 'pending':
          return 2;
        case 'ready':
          return 3;
        default:
          return 4;
      }
    };
    kdsOrders.sort((a, b) => {
      const bucketDiff =
        statusBucket(a.orderStatus) - statusBucket(b.orderStatus);
      if (bucketDiff !== 0) return bucketDiff;
      const prioDiff = (b.smartPriorityScore ?? b.priorityScore) - (a.smartPriorityScore ?? a.priorityScore);
      if (prioDiff !== 0) return prioDiff;
      return new Date(a.placedAt).getTime() - new Date(b.placedAt).getTime();
    });

    if (newlyBreachedIds.length > 0) {
      await this.database
        .query(
          `UPDATE public.orders SET sla_breached_at = COALESCE(sla_breached_at, clock_timestamp()) WHERE id = ANY($1::uuid[])`,
          [newlyBreachedIds],
        )
        .catch(() => undefined);
    }

    return {
      serverTimestamp: new Date(nowMs).toISOString(),
      slaConfig: {
        warningThresholdPct: slaConfig.warningThresholdPct,
        criticalDelayMinutes: slaConfig.criticalDelayMinutes,
      },
      summary: {
        pendingCount: kdsOrders.filter((o) => o.orderStatus === 'pending')
          .length,
        confirmedCount: kdsOrders.filter((o) => o.orderStatus === 'confirmed')
          .length,
        preparingCount: kdsOrders.filter((o) => o.orderStatus === 'preparing')
          .length,
        readyCount: kdsOrders.filter((o) => o.orderStatus === 'ready').length,
        delayedCount: kdsOrders.filter(
          (o) =>
            o.slaStatus === 'delayed' &&
            ['pending', 'confirmed', 'preparing'].includes(o.orderStatus),
        ).length,
        totalActiveCount: kdsOrders.filter((o) =>
          ['pending', 'confirmed', 'preparing', 'ready'].includes(
            o.orderStatus,
          ),
        ).length,
      },
      orders: kdsOrders,
    };
  }

  async findLowStockIngredientsForOrder(orderId: string): Promise<
    {
      ingredientId: string;
      nameAr: string;
      unit: string;
      availableQty: number;
      minThreshold: number;
      stockStatus: 'low' | 'critical' | 'out_of_stock';
    }[]
  > {
    const res = await this.database.query<{
      ingredient_id: string;
      name_ar: string;
      unit: string;
      available_qty: string | number;
      min_threshold: string | number;
      stock_status: 'low' | 'critical' | 'out_of_stock';
    }>(
      `
        SELECT DISTINCT
          st.ingredient_id,
          ing.name_ar,
          ing.unit::text AS unit,
          st.available_qty,
          st.min_threshold,
          st.stock_status::text AS stock_status
        FROM public.order_items oi
        JOIN public.menu_item_ingredients mii ON mii.menu_item_id = oi.menu_item_id
        JOIN public.ingredients ing ON ing.id = mii.ingredient_id
        JOIN public.inventory_stock st ON st.ingredient_id = mii.ingredient_id
        WHERE oi.order_id = $1
          AND mii.is_optional = false
          AND st.stock_status IN ('low', 'critical', 'out_of_stock')
      `,
      [orderId],
    );
    return res.rows.map((r) => ({
      ingredientId: r.ingredient_id,
      nameAr: r.name_ar,
      unit: r.unit,
      availableQty: Number(r.available_qty),
      minThreshold: Number(r.min_threshold),
      stockStatus: r.stock_status,
    }));
  }

  async findOrderCustomersByIds(orderIds: string[]): Promise<
    {
      orderId: string;
      orderNumber: string;
      customerId: string | null;
      delayMinutes: number;
      estimatedPrepMinutes: number;
    }[]
  > {
    if (orderIds.length === 0) return [];
    const res = await this.database.query<{
      id: string;
      order_number: string;
      customer_id: string | null;
      estimated_prep_minutes: number;
      delay_minutes: number;
    }>(
      `
        SELECT
          o.id,
          o.order_number,
          o.customer_id,
          o.estimated_prep_minutes,
          GREATEST(
            0,
            FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - o.placed_at)) / 60.0) - o.estimated_prep_minutes
          )::integer AS delay_minutes
        FROM public.orders o
        WHERE o.id = ANY($1::uuid[])
      `,
      [orderIds],
    );
    return res.rows.map((r) => ({
      orderId: r.id,
      orderNumber: r.order_number,
      customerId: r.customer_id ?? null,
      estimatedPrepMinutes: Number(r.estimated_prep_minutes ?? 15),
      delayMinutes: Number(r.delay_minutes ?? 0),
    }));
  }
}
