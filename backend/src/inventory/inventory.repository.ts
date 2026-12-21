import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { DatabaseService } from '../database/database.module.js';
import { MEASUREMENT_UNIT_LABELS_AR } from '../menu/menu.types.js';
import { computeEffectiveQuantity } from '../menu/recipe-cost.calculator.js';
import type {
  AcknowledgeAlertDto,
  AssignSupplierDto,
  HistoricalBalancesQueryDto,
  KitchenShortageReportDto,
  ListMovementsQueryDto,
  ListStockQueryDto,
  ReviewSuggestionDto,
  SaveInventoryReportDto,
  UpdateThresholdsDto,
  ValuationReportQueryDto,
} from './inventory.schemas.js';
import {
  type HistoricalInventoryBalanceItemDto,
  type HistoricalInventoryBalancesDto,
  INVENTORY_TX_LABELS_AR,
  type IngredientStockDetailDto,
  type InventoryAlertHistoryItemDto,
  type InventoryAlertItemDto,
  type InventoryDashboardDto,
  type InventoryMovementDto,
  type InventoryStockItemDto,
  type InventoryTxType,
  type InventoryValuationReportDto,
  type MeasurementUnit,
  type MenuBomAvailabilityItemDto,
  OPERATIONAL_SUBTYPE_LABELS_AR,
  type OperationalMovementSubtype,
  type PaginatedResult,
  type PhysicalCountReconciliationResultDto,
  type PurchaseSuggestionDto,
  type ShelfLifeAlertState,
  STOCK_STATUS_LABELS_AR,
  type StockLevelStatus,
  type SuggestionStatus,
  type SupplierDetailDto,
  type SupplierEvaluationMetricsDto,
  type SupplierSummaryDto,
} from './inventory.types.js';
import {
  nextUtcDateString,
  normalizeAsOfBoundary,
  orderSameTimestampMovementsChronologically,
  type LedgerChainNode,
} from './ledger-history.helper.js';
import { convertQuantityToIngredientUnit } from './unit-converter.js';

export const INVENTORY_REPOSITORY = Symbol('INVENTORY_REPOSITORY');

export interface ExecuteStockMovementParams {
  actorId: string;
  ingredientId: string;
  txType: 'initial_stock' | 'restock' | 'waste' | 'adjustment';
  operationalSubtype: OperationalMovementSubtype;
  direction: 'in' | 'out';
  quantity: number;
  unit?: MeasurementUnit;
  unitCostPerUnit?: number | null;
  updateStandardCost?: boolean;
  supplierName?: string | null;
  invoiceReference?: string | null;
  reason: string;
  idempotencyKey?: string;
}

export interface ReconcilePhysicalCountParams {
  actorId: string;
  ingredientId: string;
  countedQty: number;
  unit?: MeasurementUnit;
  reason: string;
  idempotencyKey?: string;
}

export interface InventoryRepository {
  getDashboard(): Promise<InventoryDashboardDto>;
  listStock(
    query: ListStockQueryDto,
  ): Promise<PaginatedResult<InventoryStockItemDto>>;
  getStockDetail(ingredientId: string): Promise<IngredientStockDetailDto | null>;
  executeAtomicStockMovement(
    params: ExecuteStockMovementParams,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }>;
  reconcilePhysicalCountAtomic(
    params: ReconcilePhysicalCountParams,
  ): Promise<PhysicalCountReconciliationResultDto>;
  updateThresholds(
    actorId: string,
    ingredientId: string,
    dto: UpdateThresholdsDto,
  ): Promise<InventoryStockItemDto>;
  listMovements(
    query: ListMovementsQueryDto,
  ): Promise<PaginatedResult<InventoryMovementDto>>;
  getHistoricalBalances(
    query: HistoricalBalancesQueryDto,
  ): Promise<HistoricalInventoryBalancesDto>;
  listActiveAlerts(): Promise<InventoryAlertItemDto[]>;
  listAlertHistory(): Promise<InventoryAlertHistoryItemDto[]>;
  acknowledgeIngredientAlert(
    actorId: string,
    actorName: string,
    ingredientId: string,
    dto: AcknowledgeAlertDto,
  ): Promise<InventoryAlertHistoryItemDto>;
  createKitchenShortageReport(
    actorId: string,
    actorName: string,
    dto: KitchenShortageReportDto,
  ): Promise<InventoryAlertHistoryItemDto>;
  listSuppliers(): Promise<SupplierSummaryDto[]>;
  getSupplierDetail(supplierName: string): Promise<SupplierDetailDto | null>;
  assignSupplierToIngredients(
    dto: AssignSupplierDto,
  ): Promise<{ updatedCount: number; supplierName: string }>;
  listPurchaseSuggestions(
    status?: SuggestionStatus,
  ): Promise<PurchaseSuggestionDto[]>;
  syncDeterministicReplenishmentSuggestions(): Promise<PurchaseSuggestionDto[]>;
  reviewPurchaseSuggestion(
    actorId: string,
    suggestionId: string,
    dto: ReviewSuggestionDto,
  ): Promise<PurchaseSuggestionDto>;
  getBomAvailability(): Promise<MenuBomAvailabilityItemDto[]>;
  getValuationReport(
    query: ValuationReportQueryDto,
  ): Promise<InventoryValuationReportDto>;
  saveInventoryReportSnapshot(
    actorId: string,
    dto: SaveInventoryReportDto,
  ): Promise<{ id: string; titleAr: string; createdAt: string }>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface StockJoinRow extends pg.QueryResultRow {
  ingredient_id: string;
  code: string;
  name_ar: string;
  name_en: string | null;
  unit: MeasurementUnit;
  unit_cost: string | number;
  storage_category: string;
  allergen_info: string | null;
  is_perishable: boolean;
  shelf_life_days: number | null;
  supplier_name: string | null;
  is_active: boolean;
  on_hand_qty: string | number | null;
  reserved_qty: string | number | null;
  available_qty: string | number | null;
  min_threshold: string | number | null;
  critical_threshold: string | number | null;
  target_par_level: string | number | null;
  stock_status: StockLevelStatus | null;
  last_restocked_at: Date | string | null;
  last_counted_at: Date | string | null;
  stock_updated_at: Date | string | null;
  ing_updated_at: Date | string;
  used_in_recipes_count: string | number;
}

interface MovementJoinRow extends pg.QueryResultRow {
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
  performed_by: string | null;
  performed_by_name: string | null;
  notes: string | null;
  created_at: Date | string;
  created_at_iso?: string | null;
  row_ctid?: string | null;
}

function roundTo3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function sanitizeTagValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[[\]\r\n]/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function buildStructuredTransactionNotes(params: {
  subtype: OperationalMovementSubtype;
  idempotencyKey?: string;
  supplierName?: string | null;
  invoiceReference?: string | null;
  reason: string;
}): string {
  const tags: string[] = [`[SUBTYPE:${params.subtype}]`];
  const idem = sanitizeTagValue(params.idempotencyKey);
  if (idem) tags.push(`[IDEMPOTENCY:${idem}]`);
  const sup = sanitizeTagValue(params.supplierName);
  if (sup) tags.push(`[SUPPLIER:${sup}]`);
  const ref = sanitizeTagValue(params.invoiceReference);
  if (ref) tags.push(`[REF:${ref}]`);

  return `${tags.join('')} ${params.reason.trim()}`.trim();
}

export function parseStructuredTransactionNotes(
  rawNotes: string | null,
  txType: InventoryTxType,
): {
  operationalSubtype: OperationalMovementSubtype;
  idempotencyKey: string | null;
  supplierName: string | null;
  invoiceReference: string | null;
  reason: string;
} {
  const text = rawNotes ?? '';
  const extract = (tag: string): string | null => {
    const regex = new RegExp(`\\[${tag}:([^\\]]+)\\]`);
    const m = regex.exec(text);
    return m ? m[1].trim() : null;
  };

  const rawSubtype = extract('SUBTYPE') as OperationalMovementSubtype | null;
  const defaultSubtype: OperationalMovementSubtype =
    txType === 'restock'
      ? 'restock'
      : txType === 'initial_stock'
        ? 'initial_stock'
        : txType === 'waste'
          ? 'waste'
          : txType === 'adjustment'
            ? 'manual_adjustment'
            : 'order_lifecycle';

  const cleanReason = text.replace(/\[[A-Z_]+:[^\]]+\]/g, '').trim();

  return {
    operationalSubtype: rawSubtype ?? defaultSubtype,
    idempotencyKey: extract('IDEMPOTENCY'),
    supplierName: extract('SUPPLIER'),
    invoiceReference: extract('REF'),
    reason: cleanReason || INVENTORY_TX_LABELS_AR[txType],
  };
}

function evaluateShelfLife(params: {
  isPerishable: boolean;
  shelfLifeDays: number | null;
  lastRestockedAt: string | null;
  onHandQty: number;
}): {
  estimatedExpiryDate: string | null;
  daysUntilEstimatedExpiry: number | null;
  shelfLifeState: ShelfLifeAlertState;
} {
  if (
    !params.isPerishable ||
    !params.shelfLifeDays ||
    !params.lastRestockedAt ||
    params.onHandQty <= 0
  ) {
    return {
      estimatedExpiryDate: null,
      daysUntilEstimatedExpiry: null,
      shelfLifeState: 'not_applicable',
    };
  }

  const restockedMs = Date.parse(params.lastRestockedAt);
  if (Number.isNaN(restockedMs)) {
    return {
      estimatedExpiryDate: null,
      daysUntilEstimatedExpiry: null,
      shelfLifeState: 'not_applicable',
    };
  }

  const expiryMs = restockedMs + params.shelfLifeDays * 86_400_000;
  const daysRemaining = Math.ceil((expiryMs - Date.now()) / 86_400_000);
  const state: ShelfLifeAlertState =
    daysRemaining <= 0
      ? 'expired'
      : daysRemaining <= 3
        ? 'expiring_soon'
        : 'healthy';

  return {
    estimatedExpiryDate: new Date(expiryMs).toISOString(),
    daysUntilEstimatedExpiry: daysRemaining,
    shelfLifeState: state,
  };
}

function mapStockRow(row: StockJoinRow): InventoryStockItemDto {
  const onHandQty = Number(row.on_hand_qty ?? 0);
  const reservedQty = Number(row.reserved_qty ?? 0);
  const availableQty = Number(row.available_qty ?? onHandQty - reservedQty);
  const minThreshold = Number(row.min_threshold ?? 0);
  const criticalThreshold = Number(row.critical_threshold ?? 0);
  const targetParLevel = Number(row.target_par_level ?? 0);
  const unitCost = Number(row.unit_cost ?? 0);

  const computedStatus: StockLevelStatus =
    row.stock_status ??
    (availableQty <= 0
      ? 'out_of_stock'
      : availableQty <= criticalThreshold
        ? 'critical'
        : availableQty <= minThreshold
          ? 'low'
          : 'normal');

  const lastRestockedAt = toIso(row.last_restocked_at);
  const shelf = evaluateShelfLife({
    isPerishable: Boolean(row.is_perishable),
    shelfLifeDays:
      row.shelf_life_days !== null ? Number(row.shelf_life_days) : null,
    lastRestockedAt,
    onHandQty,
  });

  return {
    ingredientId: row.ingredient_id,
    code: row.code,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    unit: row.unit,
    unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[row.unit],
    storageCategory: row.storage_category,
    supplierName: row.supplier_name,
    allergenInfo: row.allergen_info,
    isPerishable: Boolean(row.is_perishable),
    shelfLifeDays:
      row.shelf_life_days !== null ? Number(row.shelf_life_days) : null,
    isActive: Boolean(row.is_active),
    onHandQty,
    reservedQty,
    availableQty,
    minThreshold,
    criticalThreshold,
    targetParLevel,
    stockStatus: computedStatus,
    stockStatusLabelAr: STOCK_STATUS_LABELS_AR[computedStatus],
    lastRestockedAt,
    lastCountedAt: toIso(row.last_counted_at),
    estimatedExpiryDate: shelf.estimatedExpiryDate,
    daysUntilEstimatedExpiry: shelf.daysUntilEstimatedExpiry,
    shelfLifeState: shelf.shelfLifeState,
    usedInRecipesCount: Number(row.used_in_recipes_count ?? 0),
    unitCost,
    totalValuation: roundTo2(onHandQty * unitCost),
    updatedAt:
      toIso(row.stock_updated_at) ??
      toIso(row.ing_updated_at) ??
      new Date().toISOString(),
  };
}

function mapMovementRow(row: MovementJoinRow): InventoryMovementDto {
  const parsed = parseStructuredTransactionNotes(
    row.notes,
    row.transaction_type,
  );
  const delta = Number(row.quantity_delta);
  const snapCost =
    row.unit_cost_snapshot !== null ? Number(row.unit_cost_snapshot) : null;

  return {
    id: row.id,
    ingredientId: row.ingredient_id,
    ingredientCode: row.ingredient_code,
    ingredientNameAr: row.ingredient_name_ar,
    unit: row.unit,
    unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[row.unit],
    transactionType: row.transaction_type,
    transactionTypeLabelAr: INVENTORY_TX_LABELS_AR[row.transaction_type],
    operationalSubtype: parsed.operationalSubtype,
    operationalSubtypeLabelAr:
      OPERATIONAL_SUBTYPE_LABELS_AR[parsed.operationalSubtype],
    quantityDelta: delta,
    onHandBefore: Number(row.on_hand_before),
    onHandAfter: Number(row.on_hand_after),
    reservedBefore: Number(row.reserved_before),
    reservedAfter: Number(row.reserved_after),
    unitCostSnapshot: snapCost,
    totalMovementCost:
      snapCost !== null ? roundTo2(Math.abs(delta) * snapCost) : null,
    supplierName: parsed.supplierName,
    invoiceReference: parsed.invoiceReference,
    reason: parsed.reason,
    idempotencyKey: parsed.idempotencyKey,
    performedByUserId: row.performed_by,
    performedByName: row.performed_by_name,
    createdAt:
      row.created_at_iso ?? toIso(row.created_at) ?? new Date().toISOString(),
  };
}

/**
 * Resolves any consecutive rows in a descending movement list that share the exact same
 * `(ingredient_id, created_at_iso)` using the mathematical ledger balance chain so tied
 * timestamps are never ordered arbitrarily by random UUID v4.
 */
function sortDescendingMovementsDeterministically(
  rows: readonly MovementJoinRow[],
): MovementJoinRow[] {
  if (rows.length <= 1) return [...rows];
  const result: MovementJoinRow[] = [];
  let i = 0;

  while (i < rows.length) {
    const start = i;
    const tsKey = rows[i].created_at_iso ?? toIso(rows[i].created_at) ?? '';
    let j = i + 1;
    while (
      j < rows.length &&
      (rows[j].created_at_iso ?? toIso(rows[j].created_at) ?? '') === tsKey
    ) {
      j += 1;
    }

    if (j - start === 1) {
      result.push(rows[start]);
    } else {
      const slice = rows.slice(start, j);
      const byIngredient = new Map<string, MovementJoinRow[]>();
      const ingredientOrder: string[] = [];
      for (const row of slice) {
        let grp = byIngredient.get(row.ingredient_id);
        if (!grp) {
          grp = [];
          byIngredient.set(row.ingredient_id, grp);
          ingredientOrder.push(row.ingredient_id);
        }
        grp.push(row);
      }
      for (const ingId of ingredientOrder) {
        const grp = byIngredient.get(ingId)!;
        if (grp.length <= 1) {
          result.push(...grp);
        } else {
          const nodes = grp.map((r) => ({
            id: r.id,
            onHandBefore: Number(r.on_hand_before),
            onHandAfter: Number(r.on_hand_after),
            reservedBefore: Number(r.reserved_before),
            reservedAfter: Number(r.reserved_after),
            ctid: r.row_ctid,
            raw: r,
          }));
          const chronological =
            orderSameTimestampMovementsChronologically(nodes);
          for (let k = chronological.length - 1; k >= 0; k--) {
            result.push(chronological[k].raw);
          }
        }
      }
    }
    i = j;
  }

  return result;
}

const STOCK_JOIN_SELECT_SQL = `
  SELECT
    i.id AS ingredient_id,
    i.code,
    i.name_ar,
    i.name_en,
    i.unit,
    i.unit_cost,
    i.storage_category,
    i.allergen_info,
    i.is_perishable,
    i.shelf_life_days,
    i.supplier_name,
    i.is_active,
    i.updated_at AS ing_updated_at,
    st.on_hand_qty,
    st.reserved_qty,
    st.available_qty,
    st.min_threshold,
    st.critical_threshold,
    st.target_par_level,
    st.stock_status,
    st.last_restocked_at,
    st.last_counted_at,
    st.updated_at AS stock_updated_at,
    COUNT(mii.id)::int AS used_in_recipes_count
  FROM public.ingredients i
  LEFT JOIN public.inventory_stock st ON st.ingredient_id = i.id
  LEFT JOIN public.menu_item_ingredients mii ON mii.ingredient_id = i.id
`;

const MOVEMENT_JOIN_SELECT_SQL = `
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
    tx.performed_by,
    u.full_name AS performed_by_name,
    tx.notes,
    tx.created_at,
    to_char(tx.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_iso,
    tx.ctid::text AS row_ctid
  FROM public.inventory_transactions tx
  JOIN public.ingredients i ON i.id = tx.ingredient_id
  LEFT JOIN public.users u ON u.id = tx.performed_by
`;

@Injectable()
export class PgInventoryRepository implements InventoryRepository {
  constructor(private readonly database: DatabaseService) {}

  private async fetchStockItemWithClient(
    client: QueryableClient,
    ingredientId: string,
  ): Promise<InventoryStockItemDto | null> {
    const res = await client.query<StockJoinRow>(
      `${STOCK_JOIN_SELECT_SQL} WHERE i.id = $1 GROUP BY i.id, st.ingredient_id LIMIT 1`,
      [ingredientId],
    );
    return res.rows[0] ? mapStockRow(res.rows[0]) : null;
  }

  private async fetchMovementByIdWithClient(
    client: QueryableClient,
    movementId: string,
  ): Promise<InventoryMovementDto> {
    const res = await client.query<MovementJoinRow>(
      `${MOVEMENT_JOIN_SELECT_SQL} WHERE tx.id = $1 LIMIT 1`,
      [movementId],
    );
    if (!res.rows[0]) {
      throw new Error('Failed to load newly inserted inventory transaction');
    }
    return mapMovementRow(res.rows[0]);
  }

  private async assertNotDuplicateIdempotency(
    client: pg.PoolClient,
    _ingredientId: string,
    idempotencyKey?: string,
  ): Promise<void> {
    const cleanedKey = sanitizeTagValue(idempotencyKey);
    if (!cleanedKey) return;

    const exactTag = `[IDEMPOTENCY:${cleanedKey}]`;

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `inv_idem:${cleanedKey}`,
    ]);

    const dup = await client.query<{ id: string }>(
      `
        SELECT id
          FROM public.inventory_transactions
         WHERE STRPOS(COALESCE(notes, ''), $1) > 0
         LIMIT 1
      `,
      [exactTag],
    );

    if ((dup.rowCount ?? 0) > 0) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'DUPLICATE_INVENTORY_TRANSACTION',
        existingTransactionId: dup.rows[0].id,
        message:
          'تم رفض العملية المكررة: سبق تسجيل هذه الحركة المخزنية بنفس مفتاح منع التكرار (Idempotency Key)',
      });
    }
  }

  private async fetchAllStockItems(filters?: {
    isActive?: boolean;
  }): Promise<InventoryStockItemDto[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (filters?.isActive !== undefined) {
      values.push(filters.isActive);
      conditions.push(`i.is_active = $${values.length}`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const allRes = await this.database.query<StockJoinRow>(
      `
        ${STOCK_JOIN_SELECT_SQL}
        ${whereSql}
        GROUP BY i.id, st.ingredient_id
        ORDER BY
          CASE COALESCE(st.stock_status, 'out_of_stock'::public.stock_level_status)
            WHEN 'out_of_stock' THEN 0
            WHEN 'critical' THEN 1
            WHEN 'low' THEN 2
            ELSE 3
          END ASC,
          i.name_ar ASC
      `,
      values,
    );
    return allRes.rows.map(mapStockRow);
  }

  async listStock(
    query: ListStockQueryDto,
  ): Promise<PaginatedResult<InventoryStockItemDto>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 15;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.isActive !== undefined) {
      values.push(query.isActive);
      conditions.push(`i.is_active = $${values.length}`);
    }
    if (query.supplierName && query.supplierName.trim() !== '') {
      values.push(`%${query.supplierName.trim()}%`);
      conditions.push(`COALESCE(i.supplier_name, '') ILIKE $${values.length}`);
    }
    if (query.stockStatus) {
      values.push(query.stockStatus);
      conditions.push(
        `COALESCE(st.stock_status, 'out_of_stock'::public.stock_level_status) = $${values.length}`,
      );
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(i.name_ar ILIKE $${values.length} OR COALESCE(i.name_en, '') ILIKE $${values.length} OR i.code ILIKE $${values.length})`,
      );
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const allRes = await this.database.query<StockJoinRow>(
      `
        ${STOCK_JOIN_SELECT_SQL}
        ${whereSql}
        GROUP BY i.id, st.ingredient_id
        ORDER BY
          CASE COALESCE(st.stock_status, 'out_of_stock'::public.stock_level_status)
            WHEN 'out_of_stock' THEN 0
            WHEN 'critical' THEN 1
            WHEN 'low' THEN 2
            ELSE 3
          END ASC,
          i.name_ar ASC
      `,
      values,
    );

    let mapped = allRes.rows.map(mapStockRow);
    if (query.expiringOnly) {
      mapped = mapped.filter(
        (item) =>
          item.shelfLifeState === 'expired' ||
          item.shelfLifeState === 'expiring_soon',
      );
    }

    const total = mapped.length;
    const offset = (page - 1) * pageSize;
    const pagedItems = mapped.slice(offset, offset + pageSize);

    return {
      items: pagedItems,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getStockDetail(
    ingredientId: string,
  ): Promise<IngredientStockDetailDto | null> {
    const stock = await this.fetchStockItemWithClient(
      this.database,
      ingredientId,
    );
    if (!stock) return null;

    const [movRes, depRes] = await Promise.all([
      this.database.query<MovementJoinRow>(
        `${MOVEMENT_JOIN_SELECT_SQL} WHERE tx.ingredient_id = $1 ORDER BY tx.created_at DESC, tx.ctid DESC LIMIT 25`,
        [ingredientId],
      ),
      this.database.query<{
        menu_item_id: string;
        sku: string;
        name_ar: string;
        is_available: boolean;
        quantity_required: string | number;
        waste_factor_pct: string | number;
        is_optional: boolean;
      }>(
        `
          SELECT
            mi.id AS menu_item_id,
            mi.sku,
            mi.name_ar,
            mi.is_available,
            mii.quantity_required,
            mii.waste_factor_pct,
            mii.is_optional
          FROM public.menu_item_ingredients mii
          JOIN public.menu_items mi ON mi.id = mii.menu_item_id
          WHERE mii.ingredient_id = $1
          ORDER BY mi.name_ar ASC
        `,
        [ingredientId],
      ),
    ]);

    const dependentMenuItems = depRes.rows.map((r) => {
      const qtyReq = Number(r.quantity_required);
      const waste = Number(r.waste_factor_pct ?? 0);
      const eff = computeEffectiveQuantity(qtyReq, waste);
      const portions =
        eff > 0 && stock.isActive && stock.availableQty > 0
          ? Math.floor(stock.availableQty / eff)
          : 0;
      return {
        menuItemId: r.menu_item_id,
        sku: r.sku,
        nameAr: r.name_ar,
        isAvailable: Boolean(r.is_available),
        quantityRequired: qtyReq,
        wasteFactorPct: waste,
        effectiveQuantityPerPortion: eff,
        isOptional: Boolean(r.is_optional),
        preparablePortionsFromThisIngredient: portions,
      };
    });

    return {
      stock,
      recentMovements: sortDescendingMovementsDeterministically(
        movRes.rows,
      ).map(mapMovementRow),
      dependentMenuItems,
    };
  }

  async executeAtomicStockMovement(
    params: ExecuteStockMovementParams,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    return this.database.withTransaction(async (client) => {
      await this.assertNotDuplicateIdempotency(
        client,
        params.ingredientId,
        params.idempotencyKey,
      );

      const ingRes = await client.query<{
        id: string;
        unit: MeasurementUnit;
        unit_cost: string | number;
        supplier_name: string | null;
      }>(
        `SELECT id, unit, unit_cost, supplier_name FROM public.ingredients WHERE id = $1 FOR UPDATE`,
        [params.ingredientId],
      );
      if (ingRes.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'INGREDIENT_NOT_FOUND',
          message: 'المكون المطلوب غير موجود في دليل المكونات',
        });
      }
      const ingredient = ingRes.rows[0];

      const converted = convertQuantityToIngredientUnit({
        quantity: params.quantity,
        fromUnit: params.unit ?? ingredient.unit,
        targetIngredientUnit: ingredient.unit,
        unitCostPerFromUnit: params.unitCostPerUnit,
      });

      await client.query(
        `INSERT INTO public.inventory_stock (ingredient_id) VALUES ($1) ON CONFLICT (ingredient_id) DO NOTHING`,
        [params.ingredientId],
      );

      const stockLock = await client.query<{
        on_hand_qty: string | number;
        reserved_qty: string | number;
      }>(
        `SELECT on_hand_qty, reserved_qty FROM public.inventory_stock WHERE ingredient_id = $1 FOR UPDATE`,
        [params.ingredientId],
      );
      const currentOnHand = Number(stockLock.rows[0].on_hand_qty ?? 0);
      const currentReserved = Number(stockLock.rows[0].reserved_qty ?? 0);

      const signedDelta =
        params.direction === 'in'
          ? converted.normalizedQuantity
          : -converted.normalizedQuantity;
      const newOnHand = roundTo3(currentOnHand + signedDelta);

      if (newOnHand < 0 || newOnHand < currentReserved) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'NEGATIVE_OR_INSUFFICIENT_STOCK_PREVENTED',
          currentOnHandQty: currentOnHand,
          currentReservedQty: currentReserved,
          currentAvailableQty: roundTo3(currentOnHand - currentReserved),
          requestedDelta: signedDelta,
          unit: ingredient.unit,
          message: `لا يمكن تنفيذ الحركة: الرصيد المتاح الحالي (${roundTo3(currentOnHand - currentReserved)} ${ingredient.unit}) غير كافٍ لتغطية الكمية المطلوبة (${converted.normalizedQuantity} ${ingredient.unit})`,
        });
      }

      const effectiveUnitCost =
        converted.normalizedUnitCost !== null
          ? converted.normalizedUnitCost
          : Number(ingredient.unit_cost ?? 0);

      // تحديث التكلفة المعيارية و/أو المورّد عند التوريد إن طُلب ذلك
      if (params.direction === 'in') {
        const shouldUpdateCost =
          params.updateStandardCost !== false &&
          converted.normalizedUnitCost !== null;
        const cleanSupplier = sanitizeTagValue(params.supplierName);

        if (shouldUpdateCost || cleanSupplier) {
          await client.query(
            `
              UPDATE public.ingredients
                 SET unit_cost = CASE WHEN $2::boolean THEN $3 ELSE unit_cost END,
                     supplier_name = COALESCE($4, supplier_name)
               WHERE id = $1
            `,
            [
              params.ingredientId,
              shouldUpdateCost,
              effectiveUnitCost,
              cleanSupplier,
            ],
          );
        }
      }

      const isReceiving =
        params.txType === 'restock' || params.txType === 'initial_stock';

      await client.query(
        `
          UPDATE public.inventory_stock
             SET on_hand_qty = $2,
                 last_restocked_at = CASE WHEN $3::boolean THEN clock_timestamp() ELSE last_restocked_at END,
                 updated_by = $4
           WHERE ingredient_id = $1
        `,
        [params.ingredientId, newOnHand, isReceiving, params.actorId],
      );

      const structuredNotes = buildStructuredTransactionNotes({
        subtype: params.operationalSubtype,
        idempotencyKey: params.idempotencyKey,
        supplierName: isReceiving
          ? (params.supplierName ?? ingredient.supplier_name)
          : params.supplierName,
        invoiceReference: params.invoiceReference,
        reason: params.reason,
      });

      const txInsert = await client.query<{ id: string }>(
        `
          INSERT INTO public.inventory_transactions (
            ingredient_id,
            transaction_type,
            quantity_delta,
            on_hand_before,
            on_hand_after,
            reserved_before,
            reserved_after,
            unit_cost_snapshot,
            performed_by,
            notes,
            created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, clock_timestamp())
          RETURNING id
        `,
        [
          params.ingredientId,
          params.txType,
          signedDelta,
          currentOnHand,
          newOnHand,
          currentReserved,
          currentReserved,
          effectiveUnitCost,
          params.actorId,
          structuredNotes,
        ],
      );

      await client.query(
        `SELECT public.sync_menu_availability_for_ingredients(ARRAY[$1]::uuid[])`,
        [params.ingredientId],
      );

      const [updatedStock, movement] = await Promise.all([
        this.fetchStockItemWithClient(client, params.ingredientId),
        this.fetchMovementByIdWithClient(client, txInsert.rows[0].id),
      ]);

      if (!updatedStock) {
        throw new Error('Stock item disappeared after atomic movement');
      }

      return { stock: updatedStock, movement };
    });
  }

  async reconcilePhysicalCountAtomic(
    params: ReconcilePhysicalCountParams,
  ): Promise<PhysicalCountReconciliationResultDto> {
    return this.database.withTransaction(async (client) => {
      await this.assertNotDuplicateIdempotency(
        client,
        params.ingredientId,
        params.idempotencyKey,
      );

      const ingRes = await client.query<{
        id: string;
        unit: MeasurementUnit;
        unit_cost: string | number;
      }>(
        `SELECT id, unit, unit_cost FROM public.ingredients WHERE id = $1 FOR UPDATE`,
        [params.ingredientId],
      );
      if (ingRes.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'INGREDIENT_NOT_FOUND',
          message: 'المكون المطلوب جرده غير موجود في دليل المكونات',
        });
      }
      const ingredient = ingRes.rows[0];
      const requestedUnit = params.unit ?? ingredient.unit;

      let normalizedCountedQty = 0;
      if (params.countedQty === 0) {
        // نتحقق من توافق عائلة الوحدة حتى لو كانت الكمية المجرودة صفراً
        convertQuantityToIngredientUnit({
          quantity: 1,
          fromUnit: requestedUnit,
          targetIngredientUnit: ingredient.unit,
        });
        normalizedCountedQty = 0;
      } else {
        normalizedCountedQty = convertQuantityToIngredientUnit({
          quantity: params.countedQty,
          fromUnit: requestedUnit,
          targetIngredientUnit: ingredient.unit,
        }).normalizedQuantity;
      }

      await client.query(
        `INSERT INTO public.inventory_stock (ingredient_id) VALUES ($1) ON CONFLICT (ingredient_id) DO NOTHING`,
        [params.ingredientId],
      );

      const stockLock = await client.query<{
        on_hand_qty: string | number;
        reserved_qty: string | number;
      }>(
        `SELECT on_hand_qty, reserved_qty FROM public.inventory_stock WHERE ingredient_id = $1 FOR UPDATE`,
        [params.ingredientId],
      );
      const previousOnHand = Number(stockLock.rows[0].on_hand_qty ?? 0);
      const currentReserved = Number(stockLock.rows[0].reserved_qty ?? 0);

      if (normalizedCountedQty < currentReserved) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'PHYSICAL_COUNT_BELOW_RESERVED',
          countedQty: normalizedCountedQty,
          reservedQty: currentReserved,
          message: `لا يمكن تسوية الجرد الفعلي إلى (${normalizedCountedQty} ${ingredient.unit}) لأنها أقل من الكمية المحجوزة لطلبات قائمة (${currentReserved} ${ingredient.unit})`,
        });
      }

      const varianceDelta = roundTo3(normalizedCountedQty - previousOnHand);
      let movement: InventoryMovementDto | null = null;

      await client.query(
        `
          UPDATE public.inventory_stock
             SET on_hand_qty = $2,
                 last_counted_at = clock_timestamp(),
                 updated_by = $3
           WHERE ingredient_id = $1
        `,
        [params.ingredientId, normalizedCountedQty, params.actorId],
      );

      if (varianceDelta !== 0) {
        const structuredNotes = buildStructuredTransactionNotes({
          subtype: 'physical_count',
          idempotencyKey: params.idempotencyKey,
          reason: `${params.reason.trim()} (الرصيد الدفتري: ${previousOnHand} -> الجرد الفعلي: ${normalizedCountedQty})`,
        });

        const txInsert = await client.query<{ id: string }>(
          `
            INSERT INTO public.inventory_transactions (
              ingredient_id,
              transaction_type,
              quantity_delta,
              on_hand_before,
              on_hand_after,
              reserved_before,
              reserved_after,
              unit_cost_snapshot,
              performed_by,
              notes,
              created_at
            ) VALUES ($1, 'adjustment', $2, $3, $4, $5, $6, $7, $8, $9, clock_timestamp())
            RETURNING id
          `,
          [
            params.ingredientId,
            varianceDelta,
            previousOnHand,
            normalizedCountedQty,
            currentReserved,
            currentReserved,
            Number(ingredient.unit_cost ?? 0),
            params.actorId,
            structuredNotes,
          ],
        );
        movement = await this.fetchMovementByIdWithClient(
          client,
          txInsert.rows[0].id,
        );
      }

      await client.query(
        `SELECT public.sync_menu_availability_for_ingredients(ARRAY[$1]::uuid[])`,
        [params.ingredientId],
      );

      const updatedStock = await this.fetchStockItemWithClient(
        client,
        params.ingredientId,
      );
      if (!updatedStock) {
        throw new Error('Stock item missing after physical count');
      }

      return {
        reconciled: true,
        ingredientId: params.ingredientId,
        previousOnHandQty: previousOnHand,
        countedQty: normalizedCountedQty,
        varianceDelta,
        stock: updatedStock,
        movement,
      };
    });
  }

  async updateThresholds(
    actorId: string,
    ingredientId: string,
    dto: UpdateThresholdsDto,
  ): Promise<InventoryStockItemDto> {
    return this.database.withTransaction(async (client) => {
      const ingCheck = await client.query<{ id: string }>(
        `SELECT id FROM public.ingredients WHERE id = $1 FOR UPDATE`,
        [ingredientId],
      );
      if (ingCheck.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'INGREDIENT_NOT_FOUND',
          message: 'المكون المطلوب غير موجود في الدليل',
        });
      }

      await client.query(
        `
          INSERT INTO public.inventory_stock (
            ingredient_id,
            min_threshold,
            critical_threshold,
            target_par_level,
            updated_by
          ) VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (ingredient_id) DO UPDATE
             SET min_threshold = EXCLUDED.min_threshold,
                 critical_threshold = EXCLUDED.critical_threshold,
                 target_par_level = EXCLUDED.target_par_level,
                 updated_by = EXCLUDED.updated_by
        `,
        [
          ingredientId,
          dto.minThreshold,
          dto.criticalThreshold,
          dto.targetParLevel,
          actorId,
        ],
      );

      const updated = await this.fetchStockItemWithClient(client, ingredientId);
      if (!updated) throw new Error('Failed to load updated thresholds');
      return updated;
    });
  }

  async listMovements(
    query: ListMovementsQueryDto,
  ): Promise<PaginatedResult<InventoryMovementDto>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.ingredientId) {
      values.push(query.ingredientId);
      conditions.push(`tx.ingredient_id = $${values.length}`);
    }
    if (query.transactionType) {
      values.push(query.transactionType);
      conditions.push(`tx.transaction_type = $${values.length}`);
    }
    if (query.operationalSubtype) {
      values.push(`[SUBTYPE:${query.operationalSubtype}]`);
      const tagParamIdx = values.length;
      if (query.operationalSubtype === 'order_lifecycle') {
        conditions.push(
          `(STRPOS(COALESCE(tx.notes, ''), $${tagParamIdx}) > 0 OR tx.transaction_type IN ('reservation', 'consumption', 'release'))`,
        );
      } else if (
        query.operationalSubtype === 'restock' ||
        query.operationalSubtype === 'initial_stock' ||
        query.operationalSubtype === 'waste'
      ) {
        values.push(query.operationalSubtype);
        const fallbackTypeIdx = values.length;
        conditions.push(
          `(STRPOS(COALESCE(tx.notes, ''), $${tagParamIdx}) > 0 OR (STRPOS(COALESCE(tx.notes, ''), '[SUBTYPE:') = 0 AND tx.transaction_type = $${fallbackTypeIdx}))`,
        );
      } else {
        conditions.push(
          `STRPOS(COALESCE(tx.notes, ''), $${tagParamIdx}) > 0`,
        );
      }
    }
    if (query.supplierName && query.supplierName.trim() !== '') {
      values.push(`%${query.supplierName.trim()}%`);
      conditions.push(
        `(COALESCE(tx.notes, '') ILIKE $${values.length} OR COALESCE(i.supplier_name, '') ILIKE $${values.length})`,
      );
    }
    if (query.fromDate) {
      values.push(`${query.fromDate}T00:00:00.000000Z`);
      conditions.push(`tx.created_at >= $${values.length}::timestamptz`);
    }
    if (query.toDate) {
      values.push(`${nextUtcDateString(query.toDate)}T00:00:00.000000Z`);
      conditions.push(`tx.created_at < $${values.length}::timestamptz`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.database.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM public.inventory_transactions tx JOIN public.ingredients i ON i.id = tx.ingredient_id ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const pagedValues = [...values, pageSize, offset];
    const rowsRes = await this.database.query<MovementJoinRow>(
      `
        ${MOVEMENT_JOIN_SELECT_SQL}
        ${whereSql}
        ORDER BY tx.created_at DESC, tx.ctid DESC
        LIMIT $${pagedValues.length - 1} OFFSET $${pagedValues.length}
      `,
      pagedValues,
    );

    return {
      items: sortDescendingMovementsDeterministically(rowsRes.rows).map(
        mapMovementRow,
      ),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getHistoricalBalances(
    query: HistoricalBalancesQueryDto,
  ): Promise<HistoricalInventoryBalancesDto> {
    const boundary = normalizeAsOfBoundary(query.asOf);
    const beforeOp = boundary.isExclusiveUpperBound ? '<' : '<=';
    const afterOp = boundary.isExclusiveUpperBound ? '>=' : '>';

    const conditions: string[] = [];
    const values: unknown[] = [];

    let cutoffCteSql: string;
    if (boundary.useServerNow) {
      cutoffCteSql = `
        WITH cutoff AS (
          SELECT
            clock_timestamp() AS ts,
            to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts_iso
        )
      `;
    } else {
      values.push(boundary.sqlBoundaryIso);
      cutoffCteSql = `
        WITH cutoff AS (
          SELECT
            $1::timestamptz AS ts,
            to_char($1::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts_iso
        )
      `;
    }

    if (query.ingredientId) {
      values.push(query.ingredientId);
      conditions.push(`i.id = $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(i.name_ar ILIKE $${values.length} OR COALESCE(i.name_en, '') ILIKE $${values.length} OR i.code ILIKE $${values.length})`,
      );
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    interface RawTiedTxJson {
      id: string;
      on_hand_before: number;
      on_hand_after: number;
      reserved_before: number;
      reserved_after: number;
      unit_cost_snapshot: number | null;
      created_at_iso: string;
      ctid: string;
    }

    const res = await this.database.query<{
      cutoff_ts_iso: string;
      ingredient_id: string;
      code: string;
      name_ar: string;
      unit: MeasurementUnit;
      unit_cost: string | number;
      is_active: boolean;
      created_after_cutoff: boolean;
      current_on_hand: string | number | null;
      current_reserved: string | number | null;
      before_tied_rows: RawTiedTxJson[] | null;
      before_anchor_on_hand: string | number | null;
      before_anchor_reserved: string | number | null;
      after_tied_rows: RawTiedTxJson[] | null;
    }>(
      `
        ${cutoffCteSql}
        SELECT
          c.ts_iso AS cutoff_ts_iso,
          i.id AS ingredient_id,
          i.code,
          i.name_ar,
          i.unit,
          i.unit_cost,
          i.is_active,
          (i.created_at ${afterOp} c.ts) AS created_after_cutoff,
          st.on_hand_qty AS current_on_hand,
          st.reserved_qty AS current_reserved,
          before_grp.rows_json AS before_tied_rows,
          before_anchor.on_hand_after AS before_anchor_on_hand,
          before_anchor.reserved_after AS before_anchor_reserved,
          after_grp.rows_json AS after_tied_rows
        FROM cutoff c
        CROSS JOIN public.ingredients i
        LEFT JOIN public.inventory_stock st ON st.ingredient_id = i.id
        LEFT JOIN LATERAL (
          SELECT MAX(t.created_at) AS max_ts
          FROM public.inventory_transactions t
          WHERE t.ingredient_id = i.id
            AND t.created_at ${beforeOp} c.ts
        ) before_max ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', t.id,
              'on_hand_before', t.on_hand_before,
              'on_hand_after', t.on_hand_after,
              'reserved_before', t.reserved_before,
              'reserved_after', t.reserved_after,
              'unit_cost_snapshot', t.unit_cost_snapshot,
              'created_at_iso', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
              'ctid', t.ctid::text
            )
            ORDER BY t.ctid ASC
          ) AS rows_json
          FROM public.inventory_transactions t
          WHERE before_max.max_ts IS NOT NULL
            AND t.ingredient_id = i.id
            AND t.created_at = before_max.max_ts
        ) before_grp ON true
        LEFT JOIN LATERAL (
          SELECT t.on_hand_after, t.reserved_after
          FROM public.inventory_transactions t
          WHERE before_max.max_ts IS NOT NULL
            AND t.ingredient_id = i.id
            AND t.created_at < before_max.max_ts
          ORDER BY t.created_at DESC, t.ctid DESC
          LIMIT 1
        ) before_anchor ON true
        LEFT JOIN LATERAL (
          SELECT MIN(t.created_at) AS min_ts
          FROM public.inventory_transactions t
          WHERE t.ingredient_id = i.id
            AND t.created_at ${afterOp} c.ts
        ) after_min ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', t.id,
              'on_hand_before', t.on_hand_before,
              'on_hand_after', t.on_hand_after,
              'reserved_before', t.reserved_before,
              'reserved_after', t.reserved_after,
              'unit_cost_snapshot', t.unit_cost_snapshot,
              'created_at_iso', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
              'ctid', t.ctid::text
            )
            ORDER BY t.ctid ASC
          ) AS rows_json
          FROM public.inventory_transactions t
          WHERE after_min.min_ts IS NOT NULL
            AND t.ingredient_id = i.id
            AND t.created_at = after_min.min_ts
        ) after_grp ON true
        ${whereSql}
        ORDER BY i.name_ar ASC
      `,
      values,
    );

    const toChainNodes = (
      rawRows: RawTiedTxJson[],
    ): Array<LedgerChainNode & { raw: RawTiedTxJson }> =>
      rawRows.map((x) => ({
        id: x.id,
        onHandBefore: Number(x.on_hand_before),
        onHandAfter: Number(x.on_hand_after),
        reservedBefore: Number(x.reserved_before),
        reservedAfter: Number(x.reserved_after),
        ctid: x.ctid,
        raw: x,
      }));

    let totalOnHandValuation = 0;
    let totalAvailableValuation = 0;

    const resolvedAsOfTimestamp = boundary.useServerNow
      ? (res.rows[0]?.cutoff_ts_iso ?? boundary.displayAsOfIso)
      : boundary.displayAsOfIso;

    const items: HistoricalInventoryBalanceItemDto[] = res.rows.map((r) => {
      let onHand = 0;
      let reserved = 0;
      let cost = Number(r.unit_cost ?? 0);
      let lastMovementAtOrBefore: string | null = null;
      let source: HistoricalInventoryBalanceItemDto['reconstructionSource'] =
        'not_yet_created';

      if (r.before_tied_rows && r.before_tied_rows.length > 0) {
        const anchor =
          r.before_anchor_on_hand !== null
            ? {
                onHand: Number(r.before_anchor_on_hand),
                reserved: Number(r.before_anchor_reserved ?? 0),
              }
            : null;
        const ordered = orderSameTimestampMovementsChronologically(
          toChainNodes(r.before_tied_rows),
          anchor,
        );
        const lastTx = ordered[ordered.length - 1].raw;
        onHand = Number(lastTx.on_hand_after ?? 0);
        reserved = Number(lastTx.reserved_after ?? 0);
        if (lastTx.unit_cost_snapshot !== null) {
          cost = Number(lastTx.unit_cost_snapshot);
        }
        lastMovementAtOrBefore = lastTx.created_at_iso;
        source = 'ledger_at_or_before';
      } else if (r.created_after_cutoff) {
        onHand = 0;
        reserved = 0;
        source = 'not_yet_created';
      } else if (r.after_tied_rows && r.after_tied_rows.length > 0) {
        const ordered = orderSameTimestampMovementsChronologically(
          toChainNodes(r.after_tied_rows),
        );
        const firstSubsequentTx = ordered[0].raw;
        onHand = Number(firstSubsequentTx.on_hand_before ?? 0);
        reserved = Number(firstSubsequentTx.reserved_before ?? 0);
        if (firstSubsequentTx.unit_cost_snapshot !== null) {
          cost = Number(firstSubsequentTx.unit_cost_snapshot);
        }
        source = 'ledger_before_first_subsequent';
      } else {
        onHand = Number(r.current_on_hand ?? 0);
        reserved = Number(r.current_reserved ?? 0);
        source = 'current_baseline';
      }

      const available = roundTo3(Math.max(0, onHand - reserved));
      const valuation = roundTo2(onHand * cost);
      totalOnHandValuation += valuation;
      totalAvailableValuation += available * cost;

      return {
        ingredientId: r.ingredient_id,
        code: r.code,
        nameAr: r.name_ar,
        unit: r.unit,
        unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[r.unit],
        isActive: Boolean(r.is_active),
        onHandQtyAtTimestamp: roundTo3(onHand),
        reservedQtyAtTimestamp: roundTo3(reserved),
        availableQtyAtTimestamp: available,
        unitCostSnapshot: roundTo2(cost),
        valuationAtTimestamp: valuation,
        lastMovementAtOrBefore,
        reconstructionSource: source,
      };
    });

    return {
      asOfTimestamp: resolvedAsOfTimestamp,
      totalIngredients: items.length,
      totalOnHandValuation: roundTo2(totalOnHandValuation),
      totalAvailableValuation: roundTo2(totalAvailableValuation),
      items,
    };
  }

  async listActiveAlerts(): Promise<InventoryAlertItemDto[]> {
    const [activeItems, ackRes] = await Promise.all([
      this.fetchAllStockItems({ isActive: true }),
      this.database.query<{
        related_entity_id: string;
        read_at: Date | string | null;
        created_at: Date | string;
        payload: { acknowledgedByName?: string } | null;
      }>(`
        SELECT DISTINCT ON (related_entity_id)
          related_entity_id,
          read_at,
          created_at,
          payload
        FROM public.notifications
        WHERE related_entity_type = 'ingredient'
          AND is_read = true
          AND type IN ('low_stock_alert', 'stockout_alert')
        ORDER BY related_entity_id, COALESCE(read_at, created_at) DESC
      `),
    ]);

    const latestAckByIngredient = new Map<
      string,
      { at: string; by: string | null }
    >();
    for (const r of ackRes.rows) {
      if (r.related_entity_id) {
        latestAckByIngredient.set(r.related_entity_id, {
          at:
            toIso(r.read_at) ??
            toIso(r.created_at) ??
            new Date().toISOString(),
          by: r.payload?.acknowledgedByName ?? null,
        });
      }
    }

    const alerts: InventoryAlertItemDto[] = [];

    for (const item of activeItems) {
      const ack = latestAckByIngredient.get(item.ingredientId) ?? null;

      if (item.stockStatus === 'out_of_stock') {
        alerts.push({
          alertKey: `stockout:${item.ingredientId}`,
          ingredientId: item.ingredientId,
          ingredientCode: item.code,
          ingredientNameAr: item.nameAr,
          unit: item.unit,
          unitLabelAr: item.unitLabelAr,
          alertType: 'out_of_stock',
          severity: 'critical',
          titleAr: `نفاد كامل للمخزون: ${item.nameAr}`,
          detailAr: `الرصيد المتاح حالياً (0 ${item.unit}) — الحد الأدنى المطلوب (${item.minThreshold} ${item.unit}).`,
          availableQty: item.availableQty,
          minThreshold: item.minThreshold,
          criticalThreshold: item.criticalThreshold,
          targetParLevel: item.targetParLevel,
          estimatedExpiryDate: item.estimatedExpiryDate,
          acknowledgedAt: ack?.at ?? null,
          acknowledgedByName: ack?.by ?? null,
        });
      } else if (item.stockStatus === 'critical') {
        alerts.push({
          alertKey: `critical:${item.ingredientId}`,
          ingredientId: item.ingredientId,
          ingredientCode: item.code,
          ingredientNameAr: item.nameAr,
          unit: item.unit,
          unitLabelAr: item.unitLabelAr,
          alertType: 'critical_stock',
          severity: 'critical',
          titleAr: `رصيد حرج: ${item.nameAr}`,
          detailAr: `الرصيد المتاح (${item.availableQty} ${item.unit}) وصل أو هبط دون الحد الحرج (${item.criticalThreshold} ${item.unit}).`,
          availableQty: item.availableQty,
          minThreshold: item.minThreshold,
          criticalThreshold: item.criticalThreshold,
          targetParLevel: item.targetParLevel,
          estimatedExpiryDate: item.estimatedExpiryDate,
          acknowledgedAt: ack?.at ?? null,
          acknowledgedByName: ack?.by ?? null,
        });
      } else if (item.stockStatus === 'low') {
        alerts.push({
          alertKey: `low:${item.ingredientId}`,
          ingredientId: item.ingredientId,
          ingredientCode: item.code,
          ingredientNameAr: item.nameAr,
          unit: item.unit,
          unitLabelAr: item.unitLabelAr,
          alertType: 'low_stock',
          severity: 'warning',
          titleAr: `مخزون منخفض: ${item.nameAr}`,
          detailAr: `الرصيد المتاح (${item.availableQty} ${item.unit}) أقل من الحد الأدنى (${item.minThreshold} ${item.unit}).`,
          availableQty: item.availableQty,
          minThreshold: item.minThreshold,
          criticalThreshold: item.criticalThreshold,
          targetParLevel: item.targetParLevel,
          estimatedExpiryDate: item.estimatedExpiryDate,
          acknowledgedAt: ack?.at ?? null,
          acknowledgedByName: ack?.by ?? null,
        });
      }

      if (item.shelfLifeState === 'expired') {
        alerts.push({
          alertKey: `expired:${item.ingredientId}`,
          ingredientId: item.ingredientId,
          ingredientCode: item.code,
          ingredientNameAr: item.nameAr,
          unit: item.unit,
          unitLabelAr: item.unitLabelAr,
          alertType: 'shelf_life_expired',
          severity: 'critical',
          titleAr: `تجاوز مدة الصلاحية التقديرية: ${item.nameAr}`,
          detailAr: `انقضت مدة الصلاحية التقديرية (${item.shelfLifeDays} يوم من آخر توريد) لكمية قائمة (${item.onHandQty} ${item.unit})؛ يُوصى بالفحص الفوري وتسجيل إتلاف إن لزم.`,
          availableQty: item.availableQty,
          minThreshold: item.minThreshold,
          criticalThreshold: item.criticalThreshold,
          targetParLevel: item.targetParLevel,
          estimatedExpiryDate: item.estimatedExpiryDate,
          acknowledgedAt: ack?.at ?? null,
          acknowledgedByName: ack?.by ?? null,
        });
      } else if (item.shelfLifeState === 'expiring_soon') {
        alerts.push({
          alertKey: `expiring:${item.ingredientId}`,
          ingredientId: item.ingredientId,
          ingredientCode: item.code,
          ingredientNameAr: item.nameAr,
          unit: item.unit,
          unitLabelAr: item.unitLabelAr,
          alertType: 'shelf_life_expiring_soon',
          severity: 'warning',
          titleAr: `قرب انتهاء الصلاحية التقديرية: ${item.nameAr}`,
          detailAr: `يتبقى حوالي (${item.daysUntilEstimatedExpiry} يوم) على نهاية الصلاحية التقديرية لآخر توريد.`,
          availableQty: item.availableQty,
          minThreshold: item.minThreshold,
          criticalThreshold: item.criticalThreshold,
          targetParLevel: item.targetParLevel,
          estimatedExpiryDate: item.estimatedExpiryDate,
          acknowledgedAt: ack?.at ?? null,
          acknowledgedByName: ack?.by ?? null,
        });
      }
    }

    return alerts;
  }

  async listAlertHistory(): Promise<InventoryAlertHistoryItemDto[]> {
    const res = await this.database.query<{
      id: string;
      related_entity_id: string | null;
      ingredient_name_ar: string | null;
      type: 'low_stock_alert' | 'stockout_alert' | 'kitchen_alert';
      title_ar: string;
      message_ar: string;
      payload: {
        source?: 'kitchen_shortage_report' | 'threshold_acknowledgment';
        actorName?: string;
        acknowledgedByName?: string;
      } | null;
      is_read: boolean;
      read_at: Date | string | null;
      created_at: Date | string;
    }>(`
      SELECT
        n.id,
        n.related_entity_id,
        i.name_ar AS ingredient_name_ar,
        n.type,
        n.title_ar,
        n.message_ar,
        n.payload,
        n.is_read,
        n.read_at,
        n.created_at
      FROM public.notifications n
      LEFT JOIN public.ingredients i ON i.id = n.related_entity_id
      WHERE n.type IN ('low_stock_alert', 'stockout_alert', 'kitchen_alert')
        AND (n.related_entity_type = 'ingredient' OR n.type IN ('low_stock_alert', 'stockout_alert'))
      ORDER BY n.created_at DESC
      LIMIT 60
    `);

    return res.rows.map((r) => ({
      notificationId: r.id,
      ingredientId: r.related_entity_id,
      ingredientNameAr: r.ingredient_name_ar,
      type: r.type,
      titleAr: r.title_ar,
      messageAr: r.message_ar,
      source: r.payload?.source ?? 'system',
      reportedOrActedByName:
        r.payload?.acknowledgedByName ?? r.payload?.actorName ?? null,
      isAcknowledged: Boolean(r.is_read),
      acknowledgedAt: toIso(r.read_at),
      createdAt: toIso(r.created_at) ?? new Date().toISOString(),
    }));
  }

  async acknowledgeIngredientAlert(
    actorId: string,
    actorName: string,
    ingredientId: string,
    dto: AcknowledgeAlertDto,
  ): Promise<InventoryAlertHistoryItemDto> {
    const stock = await this.fetchStockItemWithClient(
      this.database,
      ingredientId,
    );
    if (!stock) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INGREDIENT_NOT_FOUND',
        message: 'المكون المطلوب تأكيد تنبيهه غير موجود',
      });
    }

    const notifType =
      stock.stockStatus === 'out_of_stock'
        ? 'stockout_alert'
        : 'low_stock_alert';
    const noteSuffix =
      dto.actionNote && dto.actionNote.trim() !== ''
        ? ` — ملاحظة المعالجة: ${dto.actionNote.trim()}`
        : '';
    const titleAr = `تأكيد استلام تنبيه مخزون: ${stock.nameAr}`;
    const messageAr = `تم الاطلاع على حالة المخزون (${stock.stockStatusLabelAr} — المتاح ${stock.availableQty} ${stock.unit}) بواسطة ${actorName}${noteSuffix}`;

    return this.database.withTransaction(async (client) => {
      // نحدّث أي بلاغات مفتوحة لنفس المكون كمقروءة/مستلمة
      await client.query(
        `
          UPDATE public.notifications
             SET is_read = true,
                 read_at = COALESCE(read_at, clock_timestamp())
           WHERE related_entity_type = 'ingredient'
             AND related_entity_id = $1
             AND is_read = false
        `,
        [ingredientId],
      );

      const inserted = await client.query<{
        id: string;
        read_at: Date | string;
        created_at: Date | string;
      }>(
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
            $2,
            'in_app',
            $3,
            $4,
            '/inventory/alerts',
            'ingredient',
            $5,
            $6::jsonb,
            'sent',
            true,
            clock_timestamp(),
            clock_timestamp()
          )
          RETURNING id, read_at, created_at
        `,
        [
          actorId,
          notifType,
          titleAr,
          messageAr,
          ingredientId,
          JSON.stringify({
            source: 'threshold_acknowledgment',
            acknowledgedByName: actorName,
            actionNote: dto.actionNote ?? null,
          }),
        ],
      );

      const row = inserted.rows[0];
      return {
        notificationId: row.id,
        ingredientId,
        ingredientNameAr: stock.nameAr,
        type: notifType,
        titleAr,
        messageAr,
        source: 'threshold_acknowledgment',
        reportedOrActedByName: actorName,
        isAcknowledged: true,
        acknowledgedAt: toIso(row.read_at),
        createdAt: toIso(row.created_at) ?? new Date().toISOString(),
      };
    });
  }

  async createKitchenShortageReport(
    actorId: string,
    actorName: string,
    dto: KitchenShortageReportDto,
  ): Promise<InventoryAlertHistoryItemDto> {
    const stock = await this.fetchStockItemWithClient(
      this.database,
      dto.ingredientId,
    );
    if (!stock) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INGREDIENT_NOT_FOUND',
        message: 'المكون المبلّغ عن نقصه غير موجود في الدليل',
      });
    }

    const notifType =
      dto.urgency === 'out_of_stock' ? 'stockout_alert' : 'low_stock_alert';
    const stationText =
      dto.station && dto.station.trim() !== '' ? ` (${dto.station.trim()})` : '';
    const titleAr = `بلاغ نقص تشغيلي من المطبخ${stationText}: ${stock.nameAr}`;
    const messageAr = `${dto.notes.trim()} — أُرسل بواسطة ${actorName}`;

    const isOutOfStock = dto.urgency === 'out_of_stock';
    const shouldDisableLinkedItems =
      isOutOfStock &&
      (dto.disableLinkedItems === true ||
        (dto.disableLinkedItems !== false && stock.availableQty <= 0));

    return this.database.withTransaction(async (client) => {
      let disabledMenuItems: { id: string; nameAr: string }[] = [];

      if (shouldDisableLinkedItems) {
        const disabledRes = await client.query<{ id: string; name_ar: string }>(
          `
            UPDATE public.menu_items mi
               SET is_available = false,
                   auto_disabled_reason = $2
             WHERE mi.is_available = true
               AND mi.id IN (
                 SELECT DISTINCT mii.menu_item_id
                   FROM public.menu_item_ingredients mii
                  WHERE mii.ingredient_id = $1
                    AND mii.is_optional = false
               )
             RETURNING mi.id, mi.name_ar
          `,
          [
            dto.ingredientId,
            `إيقاف تلقائي من المطبخ بسبب نفاد المكون "${stock.nameAr}" (${dto.notes.trim().slice(0, 140)})`,
          ],
        );
        disabledMenuItems = disabledRes.rows.map((r) => ({
          id: r.id,
          nameAr: r.name_ar,
        }));
      }

      const recipientsRes = await client.query<{ id: string }>(
        `
          SELECT id
            FROM public.users
           WHERE role IN ('inventory_officer', 'manager', 'owner')
             AND account_status = 'active'
           ORDER BY created_at ASC
           LIMIT 10
        `,
      );

      const recipientIds =
        recipientsRes.rows.length > 0
          ? recipientsRes.rows.map((r) => r.id)
          : [actorId];

      let primaryInserted: { id: string; created_at: Date | string } | null =
        null;

      for (const userId of recipientIds) {
        const ins = await client.query<{
          id: string;
          created_at: Date | string;
        }>(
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
              '/inventory/alerts',
              'ingredient',
              $5,
              $6::jsonb,
              'sent',
              false,
              clock_timestamp()
            )
            RETURNING id, created_at
          `,
          [
            userId,
            notifType,
            titleAr,
            disabledMenuItems.length > 0
              ? `${messageAr} — تم إيقاف ${disabledMenuItems.length} صنف مرتبط مؤقتاً`
              : messageAr,
            dto.ingredientId,
            JSON.stringify({
              source: 'kitchen_shortage_report',
              actorId,
              actorName,
              station: dto.station ?? null,
              urgency: dto.urgency ?? 'low_stock',
              disabledMenuItems,
            }),
          ],
        );
        if (!primaryInserted) {
          primaryInserted = ins.rows[0];
        }
      }

      return {
        notificationId: primaryInserted!.id,
        ingredientId: dto.ingredientId,
        ingredientNameAr: stock.nameAr,
        type: notifType,
        titleAr,
        messageAr:
          disabledMenuItems.length > 0
            ? `${messageAr} — تم إيقاف ${disabledMenuItems.length} صنف مرتبط مؤقتاً`
            : messageAr,
        source: 'kitchen_shortage_report',
        reportedOrActedByName: actorName,
        isAcknowledged: false,
        acknowledgedAt: null,
        createdAt: toIso(primaryInserted!.created_at) ?? new Date().toISOString(),
        disabledMenuItems,
      };
    });
  }

  async listSuppliers(): Promise<SupplierSummaryDto[]> {
    const [allStockItems, rxRes, wasteRes] = await Promise.all([
      this.fetchAllStockItems(),
      this.database.query<{
        ingredient_id: string;
        quantity_delta: string | number;
        unit_cost_snapshot: string | number | null;
        notes: string | null;
        created_at: Date | string;
        ing_supplier: string | null;
      }>(`
        SELECT
          tx.ingredient_id,
          tx.quantity_delta,
          tx.unit_cost_snapshot,
          tx.notes,
          tx.created_at,
          i.supplier_name AS ing_supplier
        FROM public.inventory_transactions tx
        JOIN public.ingredients i ON i.id = tx.ingredient_id
        WHERE tx.transaction_type IN ('restock', 'initial_stock')
        ORDER BY tx.created_at DESC
      `),
      this.database.query<{
        ingredient_id: string;
        waste_count: number;
      }>(`
        SELECT
          ingredient_id,
          COUNT(*)::int AS waste_count
        FROM public.inventory_transactions
        WHERE transaction_type = 'waste'
          AND created_at >= now() - interval '90 days'
        GROUP BY ingredient_id
      `),
    ]);

    const wasteByIngredient = new Map<string, number>();
    for (const w of wasteRes.rows) {
      wasteByIngredient.set(w.ingredient_id, Number(w.waste_count ?? 0));
    }

    const suppliersMap = new Map<string, SupplierSummaryDto>();

    const emptyEval = (): SupplierEvaluationMetricsDto => ({
      score: 0,
      ratingLabelAr: 'مورّد مسجّل دون توريدات بعد',
      averageDeliveryValue: 0,
      healthyStockRatioPct: 100,
      lowOrOutIngredientsCount: 0,
      wasteEventsCountOnSuppliedItems: 0,
      daysSinceLastDelivery: null,
      evaluationNoteAr:
        'تقييم حتمي مبني على سجل التوريدات وحالة توفر المكونات وحوادث الهدر/التلف خلال آخر 90 يوماً.',
    });

    const ensureSupplier = (name: string): SupplierSummaryDto => {
      let entry = suppliersMap.get(name);
      if (!entry) {
        entry = {
          supplierName: name,
          ingredientsCount: 0,
          activeIngredientsCount: 0,
          totalReceivedTransactions: 0,
          totalReceivedValuation: 0,
          lastDeliveryAt: null,
          evaluation: emptyEval(),
          ingredients: [],
        };
        suppliersMap.set(name, entry);
      }
      return entry;
    };

    for (const item of allStockItems) {
      if (!item.supplierName || item.supplierName.trim() === '') continue;
      const entry = ensureSupplier(item.supplierName.trim());
      entry.ingredientsCount += 1;
      if (item.isActive) entry.activeIngredientsCount += 1;
      entry.ingredients.push({
        ingredientId: item.ingredientId,
        code: item.code,
        nameAr: item.nameAr,
        unit: item.unit,
        unitCost: item.unitCost ?? 0,
        availableQty: item.availableQty,
        stockStatus: item.stockStatus,
      });
    }

    for (const rx of rxRes.rows) {
      const parsed = parseStructuredTransactionNotes(rx.notes, 'restock');
      const supName = (parsed.supplierName ?? rx.ing_supplier ?? '').trim();
      if (!supName) continue;
      const entry = ensureSupplier(supName);
      entry.totalReceivedTransactions += 1;
      const qty = Math.abs(Number(rx.quantity_delta ?? 0));
      const cost = Number(rx.unit_cost_snapshot ?? 0);
      entry.totalReceivedValuation = roundTo2(
        entry.totalReceivedValuation + qty * cost,
      );
      const iso = toIso(rx.created_at);
      if (iso && (!entry.lastDeliveryAt || iso > entry.lastDeliveryAt)) {
        entry.lastDeliveryAt = iso;
      }
    }

    const nowMs = Date.now();
    for (const entry of suppliersMap.values()) {
      const lowOrOutCount = entry.ingredients.filter(
        (ing) => ing.stockStatus !== 'normal',
      ).length;
      const healthyCount = entry.ingredients.length - lowOrOutCount;
      const healthyStockRatioPct =
        entry.ingredients.length > 0
          ? roundTo2((healthyCount / entry.ingredients.length) * 100)
          : 100;
      const wasteEventsCount = entry.ingredients.reduce(
        (acc, ing) => acc + (wasteByIngredient.get(ing.ingredientId) ?? 0),
        0,
      );
      const averageDeliveryValue =
        entry.totalReceivedTransactions > 0
          ? roundTo2(
              entry.totalReceivedValuation / entry.totalReceivedTransactions,
            )
          : 0;
      const daysSinceLastDelivery = entry.lastDeliveryAt
        ? Math.max(
            0,
            Math.floor((nowMs - Date.parse(entry.lastDeliveryAt)) / 86_400_000),
          )
        : null;

      if (entry.totalReceivedTransactions === 0) {
        entry.evaluation = {
          score: 0,
          ratingLabelAr: 'مورّد مسجّل دون توريدات بعد',
          averageDeliveryValue: 0,
          healthyStockRatioPct,
          lowOrOutIngredientsCount: lowOrOutCount,
          wasteEventsCountOnSuppliedItems: wasteEventsCount,
          daysSinceLastDelivery: null,
          evaluationNoteAr:
            'لم تُسجّل عمليات توريد فعلية من هذا المورّد بعد لاحتساب مؤشر الأداء.',
        };
      } else {
        const stockPenalty = (100 - healthyStockRatioPct) * 0.35;
        const wastePenalty = Math.min(25, wasteEventsCount * 5);
        const recencyPenalty =
          daysSinceLastDelivery !== null && daysSinceLastDelivery > 30
            ? Math.min(15, Math.floor((daysSinceLastDelivery - 30) / 10) * 5)
            : 0;
        const rawScore = Math.max(
          0,
          Math.min(
            100,
            Math.round(100 - stockPenalty - wastePenalty - recencyPenalty),
          ),
        );
        const ratingLabelAr =
          rawScore >= 85
            ? 'ممتاز'
            : rawScore >= 70
              ? 'جيد جداً'
              : rawScore >= 50
                ? 'مقبول — يحتاج متابعة'
                : 'يستوجب مراجعة فورية';

        entry.evaluation = {
          score: rawScore,
          ratingLabelAr,
          averageDeliveryValue,
          healthyStockRatioPct,
          lowOrOutIngredientsCount: lowOrOutCount,
          wasteEventsCountOnSuppliedItems: wasteEventsCount,
          daysSinceLastDelivery,
          evaluationNoteAr: `مؤشر حتمي مبني على (${entry.totalReceivedTransactions}) توريد، نسبة توفر مكوناته (${healthyStockRatioPct}%)، وحوادث التلف/الهدر خلال 90 يوماً (${wasteEventsCount}).`,
        };
      }
    }

    return [...suppliersMap.values()].sort((a, b) =>
      a.supplierName.localeCompare(b.supplierName, 'ar'),
    );
  }

  async getSupplierDetail(
    supplierName: string,
  ): Promise<SupplierDetailDto | null> {
    const targetName = supplierName.trim();
    if (!targetName) return null;

    const allSuppliers = await this.listSuppliers();
    const summary = allSuppliers.find(
      (s) => s.supplierName.toLowerCase() === targetName.toLowerCase(),
    );
    if (!summary) return null;

    const ingredientIds = summary.ingredients.map((i) => i.ingredientId);
    const [deliveriesRes, suggestions] = await Promise.all([
      this.database.query<MovementJoinRow>(
        `
          ${MOVEMENT_JOIN_SELECT_SQL}
          WHERE tx.transaction_type IN ('restock', 'initial_stock')
            AND (
              STRPOS(COALESCE(tx.notes, ''), $1) > 0
              OR (
                STRPOS(COALESCE(tx.notes, ''), '[SUPPLIER:') = 0
                AND LOWER(TRIM(COALESCE(i.supplier_name, ''))) = LOWER($2)
              )
            )
          ORDER BY tx.created_at DESC, tx.ctid DESC
          LIMIT 50
        `,
        [`[SUPPLIER:${summary.supplierName}]`, summary.supplierName],
      ),
      this.listPurchaseSuggestions(),
    ]);

    const ingSet = new Set(ingredientIds);
    const relatedPurchaseSuggestions = suggestions.filter(
      (sug) =>
        ingSet.has(sug.ingredientId) ||
        (sug.supplierName ?? '').trim().toLowerCase() ===
          summary.supplierName.toLowerCase(),
    );

    return {
      summary,
      recentDeliveries: sortDescendingMovementsDeterministically(
        deliveriesRes.rows,
      ).map(mapMovementRow),
      relatedPurchaseSuggestions,
    };
  }

  async assignSupplierToIngredients(
    dto: AssignSupplierDto,
  ): Promise<{ updatedCount: number; supplierName: string }> {
    const cleanName = dto.supplierName.trim();
    const res = await this.database.query(
      `
        UPDATE public.ingredients
           SET supplier_name = $1
         WHERE id = ANY($2::uuid[])
      `,
      [cleanName, dto.ingredientIds],
    );
    return {
      updatedCount: res.rowCount ?? 0,
      supplierName: cleanName,
    };
  }

  async listPurchaseSuggestions(
    status?: SuggestionStatus,
  ): Promise<PurchaseSuggestionDto[]> {
    const values: unknown[] = [];
    const whereSql = status
      ? (values.push(status), `WHERE ps.status = $1`)
      : '';

    const res = await this.database.query<{
      id: string;
      ingredient_id: string;
      code: string;
      name_ar: string;
      unit: MeasurementUnit;
      supplier_name: string | null;
      current_available_qty: string | number;
      suggested_qty: string | number;
      estimated_unit_cost: string | number;
      estimated_cost: string | number;
      urgency_score: number;
      rationale_ar: string;
      status: SuggestionStatus;
      reviewed_by_name: string | null;
      reviewed_at: Date | string | null;
      review_notes: string | null;
      created_at: Date | string;
    }>(
      `
        SELECT
          ps.id,
          ps.ingredient_id,
          i.code,
          i.name_ar,
          i.unit,
          i.supplier_name,
          ps.current_available_qty,
          ps.suggested_qty,
          ps.estimated_unit_cost,
          ps.estimated_cost,
          ps.urgency_score,
          ps.rationale_ar,
          ps.status,
          u.full_name AS reviewed_by_name,
          ps.reviewed_at,
          ps.review_notes,
          ps.created_at
        FROM public.purchase_suggestions ps
        JOIN public.ingredients i ON i.id = ps.ingredient_id
        LEFT JOIN public.users u ON u.id = ps.reviewed_by
        ${whereSql}
        ORDER BY
          CASE ps.status WHEN 'pending' THEN 0 ELSE 1 END ASC,
          ps.urgency_score DESC,
          ps.created_at DESC
        LIMIT 100
      `,
      values,
    );

    return res.rows.map((r) => ({
      id: r.id,
      ingredientId: r.ingredient_id,
      ingredientCode: r.code,
      ingredientNameAr: r.name_ar,
      unit: r.unit,
      supplierName: r.supplier_name,
      currentAvailableQty: Number(r.current_available_qty),
      suggestedQty: Number(r.suggested_qty),
      estimatedUnitCost: Number(r.estimated_unit_cost),
      estimatedCost: Number(r.estimated_cost),
      urgencyScore: Number(r.urgency_score),
      rationaleAr: r.rationale_ar,
      status: r.status,
      reviewedByName: r.reviewed_by_name,
      reviewedAt: toIso(r.reviewed_at),
      reviewNotes: r.review_notes,
      createdAt: toIso(r.created_at) ?? new Date().toISOString(),
    }));
  }

  /**
   * يولّد توصيات إعادة تعبئة حتمية بالمعادلات الحسابية فقط (statistical_rule)
   * للمكونات النشطة المنخفضة/الحرجة/النافدة التي لا تملك توصية pending قائمة.
   */
  async syncDeterministicReplenishmentSuggestions(): Promise<
    PurchaseSuggestionDto[]
  > {
    await this.database.withTransaction(async (client) => {
      const lowRes = await client.query<{
        ingredient_id: string;
        name_ar: string;
        unit: MeasurementUnit;
        unit_cost: string | number;
        available_qty: string | number | null;
        min_threshold: string | number | null;
        critical_threshold: string | number | null;
        target_par_level: string | number | null;
        stock_status: StockLevelStatus | null;
      }>(`
        SELECT
          i.id AS ingredient_id,
          i.name_ar,
          i.unit,
          i.unit_cost,
          COALESCE(st.available_qty, 0) AS available_qty,
          COALESCE(st.min_threshold, 0) AS min_threshold,
          COALESCE(st.critical_threshold, 0) AS critical_threshold,
          COALESCE(st.target_par_level, 0) AS target_par_level,
          COALESCE(st.stock_status, 'out_of_stock'::public.stock_level_status) AS stock_status
        FROM public.ingredients i
        LEFT JOIN public.inventory_stock st ON st.ingredient_id = i.id
        WHERE i.is_active = true
          AND COALESCE(st.stock_status, 'out_of_stock'::public.stock_level_status) <> 'normal'
          AND NOT EXISTS (
            SELECT 1
              FROM public.purchase_suggestions ps
             WHERE ps.ingredient_id = i.id
               AND ps.status = 'pending'
          )
      `);

      for (const row of lowRes.rows) {
        const avail = Math.max(0, Number(row.available_qty ?? 0));
        const minT = Number(row.min_threshold ?? 0);
        const targetPar = Math.max(
          Number(row.target_par_level ?? 0),
          minT > 0 ? roundTo3(minT * 2) : 10,
        );
        const suggestedQty = roundTo3(Math.max(1, targetPar - avail));
        const urgency =
          row.stock_status === 'out_of_stock'
            ? 98
            : row.stock_status === 'critical'
              ? 85
              : 65;

        await client.query(
          `
            INSERT INTO public.purchase_suggestions (
              ingredient_id,
              current_available_qty,
              projected_demand_qty,
              suggested_qty,
              estimated_unit_cost,
              urgency_score,
              generation_source,
              rationale_ar,
              status
            ) VALUES ($1, $2, 0, $3, $4, $5, 'statistical_rule', $6, 'pending')
          `,
          [
            row.ingredient_id,
            avail,
            suggestedQty,
            Number(row.unit_cost ?? 0),
            urgency,
            `قاعدة إعادة التعبئة الحتمية: الرصيد المتاح (${avail} ${row.unit}) دون الحد المطلوب — مقترح توريد (${suggestedQty} ${row.unit}) للوصول إلى المستوى المستهدف (${targetPar} ${row.unit}).`,
          ],
        );
      }
    });

    return this.listPurchaseSuggestions();
  }

  async reviewPurchaseSuggestion(
    actorId: string,
    suggestionId: string,
    dto: ReviewSuggestionDto,
  ): Promise<PurchaseSuggestionDto> {
    const upd = await this.database.query<{ id: string }>(
      `
        UPDATE public.purchase_suggestions
           SET status = $2,
               reviewed_by = $3,
               reviewed_at = clock_timestamp(),
               review_notes = $4
         WHERE id = $1
         RETURNING id
      `,
      [
        suggestionId,
        dto.status,
        actorId,
        dto.reviewNotes && dto.reviewNotes.trim() !== ''
          ? dto.reviewNotes.trim()
          : null,
      ],
    );
    if (upd.rowCount === 0) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'SUGGESTION_NOT_FOUND',
        message: 'لم يتم العثور على مقترح التوريد المطلوب',
      });
    }

    const all = await this.listPurchaseSuggestions();
    const found = all.find((s) => s.id === suggestionId);
    if (!found) throw new Error('Suggestion disappeared after review');
    return found;
  }

  async getBomAvailability(): Promise<MenuBomAvailabilityItemDto[]> {
    const [itemsRes, bomRes] = await Promise.all([
      this.database.query<{
        id: string;
        sku: string;
        name_ar: string;
        category_name_ar: string;
        is_available: boolean;
        auto_disabled_reason: string | null;
      }>(`
        SELECT
          mi.id,
          mi.sku,
          mi.name_ar,
          c.name_ar AS category_name_ar,
          mi.is_available,
          mi.auto_disabled_reason
        FROM public.menu_items mi
        JOIN public.menu_categories c ON c.id = mi.category_id
        ORDER BY c.display_order ASC, mi.name_ar ASC
      `),
      this.database.query<{
        menu_item_id: string;
        ingredient_id: string;
        code: string;
        name_ar: string;
        unit: MeasurementUnit;
        is_active: boolean;
        quantity_required: string | number;
        waste_factor_pct: string | number;
        is_optional: boolean;
        available_qty: string | number | null;
        stock_status: StockLevelStatus | null;
      }>(`
        SELECT
          mii.menu_item_id,
          i.id AS ingredient_id,
          i.code,
          i.name_ar,
          i.unit,
          i.is_active,
          mii.quantity_required,
          mii.waste_factor_pct,
          mii.is_optional,
          COALESCE(st.available_qty, 0) AS available_qty,
          COALESCE(st.stock_status, 'out_of_stock'::public.stock_level_status) AS stock_status
        FROM public.menu_item_ingredients mii
        JOIN public.ingredients i ON i.id = mii.ingredient_id
        LEFT JOIN public.inventory_stock st ON st.ingredient_id = i.id
      `),
    ]);

    const bomByItem = new Map<string, typeof bomRes.rows>();
    for (const row of bomRes.rows) {
      const list = bomByItem.get(row.menu_item_id) ?? [];
      list.push(row);
      bomByItem.set(row.menu_item_id, list);
    }

    return itemsRes.rows.map((item): MenuBomAvailabilityItemDto => {
      const lines = bomByItem.get(item.id) ?? [];
      const mandatoryLines = lines.filter((l) => !l.is_optional);

      if (lines.length === 0 || mandatoryLines.length === 0) {
        return {
          menuItemId: item.id,
          sku: item.sku,
          nameAr: item.name_ar,
          categoryNameAr: item.category_name_ar,
          isMenuMarkedAvailable: Boolean(item.is_available),
          autoDisabledReason: item.auto_disabled_reason,
          hasRecipe: lines.length > 0,
          theoreticalPreparablePortions: null,
          canPrepareAtLeastOne: Boolean(item.is_available),
          limitingIngredient: null,
          unavailableIngredients: [],
          lowStockIngredients: [],
        };
      }

      let minPortions = Number.POSITIVE_INFINITY;
      let limitingIngredient: MenuBomAvailabilityItemDto['limitingIngredient'] =
        null;
      const unavailableIngredients: MenuBomAvailabilityItemDto['unavailableIngredients'] =
        [];
      const lowStockIngredients: MenuBomAvailabilityItemDto['lowStockIngredients'] =
        [];

      for (const line of lines) {
        const reqPerPortion = computeEffectiveQuantity(
          Number(line.quantity_required),
          Number(line.waste_factor_pct ?? 0),
        );
        const avail = line.is_active
          ? Math.max(0, Number(line.available_qty ?? 0))
          : 0;
        const status = line.stock_status ?? 'out_of_stock';

        if (status !== 'normal') {
          lowStockIngredients.push({
            ingredientId: line.ingredient_id,
            code: line.code,
            nameAr: line.name_ar,
            stockStatus: status,
            availableQty: avail,
            unit: line.unit,
          });
        }

        if (!line.is_optional) {
          const portionsForThis =
            reqPerPortion > 0 ? Math.floor(avail / reqPerPortion) : 0;

          if (portionsForThis < 1) {
            unavailableIngredients.push({
              ingredientId: line.ingredient_id,
              code: line.code,
              nameAr: line.name_ar,
              availableQty: avail,
              requiredPerPortion: reqPerPortion,
              unit: line.unit,
            });
          }

          if (portionsForThis < minPortions) {
            minPortions = portionsForThis;
            limitingIngredient = {
              ingredientId: line.ingredient_id,
              code: line.code,
              nameAr: line.name_ar,
              availableQty: avail,
              requiredPerPortion: reqPerPortion,
              unit: line.unit,
            };
          }
        }
      }

      const finalPortions = Number.isFinite(minPortions) ? minPortions : 0;

      return {
        menuItemId: item.id,
        sku: item.sku,
        nameAr: item.name_ar,
        categoryNameAr: item.category_name_ar,
        isMenuMarkedAvailable: Boolean(item.is_available),
        autoDisabledReason: item.auto_disabled_reason,
        hasRecipe: true,
        theoreticalPreparablePortions: finalPortions,
        canPrepareAtLeastOne: finalPortions >= 1,
        limitingIngredient,
        unavailableIngredients,
        lowStockIngredients,
      };
    });
  }

  async getDashboard(): Promise<InventoryDashboardDto> {
    const [
      allStockItems,
      recentMovementsPage,
      alerts,
      summaryTxRes,
      pendingSugRes,
    ] = await Promise.all([
      this.fetchAllStockItems(),
      this.listMovements({ page: 1, pageSize: 10 }),
      this.listActiveAlerts(),
      this.database.query<{
        transaction_type: InventoryTxType;
        cnt: number;
        net_delta: string | number;
        val_impact: string | number;
      }>(`
        SELECT
          transaction_type,
          COUNT(*)::int AS cnt,
          COALESCE(SUM(quantity_delta), 0) AS net_delta,
          COALESCE(SUM(ABS(quantity_delta) * COALESCE(unit_cost_snapshot, 0)), 0) AS val_impact
        FROM public.inventory_transactions
        WHERE created_at >= now() - interval '30 days'
        GROUP BY transaction_type
        ORDER BY cnt DESC
      `),
      this.database.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.purchase_suggestions WHERE status = 'pending'`,
      ),
    ]);

    const activeItems = allStockItems.filter((i) => i.isActive);
    let totalStockValuation = 0;
    let reservedStockValuation = 0;
    let availableStockValuation = 0;

    for (const item of activeItems) {
      const cost = item.unitCost ?? 0;
      totalStockValuation += item.onHandQty * cost;
      reservedStockValuation += item.reservedQty * cost;
      availableStockValuation += item.availableQty * cost;
    }

    return {
      totalActiveIngredients: activeItems.length,
      totalTrackedIngredients: allStockItems.length,
      normalStockCount: activeItems.filter((i) => i.stockStatus === 'normal')
        .length,
      lowStockCount: activeItems.filter((i) => i.stockStatus === 'low').length,
      criticalStockCount: activeItems.filter(
        (i) => i.stockStatus === 'critical',
      ).length,
      outOfStockCount: activeItems.filter(
        (i) => i.stockStatus === 'out_of_stock',
      ).length,
      expiringSoonCount: activeItems.filter(
        (i) => i.shelfLifeState === 'expiring_soon',
      ).length,
      expiredShelfLifeCount: activeItems.filter(
        (i) => i.shelfLifeState === 'expired',
      ).length,
      pendingSuggestionsCount: Number(pendingSugRes.rows[0]?.cnt ?? 0),
      totalStockValuation: roundTo2(totalStockValuation),
      reservedStockValuation: roundTo2(reservedStockValuation),
      availableStockValuation: roundTo2(availableStockValuation),
      batchTrackingCapability: {
        batchLotTrackingSupported: false,
        shelfLifeEstimationSupported: true,
        mode: 'ingredient_shelf_life_from_last_restock',
        explanationAr:
          'يحسب النظام تنبيهات الصلاحية اعتماداً على مدة الصلاحية المعيارية للمكون (shelf_life_days) وتاريخ آخر توريد فعلي (last_restocked_at) في المخطط المنشور؛ تم توثيق مقترح جدول الدفعات المستقل (inventory_batches — FEFO) للترحيلات المستقبلية.',
      },
      movementSummaryLast30Days: summaryTxRes.rows.map((r) => ({
        transactionType: r.transaction_type,
        labelAr: INVENTORY_TX_LABELS_AR[r.transaction_type],
        transactionsCount: Number(r.cnt),
        netQuantityDelta: roundTo3(Number(r.net_delta)),
        totalValuationImpact: roundTo2(Number(r.val_impact)),
      })),
      recentMovements: recentMovementsPage.items,
      topAlerts: alerts.slice(0, 12),
    };
  }

  async getValuationReport(
    query: ValuationReportQueryDto,
  ): Promise<InventoryValuationReportDto> {
    const today = new Date().toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const periodStart = query.periodStart ?? thirtyDaysAgo;
    const periodEnd = query.periodEnd ?? today;
    const periodEndExclusive = `${nextUtcDateString(periodEnd)}T00:00:00.000000Z`;

    const [activeStockItems, txSummaryRes, savedReportsRes] = await Promise.all([
      this.fetchAllStockItems({ isActive: true }),
      this.database.query<{
        transaction_type: InventoryTxType;
        cnt: number;
        abs_qty: string | number;
        total_val: string | number;
      }>(
        `
          SELECT
            transaction_type,
            COUNT(*)::int AS cnt,
            COALESCE(SUM(ABS(quantity_delta)), 0) AS abs_qty,
            COALESCE(SUM(ABS(quantity_delta) * COALESCE(unit_cost_snapshot, 0)), 0) AS total_val
          FROM public.inventory_transactions
          WHERE created_at >= ($1 || 'T00:00:00.000000Z')::timestamptz
            AND created_at < $2::timestamptz
          GROUP BY transaction_type
          ORDER BY cnt DESC
        `,
        [periodStart, periodEndExclusive],
      ),
      this.database.query<{
        id: string;
        title_ar: string;
        period_start: Date | string;
        period_end: Date | string;
        export_format: 'pdf' | 'excel' | 'json';
        generated_by_name: string | null;
        created_at: Date | string;
      }>(`
        SELECT
          r.id,
          r.title_ar,
          r.period_start,
          r.period_end,
          r.export_format,
          u.full_name AS generated_by_name,
          r.created_at
        FROM public.reports r
        LEFT JOIN public.users u ON u.id = r.generated_by
        WHERE r.report_type = 'inventory'
        ORDER BY r.created_at DESC
        LIMIT 20
      `),
    ]);

    let totalOnHandValuation = 0;
    let totalAvailableValuation = 0;
    for (const item of activeStockItems) {
      const c = item.unitCost ?? 0;
      totalOnHandValuation += item.onHandQty * c;
      totalAvailableValuation += item.availableQty * c;
    }

    let totalReceivedCostInPeriod = 0;
    let totalWasteAndDamageCostInPeriod = 0;
    const movementBreakdown = txSummaryRes.rows.map((r) => {
      const val = roundTo2(Number(r.total_val));
      if (
        r.transaction_type === 'restock' ||
        r.transaction_type === 'initial_stock'
      ) {
        totalReceivedCostInPeriod += val;
      } else if (r.transaction_type === 'waste') {
        totalWasteAndDamageCostInPeriod += val;
      }
      return {
        transactionType: r.transaction_type,
        labelAr: INVENTORY_TX_LABELS_AR[r.transaction_type],
        count: Number(r.cnt),
        totalAbsQuantity: roundTo3(Number(r.abs_qty)),
        totalValue: val,
      };
    });

    return {
      periodStart,
      periodEnd,
      generatedAt: new Date().toISOString(),
      totals: {
        activeIngredients: activeStockItems.length,
        totalOnHandValuation: roundTo2(totalOnHandValuation),
        totalAvailableValuation: roundTo2(totalAvailableValuation),
        totalReceivedCostInPeriod: roundTo2(totalReceivedCostInPeriod),
        totalWasteAndDamageCostInPeriod: roundTo2(
          totalWasteAndDamageCostInPeriod,
        ),
        lowOrOutCount: activeStockItems.filter(
          (i) => i.stockStatus !== 'normal',
        ).length,
      },
      movementBreakdown,
      stockValuationItems: activeStockItems.map((i) => ({
        ingredientId: i.ingredientId,
        code: i.code,
        nameAr: i.nameAr,
        supplierName: i.supplierName,
        unit: i.unit,
        onHandQty: i.onHandQty,
        reservedQty: i.reservedQty,
        availableQty: i.availableQty,
        unitCost: i.unitCost ?? 0,
        totalValue: i.totalValuation ?? 0,
        stockStatus: i.stockStatus,
      })),
      savedReportsHistory: savedReportsRes.rows.map((r) => ({
        id: r.id,
        titleAr: r.title_ar,
        periodStart:
          typeof r.period_start === 'string'
            ? r.period_start.slice(0, 10)
            : r.period_start.toISOString().slice(0, 10),
        periodEnd:
          typeof r.period_end === 'string'
            ? r.period_end.slice(0, 10)
            : r.period_end.toISOString().slice(0, 10),
        exportFormat: r.export_format,
        generatedByName: r.generated_by_name,
        createdAt: toIso(r.created_at) ?? new Date().toISOString(),
      })),
    };
  }

  async saveInventoryReportSnapshot(
    actorId: string,
    dto: SaveInventoryReportDto,
  ): Promise<{ id: string; titleAr: string; createdAt: string }> {
    const valuation = await this.getValuationReport({
      periodStart: dto.periodStart,
      periodEnd: dto.periodEnd,
    });

    const ins = await this.database.query<{
      id: string;
      title_ar: string;
      created_at: Date | string;
    }>(
      `
        INSERT INTO public.reports (
          title_ar,
          report_type,
          period_start,
          period_end,
          filters,
          summary_payload,
          export_format,
          generated_by
        ) VALUES ($1, 'inventory', $2::date, $3::date, $4::jsonb, $5::jsonb, $6, $7)
        RETURNING id, title_ar, created_at
      `,
      [
        dto.titleAr.trim(),
        dto.periodStart,
        dto.periodEnd,
        JSON.stringify({
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
        }),
        JSON.stringify({
          totals: valuation.totals,
          movementBreakdown: valuation.movementBreakdown,
        }),
        dto.exportFormat ?? 'json',
        actorId,
      ],
    );

    return {
      id: ins.rows[0].id,
      titleAr: ins.rows[0].title_ar,
      createdAt: toIso(ins.rows[0].created_at) ?? new Date().toISOString(),
    };
  }
}
